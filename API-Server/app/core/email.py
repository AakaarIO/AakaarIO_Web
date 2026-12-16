import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.utils import formataddr
import os
from dotenv import load_dotenv

load_dotenv()

SMTP_HOST = os.getenv("SMTP_HOST")
SMTP_PORT = int(os.getenv("SMTP_PORT") or 587)
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")


def send_email(receiver_email: str, subject: str, body: str, html: str | None = None,
               from_name: str | None = None):
    """Plain text, plus an HTML version when `html` is given (clients pick the best)."""
    try:
        print("Connecting SMTP...")

        msg = MIMEMultipart("alternative") if html else MIMEMultipart()
        msg["From"] = formataddr((from_name, SMTP_USER)) if from_name and SMTP_USER else SMTP_USER
        msg["To"] = receiver_email
        msg["Subject"] = subject

        msg.attach(MIMEText(body, "plain", "utf-8"))
        if html:
            msg.attach(MIMEText(html, "html", "utf-8"))

        if not SMTP_HOST or not SMTP_USER:
            raise RuntimeError("SMTP isn't configured (SMTP_HOST / SMTP_USER)")
        server = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20)
        server.starttls()

        server.login(SMTP_USER, SMTP_PASSWORD)

        server.sendmail(
            SMTP_USER,
            receiver_email,
            msg.as_string()
        )

        server.quit()

        print("Mail sent successfully")
        return True

    except Exception as e:
        print("MAIL ERROR:", repr(e))
        raise e