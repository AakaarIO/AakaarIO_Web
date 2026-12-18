"""What a new password must look like.

Used wherever someone chooses a password (change, set). Signing in never runs
these rules, so older passwords keep working until their owner changes them.
"""

from __future__ import annotations

import re

from shared.auth_rbac.password import BCRYPT_MAX_BYTES

MIN_LENGTH = 10
# A long passphrase is strong without mixing character kinds.
PASSPHRASE_LENGTH = 16

# The most-used passwords and their usual stems. Matching ignores case,
# digits and symbols, so "Password@123" and "qwerty2024!" are caught too.
_COMMON_STEMS = frozenset("""
    password passw0rd passwort motdepasse contrasena qwerty qwertyuiop asdfgh
    asdfghjkl zxcvbn zxcvbnm azerty letmein welcome iloveyou admin administrator
    login master monkey dragon football baseball cricket sunshine princess
    shadow superman batman trustno abc abcdef abcdefg abcdefgh secret orion
    aakaario changeme default guest test tester user root toor india hello
    freedom whatever starwars pokemon computer internet samsung google
    """.split())
_SEQUENCES = ("0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm")


class PasswordPolicyError(ValueError):
    """The password breaks a rule; the message says which, in plain words."""


def check_new_password(password: str, *, email: str = "", name: str = "") -> None:
    """Raise PasswordPolicyError if `password` isn't acceptable as a new password."""
    if len(password) < MIN_LENGTH:
        raise PasswordPolicyError(f"Use at least {MIN_LENGTH} characters.")
    if len(password.encode("utf-8")) > BCRYPT_MAX_BYTES:
        raise PasswordPolicyError(
            f"Use at most {BCRYPT_MAX_BYTES} bytes (about {BCRYPT_MAX_BYTES} letters)."
        )
    if password != password.strip():
        raise PasswordPolicyError("Don't start or end the password with a space.")

    lower = password.lower()
    if len(set(lower)) < 4 or _mostly_sequence(lower):
        raise PasswordPolicyError(
            "That password is too easy to guess. Avoid repeats and runs like 12345 or abcde."
        )
    letters = re.sub(r"[^a-z]", "", lower)
    if letters in _COMMON_STEMS or any(stem == letters.rstrip("s") for stem in _COMMON_STEMS):
        raise PasswordPolicyError(
            "That's one of the most common passwords. Choose something less predictable."
        )

    for part in _personal_parts(email, name):
        if part in lower:
            raise PasswordPolicyError("Don't use your name or email in your password.")

    if len(password) < PASSPHRASE_LENGTH and _kinds(password) < 3:
        raise PasswordPolicyError(
            "Mix at least three of: lowercase, uppercase, numbers, symbols. "
            f"Or use a longer passphrase ({PASSPHRASE_LENGTH}+ characters)."
        )


def _kinds(password: str) -> int:
    return sum(
        bool(re.search(p, password)) for p in (r"[a-z]", r"[A-Z]", r"[0-9]", r"[^A-Za-z0-9]")
    )


def _mostly_sequence(lower: str) -> bool:
    """True when a run like 1234567 or qwertyu makes up most of the password."""
    run = 0
    for seq in _SEQUENCES:
        for size in range(len(lower), 4, -1):
            if any(
                lower[i : i + size] in seq or lower[i : i + size] in seq[::-1]
                for i in range(len(lower) - size + 1)
            ):
                run = max(run, size)
                break
    return run * 2 >= len(lower)


def _personal_parts(email: str, name: str) -> list[str]:
    local = email.split("@", 1)[0].lower()
    parts = re.split(r"[^a-z0-9]+", local) + [local] + re.split(r"\s+", name.lower())
    return [p for p in {p.strip() for p in parts} if len(p) >= 4]


__all__ = ["MIN_LENGTH", "PASSPHRASE_LENGTH", "PasswordPolicyError", "check_new_password"]
