"""Keys for signing and reading tokens, in the form the token library asks for.

PyJWT 2.16 wants a key bound to one algorithm (``jwt.Key``) and warns about a
bare string; PyJWT 3 refuses one. Older versions have no ``jwt.Key`` and take
the bare key. ``token_key`` gives whichever the installed version needs.
"""

from __future__ import annotations

from typing import Any

import jwt


def token_key(key: str | bytes, algorithm: str) -> Any:
    """``key`` ready for ``jwt.encode`` / ``jwt.decode`` with ``algorithm``.

    An HMAC secret (HS256 and the like) is used exactly as given, as before. Any
    other key (a PEM for RS256 or EdDSA) is loaded for that algorithm, which
    raises ``jwt.InvalidKeyError`` when it is not a key of that kind.
    """
    bound = getattr(jwt, "Key", None)
    if bound is None:
        return key
    if algorithm.upper().startswith("HS"):
        return bound.from_secret(key, algorithm)
    return bound.load(key, algorithm)


__all__ = ["token_key"]
