from app.models import (
    SessionDep,
    get_user_by_id
)

from app.models.user import User

from pyotp import TOTP
from qrcode import QRCode

from base64 import b64encode
from typing import Literal
from json import dumps
from io import BytesIO


# ---------------- GET USER ---------------- #

def get_user(email: str, session):
    print("LOGIN EMAIL:", repr(email))

    all_users = session.query(User).all()
    print("ALL USERS:", [u.email for u in all_users])

    user = session.query(User).filter(
        User.email.ilike(email.strip())
    ).first()

    print("FOUND USER:", user)

    return user


# ---------------- VERIFY 2FA ---------------- #

def verify2FAcode(uid: str, code: str, session: SessionDep) -> bool:
    user = get_user_by_id(uid, session)

    if user is not None:
        totp = TOTP(str(user.twoFA_secret))

        if totp.verify(code):
            return True

    return False

# ---------------- GET 2FA URI ---------------- #

def get_2FA_uri(user: User) -> str | None:
    if user is not None:

        uri = TOTP(
            str(user.twoFA_secret)
        ).provisioning_uri(
            name=user.email,
            issuer_name="IntelAICanvas"
        )

        return uri

    return None


# ---------------- GENERATE QR CODE ---------------- #

def get_qrcode(
    data: str | None = None,
    **kwargs
) -> tuple[Literal[200, 500], str]:

    qr = QRCode(
        version=1,
        box_size=10,
        border=1
    )

    if kwargs:
        qr.add_data(dumps(kwargs))

    if data is not None:
        qr.add_data(data)

    qr.make(fit=True)

    img = qr.make_image(
        fill='black',
        back_color='white'
    )

    try:
        img_io = BytesIO()

        img.save(img_io, 'PNG')

        img_io.seek(0)

        qr_base64 = b64encode(
            img_io.getvalue()
        ).decode()

        return 200, f'data:image/png;base64,{qr_base64}'

    except Exception as E:
        return 500, str(E)