"""Docker provider for a dedicated Linux worker, never the API host.

No customer Dockerfiles, host mounts, daemon sockets or production build secrets.
The worker requires gVisor, XFS project quotas, iptables and an ingress container.
"""

import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import time
import hashlib
import shutil
from typing import Protocol
import http.client

from .contracts import BuildConfig
from .frameworks import service_source, plan
from .security import redact
from .http_checks import probe


class ProviderError(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


class Cancelled(Exception):
    pass


class Provider(Protocol):
    def build(self, row, values, check, log): ...
    def provision(self, row, values, check): ...
    def verify(self, row, check): ...
    def activate(self, row, domains=()): ...
    def restore(self, row, previous, domains=()): ...
    def cleanup(self, row): ...


STATIC_SERVER = r"""
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.resolve(process.argv[2]);
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'};
http.createServer((req,res)=>{try {
 const p=decodeURIComponent(new URL(req.url,'http://local').pathname);
 let file=path.resolve(root,'.'+p);
 if(file!==root&&!file.startsWith(root+path.sep)) {res.writeHead(403);return res.end();}
 if(!fs.existsSync(file)||fs.statSync(file).isDirectory()) file=path.join(root,'index.html');
 const real=fs.realpathSync(file);if(!real.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
 res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
 res.setHeader('X-Content-Type-Options','nosniff');
 const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());stream.pipe(res);
}catch{res.writeHead(404);res.end();}}).listen(Number(process.argv[3]),'0.0.0.0');
"""


class DockerProvider:
    def __init__(self, settings):
        self.settings = settings
        self.root = settings.root
        for name in ("routes", "images", "work"):
            (self.root / name).mkdir(parents=True, exist_ok=True)

    def command(self, args, *, timeout=30, input=None, allowed_failure=False):
        try:
            result = subprocess.run(
                args,
                input=input,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=timeout,
                check=False,
            )
        except subprocess.TimeoutExpired:
            raise ProviderError(
                "PROVIDER_TIMEOUT",
                "Provider command timed out; retry after checking the worker",
            ) from None
        except OSError:
            raise ProviderError(
                "PROVIDER_UNAVAILABLE", "Required worker executable is unavailable"
            ) from None
        if result.returncode and not allowed_failure:
            # CLI diagnostics can contain env values or source-controlled text. Keep them private.
            raise ProviderError(
                "PROVIDER_ERROR",
                f"{args[0]} {args[1]} failed; inspect the operator's worker configuration",
            )
        return result.stdout.decode(errors="replace").strip()

    def docker(self, *args, **kwargs):
        return self.command(["docker", *args], **kwargs)

    def preflight(self):
        if (
            os.name != "posix"
            or os.environ.get("DOCKER_HOST")
            or os.environ.get("DOCKER_CONTEXT")
        ):
            raise ProviderError(
                "WORKER_CONFIGURATION",
                "Use a dedicated Linux worker with its local Docker daemon",
            )
        info = json.loads(self.docker("info", "--format", "{{json .}}"))
        endpoint = self.docker(
            "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"
        )
        if not endpoint.startswith("unix://"):
            raise ProviderError(
                "WORKER_CONFIGURATION",
                "The Docker context must use the local Unix socket",
            )
        if (
            self.settings.runtime not in info.get("Runtimes", {})
            or self.settings.runtime != "runsc"
        ):
            raise ProviderError(
                "SANDBOX_REQUIRED", "Install the runsc/gVisor Docker runtime"
            )
        if not self.settings.domain or "." not in self.settings.domain:
            raise ProviderError(
                "DOMAIN_REQUIRED", "Configure a public deployment base domain"
            )
        self.docker("inspect", self.settings.proxy_container)
        self.command(["iptables", "--version"])
        # Pre-pull trusted images administratively; jobs never pull an arbitrary user image.
        for image in (
            self.settings.node_image,
            self.settings.python_image,
            self.settings.scanner_image,
        ):
            if "@sha256:" not in image:
                raise ProviderError(
                    "IMAGE_PIN_REQUIRED",
                    "Configure and pre-pull verified image digests for Node, Python and the security scanner",
                )
            self.docker("image", "inspect", image)

    def network(self, deployment_id, build=False):
        name = f"ak-{'b' if build else 'r'}-{deployment_id}"
        bridge = f"ak{'b' if build else 'r'}{deployment_id[:10]}"
        if not self.docker(
            "network", "ls", "--filter", f"name=^{name}$", "--format", "{{.Name}}"
        ):
            self.docker(
                "network",
                "create",
                "--internal",
                "--opt",
                f"com.docker.network.bridge.name={bridge}",
                name,
            )
        # Internal Docker networks block forwarding but not access to host bridge services.
        rule = ["INPUT", "-i", bridge, "-j", "DROP"]
        probe = subprocess.run(
            ["iptables", "-C", *rule],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if probe.returncode:
            self.command(["iptables", "-I", *rule])
        if not build:
            self.docker(
                "network",
                "connect",
                name,
                self.settings.proxy_container,
                allowed_failure=True,
            )
        elif self.settings.build_proxy:
            self.docker(
                "network",
                "connect",
                name,
                self.settings.build_proxy_container,
                allowed_failure=True,
            )
        return name

    def limits(self, config, readonly=False, scratch_mb=128):
        args = [
            "--runtime",
            self.settings.runtime,
            "--user",
            "1000:1000",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--pids-limit",
            "256",
            "--memory",
            f"{config.memory_mb}m",
            "--memory-swap",
            f"{config.memory_mb}m",
            "--cpus",
            str(config.cpus),
            "--ulimit",
            "nofile=1024:1024",
            "--log-driver",
            "local",
            "--log-opt",
            "max-size=5m",
            "--log-opt",
            "max-file=2",
            "--tmpfs",
            f"/tmp:rw,noexec,nosuid,size={scratch_mb}m,mode=1777",
        ]
        if readonly:
            args.append("--read-only")
        else:
            args += ["--storage-opt", f"size={self.settings.disk_limit}"]
        return args

    def build(self, row, values, check, log):
        if shutil.disk_usage(self.root).free < 10 * 1024**3:
            raise ProviderError(
                "WORKER_DISK_FULL",
                "Worker needs at least 10 GiB of free artifact storage",
            )
        config = BuildConfig(**row.config)
        recipe = plan(row.source, config, self.settings)
        source = service_source(row.source, config)
        row.framework = recipe.framework
        network = self.network(row.id, build=True)
        name = "ak-build-" + row.id
        self.docker("rm", "-f", name, allowed_failure=True)
        env = ["--env", "HOME=/tmp", "--env", "CI=true"]
        if self.settings.build_proxy:
            for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
                env += ["--env", f"{key}={self.settings.build_proxy}"]
        self.docker(
            "create",
            "--name",
            name,
            "--network",
            network,
            *self.limits(config),
            *env,
            "--workdir",
            "/workspace",
            recipe.image,
            "sh",
            "-lc",
            recipe.build,
        )
        archive = io.BytesIO()
        with tarfile.open(fileobj=archive, mode="w") as tar:
            directories = {"workspace"}
            for path in source:
                parent = Path("workspace/" + path).parent
                while parent.as_posix() != ".":
                    directories.add(parent.as_posix())
                    parent = parent.parent
            for path in sorted(
                directories, key=lambda value: (value.count("/"), value)
            ):
                directory = tarfile.TarInfo(path)
                directory.type, directory.mode, directory.uid, directory.gid = (
                    tarfile.DIRTYPE,
                    0o755,
                    1000,
                    1000,
                )
                tar.addfile(directory)
            for path, content in {
                **{"workspace/" + k: v for k, v in source.items()},
                "opt/aakaar-static.cjs": STATIC_SERVER,
            }.items():
                data = content.encode()
                item = tarfile.TarInfo(path)
                item.size, item.mode, item.uid, item.gid = len(data), 0o644, 1000, 1000
                tar.addfile(item, io.BytesIO(data))
        self.docker("cp", "-a", "-", name + ":/", input=archive.getvalue(), timeout=60)
        self.docker("start", name)
        deadline = time.monotonic() + config.build_timeout
        try:
            while True:
                check()
                state = json.loads(
                    self.docker("inspect", "--format", "{{json .State}}", name)
                )
                if not state["Running"]:
                    break
                if time.monotonic() > deadline:
                    raise ProviderError(
                        "BUILD_TIMEOUT", "Build exceeded its configured deadline"
                    )
                time.sleep(1)
            # Bounded daemon logs; production secrets have never entered this environment.
            result = subprocess.run(
                ["docker", "logs", "--tail", "150", name],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                timeout=15,
            )
            output = result.stdout.decode(errors="replace")
            for line in output.splitlines():
                log(redact(line))
            if state["ExitCode"] != 0 or state.get("OOMKilled"):
                raise ProviderError(
                    "BUILD_FAILED",
                    "Build/test failed or exceeded memory; inspect build logs",
                )
            check()
            image = self.docker(
                "commit",
                "--change",
                "CMD " + json.dumps(recipe.start),
                name,
                "aakaar/" + row.id,
                timeout=120,
            )
            # Scan inside another unprivileged, bounded container. A scan failure blocks the release.
            scan = "ak-scan-" + row.id
            scanner_config = BuildConfig(memory_mb=2048, cpus=1)
            self.docker(
                "create",
                "--name",
                scan,
                "--network",
                network,
                "--workdir",
                "/scan",
                *self.limits(scanner_config, scratch_mb=1024),
                *env,
                self.settings.scanner_image,
                "fs",
                "--cache-dir",
                "/tmp/trivy",
                "--timeout",
                "5m",
                "--scanners",
                "vuln,secret",
                "--severity",
                "HIGH,CRITICAL",
                "--exit-code",
                "1",
                "/scan",
            )
            # docker cp can preserve symlinks but does not execute or follow them on the worker.
            # Stream directly between daemon containers without extracting customer paths on the host.
            with tempfile.TemporaryFile(dir=self.root / "work") as packed:
                result = subprocess.run(
                    ["docker", "cp", name + ":/workspace/.", "-"],
                    stdout=packed,
                    stderr=subprocess.DEVNULL,
                    timeout=60,
                )
                if result.returncode:
                    raise ProviderError("SCAN_FAILED", "Cannot inspect build output")
                if packed.tell() > 4 * 1024**3:
                    raise ProviderError("ARTIFACT_QUOTA", "Build output exceeds 4 GiB")
                packed.seek(0)
                result = subprocess.run(
                    ["docker", "cp", "-", scan + ":/scan"],
                    stdin=packed,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=60,
                )
                if result.returncode:
                    raise ProviderError(
                        "SCAN_FAILED", "Cannot stage security inspection"
                    )
            self.docker("start", scan)
            scan_deadline = time.monotonic() + 330
            while True:
                check()
                state = json.loads(
                    self.docker("inspect", "--format", "{{json .State}}", scan)
                )
                if not state["Running"]:
                    break
                if time.monotonic() > scan_deadline:
                    raise ProviderError(
                        "SCAN_TIMEOUT", "Dependency and secret inspection timed out"
                    )
                time.sleep(1)
            if state["ExitCode"] != 0:
                # Secret scanner findings intentionally aren't copied to customer logs.
                raise ProviderError(
                    "SECURITY_SCAN_FAILED",
                    "Dependency/secret scan failed; check vulnerabilities and scanner connectivity",
                )
            log("Dependency and secret inspection passed")
            artifact = self.root / "images" / (row.id + ".tar")
            temporary = artifact.with_suffix(".partial")
            self.docker("image", "save", "--output", str(temporary), image, timeout=180)
            os.replace(temporary, artifact)
            artifact.chmod(0o400)
            with artifact.open("rb") as file:
                checksum = hashlib.file_digest(file, "sha256").hexdigest()
            metadata = {
                "image_digest": image,
                "archive_sha256": checksum,
                "source_sha256": row.source_hash,
                "framework": recipe.framework,
                "base_image": recipe.image,
                "config": row.config,
                "bytes": artifact.stat().st_size,
            }
            # Exclusive creation: metadata and completed artifacts cannot be overwritten by another job.
            with artifact.with_suffix(".metadata").open("x", encoding="utf-8") as file:
                json.dump(metadata, file)
            return image
        finally:
            self.docker("rm", "-f", name, "ak-scan-" + row.id, allowed_failure=True)
            self.remove_network(row.id, build=True)

    def provision(self, row, values, check):
        config = BuildConfig(**row.config)
        network = self.network(row.id)
        name = "ak-app-" + row.id
        check()
        if not self.docker(
            "image",
            "inspect",
            "--format",
            "{{.Id}}",
            row.artifact,
            allowed_failure=True,
        ):
            origin = row.rollback_of or row.id
            artifact = self.root / "images" / (origin + ".tar")
            metadata = json.loads(
                artifact.with_suffix(".metadata").read_text(encoding="utf-8")
            )
            with artifact.open("rb") as file:
                checksum = hashlib.file_digest(file, "sha256").hexdigest()
            if (
                checksum != metadata["archive_sha256"]
                or row.artifact != metadata["image_digest"]
            ):
                raise ProviderError(
                    "ARTIFACT_CORRUPT", "Artifact integrity check failed"
                )
            self.docker("image", "load", "--input", str(artifact), timeout=180)
        env = {
            **values,
            "PORT": str(config.port),
            "HOSTNAME": "0.0.0.0",
            "NODE_ENV": "production",
            "HOME": "/tmp",
        }
        if any("\n" in value or "\r" in value for value in env.values()):
            raise ProviderError("INVALID_ENV", "Runtime values must be single-line")
        with tempfile.NamedTemporaryFile(
            mode="w", prefix="runtime-", dir=self.root / "work", delete=False
        ) as file:
            path = Path(file.name)
            os.chmod(path, 0o600)
            for key, value in env.items():
                file.write(key + "=" + value + "\n")
        try:
            self.docker(
                "run",
                "-d",
                "--name",
                name,
                "--network",
                network,
                *self.limits(config, readonly=True),
                "--restart",
                "on-failure:3",
                "--env-file",
                str(path),
                row.artifact,
            )
        finally:
            path.unlink(missing_ok=True)
        row.runtime_id = name
        row.url = f"https://r-{row.id}.{self.settings.domain}"
        self.write_route(
            "preview-" + row.id, row, [f"r-{row.id}.{self.settings.domain}"]
        )

    def route_data(self, row, hosts, route_key):
        network = "ak-r-" + row.id
        addresses = json.loads(
            self.docker(
                "inspect",
                "--format",
                "{{json .NetworkSettings.Networks}}",
                "ak-app-" + row.id,
            )
        )
        ip = addresses[network]["IPAddress"]
        key = route_key
        return {
            "http": {
                "routers": {
                    key: {
                        "rule": " || ".join(f"Host(`{h}`)" for h in hosts),
                        "entryPoints": ["websecure"],
                        "service": key,
                        "middlewares": [key],
                        "tls": {"certResolver": "letsencrypt"},
                    }
                },
                "services": {
                    key: {
                        "loadBalancer": {
                            "servers": [{"url": f"http://{ip}:{row.config['port']}"}]
                        }
                    }
                },
                "middlewares": {
                    key: {
                        "headers": {
                            "customResponseHeaders": {"X-Aakaar-Release": row.id}
                        }
                    }
                },
            }
        }

    def write_route(self, key, row, hosts):
        path = self.root / "routes" / (key + ".json")
        # Traefik watches the parent directory, so atomic rename is observed.
        temporary = path.with_suffix(".tmp")
        temporary.write_text(
            json.dumps(self.route_data(row, hosts, key)), encoding="utf-8"
        )
        os.replace(temporary, path)

    def healthy(self, row, url=None):
        try:
            state = json.loads(
                self.docker(
                    "inspect", "--format", "{{json .State}}", "ak-app-" + row.id
                )
            )
            if not state["Running"] or state.get("Restarting"):
                return False
            return probe(
                url or row.url,
                row.config["health_path"],
                row.config["expected_status"],
                row.id,
            )
        except (OSError, ValueError, ProviderError, http.client.HTTPException):
            return False

    def verify(self, row, check):
        for _ in range(30):
            check()
            if self.healthy(row):
                return
            time.sleep(2)
        raise ProviderError(
            "HEALTH_CHECK_FAILED",
            "Release did not pass public HTTPS readiness checks; previous release retained",
        )

    def activate(self, row, domains=()):
        if row.environment == "preview":
            return
        hosts = [
            f"{row.application_id}-{row.environment}.{self.settings.domain}",
            *domains,
        ]
        self.write_route(row.application_id + "-" + row.environment, row, hosts)
        url = "https://" + hosts[0]
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            if self.healthy(row, url):
                return
            time.sleep(2)
        raise ProviderError(
            "ACTIVATION_FAILED", "Ingress did not confirm the new release over HTTPS"
        )

    def restore(self, row, previous, domains=()):
        if row.environment == "preview":
            return
        if previous:
            self.activate(previous, domains)
        else:
            (
                self.root / "routes" / f"{row.application_id}-{row.environment}.json"
            ).unlink(missing_ok=True)

    def remove_network(self, deployment_id, build=False):
        name = f"ak-{'b' if build else 'r'}-{deployment_id}"
        gateway = (
            self.settings.build_proxy_container
            if build
            else self.settings.proxy_container
        )
        self.docker("network", "disconnect", "-f", name, gateway, allowed_failure=True)
        self.docker("network", "rm", name, allowed_failure=True)
        if self.docker(
            "network", "ls", "--filter", f"name=^{name}$", "--format", "{{.Name}}"
        ):
            # Never open host access if container/network removal failed.
            raise ProviderError(
                "CLEANUP_REQUIRED",
                "Network still has attached resources; host isolation retained",
            )
        bridge = f"ak{'b' if build else 'r'}{deployment_id[:10]}"
        self.command(
            ["iptables", "-D", "INPUT", "-i", bridge, "-j", "DROP"],
            allowed_failure=True,
        )

    def cleanup(self, row):
        (self.root / "routes" / ("preview-" + row.id + ".json")).unlink(missing_ok=True)
        self.docker(
            "rm",
            "-f",
            "ak-app-" + row.id,
            "ak-build-" + row.id,
            "ak-scan-" + row.id,
            allowed_failure=True,
        )
        self.remove_network(row.id)
        self.remove_network(row.id, build=True)

    def discard_artifact(self, row):
        # Remove only this failed/expired build's tag. Never remove another release's rollback image.
        if not row.rollback_of:
            self.docker("image", "rm", "aakaar/" + row.id, allowed_failure=True)
            for suffix in (".tar", ".partial", ".metadata"):
                (self.root / "images" / (row.id + suffix)).unlink(missing_ok=True)

    def metrics(self, row):
        data = self.docker(
            "stats", "--no-stream", "--format", "{{json .}}", "ak-app-" + row.id
        )
        return json.loads(data) if data else {}

    def runtime_logs(self, row, values):
        result = subprocess.run(
            ["docker", "logs", "--timestamps", "--tail", "100", "ak-app-" + row.id],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=10,
        )
        return redact(result.stdout.decode(errors="replace"), values.values())
