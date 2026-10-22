import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import os
from dotenv import load_dotenv

load_dotenv()

SMTP_HOST = os.getenv("SMTP_HOST")
SMTP_PORT = int(os.getenv("SMTP_PORT") or 587)
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")


def send_email(receiver_email: str, subject: str, body: str):
    try:
        print("Connecting SMTP...")

        msg = MIMEMultipart()
        msg["From"] = SMTP_USER
        msg["To"] = receiver_email
        msg["Subject"] = subject

        msg.attach(MIMEText(body, "plain"))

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