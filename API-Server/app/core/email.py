import logging
import os
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from dotenv import load_dotenv

load_dotenv()

log = logging.getLogger("aakaario.email")

SMTP_HOST = os.getenv("SMTP_HOST")
SMTP_PORT = int(os.getenv("SMTP_PORT") or 587)
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")
SMTP_FROM = os.getenv("SMTP_FROM") or SMTP_USER
SMTP_TIMEOUT_SECONDS = 10


def send_email(receiver_email: str, subject: str, body: str) -> bool:
    """Send a plain-text email. Raises on failure; callers decide what to expose."""
    if not SMTP_HOST or not SMTP_USER:
        log.warning("SMTP is not configured; email to %s not sent", receiver_email.split("@")[-1])
        return False

    msg = MIMEMultipart()
    msg["From"] = SMTP_FROM or ""
    msg["To"] = receiver_email
    msg["Subject"] = subject
    msg.attach(MIMEText(body, "plain"))

    # A bounded timeout: a hung SMTP server must not pin a worker forever.
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD or "")
        server.sendmail(SMTP_FROM or SMTP_USER, receiver_email, msg.as_string())
    log.info("email sent (%s)", subject)
    return True
