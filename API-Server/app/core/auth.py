import hashlib
import hmac
import secrets
from base64 import b64encode
from io import BytesIO
from json import dumps
from typing import Literal

from pyotp import TOTP
from qrcode import QRCode

from app.models import SessionDep, get_user_by_id
from app.models.user import User


def verify2FAcode(uid: str, code: str | None, session: SessionDep) -> bool:
    user = get_user_by_id(uid, session)
    return user is not None and verify_totp(user, code)


def verify_totp(user: User, code: str | None) -> bool:
    if not code or not user.twoFA_secret:
        return False
    # valid_window=1 tolerates one 30 s step of clock drift either way.
    return bool(TOTP(str(user.twoFA_secret)).verify(str(code).strip(), valid_window=1))


def get_2FA_uri(user: User) -> str | None:
    if user is None or not user.twoFA_secret:
        return None
    return TOTP(str(user.twoFA_secret)).provisioning_uri(
        name=user.email,
        issuer_name="AakaarIO",
    )


def get_qrcode(data: str | None = None, **kwargs) -> tuple[Literal[200, 500], str]:
    qr = QRCode(version=1, box_size=10, border=1)

    if kwargs:
        qr.add_data(dumps(kwargs))
    if data is not None:
        qr.add_data(data)

    qr.make(fit=True)
    img = qr.make_image(fill='black', back_color='white')

    try:
        img_io = BytesIO()
        img.save(img_io, 'PNG')
        img_io.seek(0)
        return 200, f'data:image/png;base64,{b64encode(img_io.getvalue()).decode()}'
    except Exception:
        return 500, "Could not render QR code"


# ── one-time codes ─────────────────────────────────────────────────────────
def new_otp() -> str:
    """Six digits from the OS CSPRNG (was random.randint, which is predictable)."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def otp_matches(stored_hash: str | None, code: str) -> bool:
    if not stored_hash:
        return False
    return hmac.compare_digest(stored_hash, hash_otp(code))
