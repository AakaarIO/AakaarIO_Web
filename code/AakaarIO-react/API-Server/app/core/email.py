import os
import smtplib
import random
from datetime import datetime, timedelta
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Optional


def generate_otp(length: int = 6) -> str:
    """Generate a random 6-digit OTP code."""
    return ''.join([str(random.randint(0, 9)) for _ in range(length)])


def get_otp_expiry(minutes: int = 10) -> datetime:
    """Get expiry time for OTP (default 10 minutes from now)."""
    return datetime.now() + timedelta(minutes=minutes)


def send_email(
    to_email: str,
    subject: str,
    body: str,
    html_body: Optional[str] = None
) -> tuple[bool, str]:
    """
    Send an email using SMTP (Gmail).

    Args:
        to_email: Recipient email address
        subject: Email subject
        body: Plain text email body
        html_body: Optional HTML email body

    Returns:
        tuple of (success: bool, message: str)
    """
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER")
    smtp_password = os.getenv("SMTP_PASSWORD")

    if not smtp_user or not smtp_password:
        return False, "SMTP credentials not configured"

    try:
        # Create message
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = smtp_user
        msg["To"] = to_email

        # Add plain text body
        msg.attach(MIMEText(body, "plain"))

        # Add HTML body if provided
        if html_body:
            msg.attach(MIMEText(html_body, "html"))

        # Connect to SMTP server and send
        with smtplib.SMTP(smtp_host, smtp_port) as server:
            server.starttls()  # Enable TLS
            server.login(smtp_user, smtp_password)
            server.sendmail(smtp_user, to_email, msg.as_string())

        return True, "Email sent successfully"

    except smtplib.SMTPAuthenticationError:
        return False, "SMTP authentication failed. Check your credentials."
    except smtplib.SMTPException as e:
        return False, f"SMTP error: {str(e)}"
    except Exception as e:
        return False, f"Failed to send email: {str(e)}"


def send_otp_email(to_email: str, otp_code: str) -> tuple[bool, str]:
    """
    Send OTP verification email to user.

    Args:
        to_email: Recipient email address
        otp_code: The 6-digit OTP code

    Returns:
        tuple of (success: bool, message: str)
    """
    subject = "Your AakaarIO Verification Code"

    plain_body = f"""
Hello,

Your verification code is: {otp_code}

This code will expire in 10 minutes.

If you did not request this code, please ignore this email.

Best regards,
AakaarIO Team
"""

    html_body = f"""
<!DOCTYPE html>
<html>
<head>
    <style>
        body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
        .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
        .code {{ font-size: 32px; font-weight: bold; letter-spacing: 8px; 
                 color: #4CAF50; padding: 20px; background: #f4f4f4; 
                 border-radius: 8px; text-align: center; margin: 20px 0; }}
        .footer {{ font-size: 12px; color: #666; margin-top: 30px; }}
    </style>
</head>
<body>
    <div class="container">
        <h2>Hello,</h2>
        <p>Your verification code is:</p>
        <div class="code">{otp_code}</div>
        <p>This code will expire in <strong>10 minutes</strong>.</p>
        <p>If you did not request this code, please ignore this email.</p>
        <div class="footer">
            <p>Best regards,<br>AakaarIO Team</p>
        </div>
    </div>
</body>
</html>
"""

    return send_email(to_email, subject, plain_body, html_body)
