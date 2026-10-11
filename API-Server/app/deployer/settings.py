from dataclasses import dataclass
from os import getenv
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    enabled: bool = False
    root: Path = Path("artifacts/deployer")
    domain: str = ""
    runtime: str = "runsc"
    proxy_container: str = "aakaar-ingress"
    build_proxy: str = (
        ""  # An operator-managed HTTP CONNECT proxy; no application credentials.
    )
    build_proxy_container: str = "aakaar-egress"
    node_image: str = "node:22-bookworm-slim"
    python_image: str = "python:3.13-slim"
    scanner_image: str = ""
    key: str = ""
    disk_limit: str = "4G"
    max_pending: int = 5

    @classmethod
    def load(cls):
        from app.core.config import ROOT_DIR

        return cls(
            enabled=getenv("DEPLOY_ENABLED", "false").lower() == "true",
            root=Path(
                getenv("DEPLOY_ROOT", str(ROOT_DIR / "artifacts/deployer"))
            ).resolve(),
            domain=getenv("DEPLOY_BASE_DOMAIN", "").strip().lower(),
            runtime=getenv("DEPLOY_SANDBOX_RUNTIME", "runsc"),
            build_proxy=getenv("DEPLOY_BUILD_PROXY", ""),
            key=getenv("DEPLOY_SECRET_KEY", ""),
            node_image=getenv("DEPLOY_NODE_IMAGE", "node:22-bookworm-slim"),
            python_image=getenv("DEPLOY_PYTHON_IMAGE", "python:3.13-slim"),
            scanner_image=getenv("DEPLOY_SCANNER_IMAGE", ""),
        )

    def public(self):
        return {
            "provider": "docker",
            "configured": self.enabled and bool(self.domain),
            "strategies": ["blue_green"],
            "frameworks": ["static", "vite", "next", "node", "python"],
            "runtime_secrets": bool(self.key),
            "build_secrets": False,
            "custom_domains": True,
            "autoscaling": False,
            "git_cd": False,
            "coordinated_services": False,
            "service_root_directory": True,
            "next_static_export": True,
            "dns_automation": bool(self.key),
            "apex_domains": False,
            "primary_domain_redirect": False,
            "runtime_controls": False,
            "package_managers": ["npm"],
            "dns_providers": ["cloudflare"],
            "custom_dockerfile": False,
            "persistent_volumes": False,
            "migration_execution": False,
            "max_source_bytes": 2_000_000,
        }
