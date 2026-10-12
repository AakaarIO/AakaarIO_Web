import json
import re
from cryptography.fernet import Fernet


def encrypt(values, key):
    if not key:
        raise ValueError("DEPLOY_SECRET_KEY must be configured for runtime secrets")
    return Fernet(key.encode()).encrypt(json.dumps(values).encode()).decode()


def decrypt(value, key):
    return json.loads(Fernet(key.encode()).decrypt(value.encode())) if value else {}


def redact(message, secrets=()):
    for value in sorted((s for s in secrets if s), key=len, reverse=True):
        message = message.replace(value, "[REDACTED]")
    message = re.sub(
        r"(?i)(authorization|password|secret|token|api[_-]?key)(\s*[:=]\s*)[^\s,;]+",
        r"\1\2[REDACTED]",
        message,
    )
    message = re.sub(r"(https?://)[^\s/@]+:[^\s/@]+@", r"\1[REDACTED]@", message)
    return message[:4000]
