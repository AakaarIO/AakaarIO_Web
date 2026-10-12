# app/sitehost/runtime.py
#
# The Site Host engine's runtime context: where data lives, which database to
# use, hosting domain and limits. Everything in the engine reads it from here,
# so tests (and, later, other deployments of the platform) can swap it with
# configure() instead of patching module globals.

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from app.core import config


@dataclass
class Context:
    data_dir: Path = field(default_factory=lambda: config.SITEHOST_DATA_DIR)
    sites_domain: str = config.SITEHOST_SITES_DOMAIN
    sites_scheme: str = config.SITEHOST_SITES_SCHEME
    sites_port: str = config.SITEHOST_SITES_PORT
    max_files: int = config.SITEHOST_MAX_FILES
    max_file_bytes: int = config.SITEHOST_MAX_FILE_MB * 1024 * 1024
    max_total_bytes: int = config.SITEHOST_MAX_TOTAL_MB * 1024 * 1024
    keep_releases: int = config.SITEHOST_KEEP_RELEASES
    # Custom domains. Visitors reach this server through DNS records the owner
    # adds at their registrar: a CNAME to cname_target (or the site's own host
    # when empty) for subdomains, an A record to public_ip for apex domains.
    # tls_mode "on-demand" = a front proxy (e.g. Caddy) issues certificates
    # after asking /domains/tls-ask; "none" = plain HTTP (local development).
    public_ip: str = (os.getenv("SITEHOST_PUBLIC_IP") or "").strip()
    cname_target: str = (os.getenv("SITEHOST_CNAME_TARGET") or "").strip().lower().strip(".")
    tls_mode: str = (os.getenv("SITEHOST_TLS") or "none").strip().lower()
    allow_local_builds: bool = config.SITEHOST_ALLOW_LOCAL_BUILDS
    build_timeout_s: int = 600
    build_log_cap_bytes: int = 2 * 1024 * 1024
    # The ASGI app used to verify a release through its real routing; set at
    # startup (app/cai.py) or by tests.
    asgi_app: Any = None
    # An isolated build sandbox (see build.Sandbox). None = the local-process
    # one, which is only used when allow_local_builds is set.
    sandbox: Any = None
    # Database engine; None = the application's engine (resolved lazily so
    # importing this module never opens a database).
    _engine: Any = None

    @property
    def engine(self):
        if self._engine is None:
            from app.models import engine as app_engine

            return app_engine
        return self._engine

    def site_url(self, host_label: str) -> str:
        """Public URL for a site host label such as 'acme-3f9a1c' or 'ab12cd34.acme-3f9a1c'."""
        port = f":{self.sites_port}" if self.sites_port else ""
        return f"{self.sites_scheme}://{host_label}.{self.sites_domain}{port}"


ctx = Context()


def configure(**overrides: Any) -> Context:
    """Replace settings (tests, alternative deployments). Returns the context."""
    for key, value in overrides.items():
        if key == "engine":
            ctx._engine = value
        elif key == "data_dir":
            ctx.data_dir = Path(value)
        elif hasattr(ctx, key):
            setattr(ctx, key, value)
        else:
            raise AttributeError(f"unknown deployer setting {key!r}")
    return ctx
