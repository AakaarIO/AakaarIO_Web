# app/sitehost/scan.py
#
# Keeping credentials out of published sites, and out of logs.
#
# A static deployment is public: every file in it can be downloaded by anyone.
# Before a release is created the files are scanned for private keys, well-
# known API-key formats and committed `.env` files. A finding blocks the
# deployment — it is never "fixed" automatically and never printed in full
# (only file, line and a masked prefix are reported).
#
# redact() applies the same patterns to log lines, so a secret that appears in
# build output doesn't end up in the deployment log either.

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, Mapping

PATTERNS: list[tuple[str, re.Pattern]] = [
    ("private key", re.compile(r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b")),
    ("OpenRouter key", re.compile(r"\bsk-or-v1-[A-Za-z0-9]{20,}\b")),
    ("OpenAI-style key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_\-]{32,}\b")),
    ("Anthropic key", re.compile(r"\bsk-ant-[A-Za-z0-9_\-]{20,}\b")),
    ("Stripe live key", re.compile(r"\b[sr]k_live_[0-9A-Za-z]{16,}\b")),
    ("Slack token", re.compile(r"\bxox[baprs]-[0-9A-Za-z\-]{10,}\b")),
    ("JWT-style secret", re.compile(r"\b(?:jwt|session|app)[_-]?secret\s*[:=]\s*['\"][^'\"\s]{16,}['\"]", re.I)),
]
# .env files hold secrets by convention. Templates are fine.
_ENV_ALLOWED = (".env.example", ".env.sample", ".env.template", ".env.defaults")
MAX_SCAN_BYTES = 2 * 1024 * 1024


@dataclass(frozen=True)
class Finding:
    path: str
    line: int
    kind: str
    sample: str  # masked — never the secret

    def __str__(self) -> str:
        where = f"{self.path}:{self.line}" if self.line else self.path
        return f"{where} — {self.kind} ({self.sample})"


def _mask(value: str) -> str:
    return f"{value[:4]}…" if len(value) > 8 else "…"


def is_env_file(path: str) -> bool:
    name = path.rsplit("/", 1)[-1].lower()
    return (name == ".env" or name.startswith(".env.")) and name not in _ENV_ALLOWED


def scan(files: Mapping[str, bytes], paths: Iterable[str] | None = None) -> list[Finding]:
    """Scan `paths` (default: all) of `files`. Binary and very large files are skipped."""
    findings: list[Finding] = []
    for path in sorted(paths if paths is not None else files):
        data = files[path]
        if is_env_file(path):
            findings.append(Finding(path, 0, "environment file (holds secrets by convention)", "not scanned"))
            continue
        if len(data) > MAX_SCAN_BYTES or b"\0" in data[:4096]:
            continue
        text = data.decode("utf-8", "replace")
        for n, line in enumerate(text.splitlines(), 1):
            if len(line) > 5000:  # minified bundles: scan in chunks, keep line number
                chunks = [line[i : i + 5000] for i in range(0, len(line), 4500)]
            else:
                chunks = [line]
            for chunk in chunks:
                for kind, rx in PATTERNS:
                    m = rx.search(chunk)
                    if m:
                        findings.append(Finding(path, n, kind, _mask(m.group(0))))
    return findings


def redact(text: str) -> str:
    """Mask anything that looks like a secret in a log line."""
    for kind, rx in PATTERNS:
        text = rx.sub(lambda m: f"[redacted {kind}]", text)
    return text
