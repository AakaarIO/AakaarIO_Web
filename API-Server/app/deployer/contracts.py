"""Versioned request contracts shared by people and authorized agent callers."""

import json
import re
from pathlib import PurePosixPath
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

EnvironmentName = Literal["preview", "staging", "production"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class ApplicationCreate(Strict):
    name: str = Field(min_length=1, max_length=80, pattern=r"^[\w .-]+$")


class BuildConfig(Strict):
    framework: Literal["auto", "static", "vite", "next", "node", "python"] = "auto"
    build_command: str | None = Field(default=None, min_length=1, max_length=500)
    test_command: str | None = Field(default=None, min_length=1, max_length=500)
    start_command: str | None = Field(default=None, min_length=1, max_length=500)
    output_directory: str = "dist"
    root_directory: str = "."
    next_output: Literal["server", "static"] = "server"
    port: int = Field(default=3000, ge=1024, le=65535)
    health_path: str = Field(default="/", max_length=200, pattern=r"^/[A-Za-z0-9/_-]*$")
    expected_status: int = Field(default=200, ge=200, le=299)
    memory_mb: int = Field(default=512, ge=128, le=2048)
    cpus: float = Field(default=0.5, ge=0.1, le=2)
    build_timeout: int = Field(default=600, ge=30, le=1200)
    required_env: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("root_directory")
    @classmethod
    def root_path(cls, value):
        if value == ".":
            return value
        return cls.output_path(value)

    @field_validator("output_directory")
    @classmethod
    def output_path(cls, value):
        if not re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", value):
            raise ValueError("Output directory must be a relative directory")
        return value

    @field_validator("required_env")
    @classmethod
    def env_names(cls, value):
        if any(not re.fullmatch(r"[A-Z_][A-Z0-9_]{0,99}", name) for name in value):
            raise ValueError("Invalid environment variable name")
        return value


class DeploymentCreate(Strict):
    environment: EnvironmentName = "preview"
    strategy: Literal["blue_green"] = "blue_green"
    revision: str = Field(default="", max_length=100, pattern=r"^[A-Za-z0-9._/-]*$")
    files: dict[str, str]
    config: BuildConfig = Field(default_factory=BuildConfig)

    @field_validator("files")
    @classmethod
    def safe_source(cls, files):
        if not files or len(files) > 500 or len(json.dumps(files).encode()) > 2_000_000:
            raise ValueError("Source must contain 1–500 text files and be below 2 MB")
        seen = set()
        for name, content in files.items():
            path = PurePosixPath(name)
            if (
                len(name) > 200
                or not re.fullmatch(r"[A-Za-z0-9_./@()+ -]+", name)
                or path.is_absolute()
                or any(p in (".", "..", "") for p in name.split("/"))
                or name.casefold() in seen
            ):
                raise ValueError("Unsafe or duplicate source path")
            seen.add(name.casefold())
            if any(
                p.lower() in {".git", "node_modules", ".next", "__pycache__", ".ssh"}
                or p.lower().startswith(".env")
                for p in path.parts
            ):
                raise ValueError(
                    "Exclude environment files, credentials, caches and dependencies"
                )
            if (
                path.suffix.lower() in {".pem", ".key", ".p12", ".pfx"}
                or "\x00" in content
            ):
                raise ValueError(
                    "Only text source without private key files is accepted"
                )
            if re.search(
                r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{32,}",
                content,
            ):
                raise ValueError(
                    "Source contains a possible credential; remove and rotate it"
                )
        return files


class SecretPut(Strict):
    value: str = Field(min_length=1, max_length=8192)


class Promotion(Strict):
    environment: Literal["staging", "production"]


class DomainCreate(Strict):
    hostname: str = Field(min_length=4, max_length=253)

    @field_validator("hostname")
    @classmethod
    def hostname_valid(cls, value):
        value = value.lower().strip().rstrip(".")
        labels = value.split(".")
        if (
            len(labels) < 2
            or any(
                not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", p)
                for p in labels
            )
            or labels[-1].isdigit()
        ):
            raise ValueError("Use a DNS hostname without a scheme, port or wildcard")
        return value


class DNSConnect(Strict):
    provider: Literal["cloudflare"] = "cloudflare"
    token: str = Field(min_length=10, max_length=1024, pattern=r"^[A-Za-z0-9_-]+$")


class DNSPlanCreate(Strict):
    domain_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    zone_id: str = Field(pattern=r"^[a-fA-F0-9]{32}$")
