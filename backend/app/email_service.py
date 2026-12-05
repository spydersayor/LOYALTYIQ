"""Gmail / SMTP email delivery service for LOYALTYIQ OTP verification."""

from __future__ import annotations

import logging
import smtplib
import socket
import time
from email.message import EmailMessage
from typing import Any

from fastapi import HTTPException, status

from app import config

logger = logging.getLogger("loyaltyiq.email")


def send_otp_email(
    recipient_email: str,
    full_name: str,
    otp_code: str,
    purpose: str,
) -> dict[str, Any]:
    """Send a 6-digit verification code via Gmail/SMTP. Fails closed if SMTP is unconfigured."""
    subject_map = {
        "register": "LOYALTYIQ — Verify Your Email Address",
        "login": "LOYALTYIQ — Your Sign-In Verification Code",
        "reset": "LOYALTYIQ — Password Reset Verification Code",
    }
    action_label_map = {
        "register": "complete your LOYALTYIQ account registration",
        "login": "complete your sign-in to LOYALTYIQ",
        "reset": "reset your LOYALTYIQ password",
    }

    subject = subject_map.get(purpose, "LOYALTYIQ — Security Verification Code")
    action_label = action_label_map.get(purpose, "verify your identity")
    ttl = config.OTP_TTL_MINUTES

    if not config.SMTP_USER or not config.SMTP_PASSWORD:
        logger.warning("SMTP delivery unavailable: credentials not configured (purpose=%s)", purpose)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Email verification service is not configured. "
                "Set LOYALTYIQ_SMTP_USER and LOYALTYIQ_SMTP_PASSWORD in environment variables."
            ),
        )

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = config.SMTP_FROM or config.SMTP_USER
    msg["To"] = recipient_email

    plain_body = (
        f"Hello {full_name},\n\n"
        f"Use the following 6-digit verification code to {action_label}:\n\n"
        f"    {otp_code}\n\n"
        f"This code expires in {ttl} minutes. If you did not request this, you can safely ignore this email.\n\n"
        f"— LOYALTYIQ Security (Predict. Explain. Retain.)"
    )
    html_body = f"""
    <div style="font-family:Inter,Arial,sans-serif;background:#070b18;color:#f1f5f9;padding:28px;border-radius:12px;">
      <div style="max-width:480px;margin:0 auto;background:#11182c;border:1px solid rgba(139,92,246,0.35);border-radius:12px;padding:24px;">
        <h2 style="margin:0 0 8px;color:#ffffff;">LOYALTYIQ</h2>
        <p style="margin:0 0 18px;color:#94a3b8;font-size:13px;">Predict. Explain. Retain.</p>
        <p style="font-size:14px;line-height:1.5;">Hello <strong>{full_name}</strong>,</p>
        <p style="font-size:14px;line-height:1.5;color:#cbd5e1;">
          Enter this 6-digit verification code to {action_label}:
        </p>
        <div style="margin:20px 0;padding:16px;text-align:center;background:#0c1326;border:1px solid rgba(139,92,246,0.45);border-radius:10px;font-size:28px;font-weight:800;letter-spacing:8px;color:#a78bfa;">
          {otp_code}
        </div>
        <p style="font-size:12px;color:#94a3b8;">
          This code expires in {ttl} minutes. Never share your verification code with anyone.
        </p>
      </div>
    </div>
    """

    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    timeout_sec = config.SMTP_TIMEOUT_SECONDS
    deadline = time.monotonic() + timeout_sec

    def _apply_remaining_timeout(smtp_server: smtplib.SMTP) -> None:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError(f"SMTP workflow exceeded {timeout_sec}s total budget")
        if smtp_server.sock is not None:
            smtp_server.sock.settimeout(remaining)

    try:
        with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=timeout_sec) as server:
            _apply_remaining_timeout(server)
            server.ehlo()
            _apply_remaining_timeout(server)
            server.starttls()
            _apply_remaining_timeout(server)
            server.ehlo()
            _apply_remaining_timeout(server)
            server.login(config.SMTP_USER, config.SMTP_PASSWORD)
            _apply_remaining_timeout(server)
            server.send_message(msg)
        return {"delivered": True, "mode": "smtp"}
    except (TimeoutError, socket.timeout) as exc:
        logger.error(
            "SMTP delivery timed out after %ss (host=%s, port=%s, purpose=%s): %s",
            timeout_sec,
            config.SMTP_HOST,
            config.SMTP_PORT,
            purpose,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=(
                f"Email verification service timed out after {timeout_sec}s while connecting to SMTP. "
                "Please try again."
            ),
        ) from exc
    except Exception as exc:
        logger.error(
            "SMTP delivery failed (host=%s, port=%s, purpose=%s): %s",
            config.SMTP_HOST,
            config.SMTP_PORT,
            purpose,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to send verification email via SMTP ({type(exc).__name__}).",
        ) from exc
