"""Authentication, Gmail/SMTP 6-digit OTP verification, password reset, and role management."""

from __future__ import annotations

import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from app import config
from app.auth import (
    create_access_token,
    get_current_user,
    hash_otp_code,
    hash_password,
    hash_reset_token,
    require_admin,
    serialize_user,
    verify_password,
)
from app.database import db_session
from app.email_service import send_otp_email
from app.schemas import (
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResendOtpRequest,
    ResetPasswordRequest,
    UserRoleUpdateRequest,
    VerifyOtpRequest,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])
MAX_OTP_ATTEMPTS = 5


def _create_otp_token(
    conn,
    user_id: int,
    purpose: str,
) -> str:
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(minutes=config.OTP_TTL_MINUTES)).isoformat()
    raw_code = f"{secrets.randbelow(900000) + 100000}"

    conn.execute(
        "UPDATE email_otp_tokens SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0",
        (user_id, purpose),
    )
    conn.execute(
        """
        INSERT INTO email_otp_tokens (user_id, purpose, otp_hash, attempts, expires_at, used, created_at)
        VALUES (?, ?, ?, 0, ?, 0, ?)
        """,
        (user_id, purpose, hash_otp_code(user_id, purpose, raw_code), expires_at, now.isoformat()),
    )
    return raw_code


def _send_otp_and_build_response(
    email: str,
    full_name: str,
    raw_code: str,
    purpose: str,
) -> dict[str, Any]:
    delivery = send_otp_email(email, full_name, raw_code, purpose)
    return {
        "verification_required": True,
        "purpose": purpose,
        "email": email,
        "expires_in_minutes": config.OTP_TTL_MINUTES,
        "delivery_mode": delivery["mode"],
        "message": f"A 6-digit verification code has been sent to {email}.",
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()

        if existing:
            if existing["is_verified"]:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email address already exists.",
                )
            # Unverified re-registration refreshes password & resends verification OTP
            conn.execute(
                "UPDATE users SET full_name = ?, password_hash = ? WHERE id = ?",
                (payload.full_name, hash_password(payload.password), existing["id"]),
            )
            user_id = existing["id"]
        else:
            pw_hash = hash_password(payload.password)
            cur = conn.execute(
                """
                INSERT INTO users (full_name, email, password_hash, role, is_active, is_verified, created_at)
                VALUES (?, ?, ?, 'Authorized Reviewer', 1, 0, ?)
                """,
                (payload.full_name, payload.email, pw_hash, now_iso),
            )
            user_id = cur.lastrowid

        raw_code = _create_otp_token(conn, user_id=user_id, purpose="register")

    verification_payload = _send_otp_and_build_response(
        email=payload.email,
        full_name=payload.full_name,
        raw_code=raw_code,
        purpose="register",
    )
    return {"status": "ok", "data": verification_payload}


@router.post("/login")
def login_user(payload: LoginRequest) -> dict[str, Any]:
    with db_session() as conn:
        user_row = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
        if not user_row or not verify_password(payload.password, user_row["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email address or password.",
            )
        if not user_row["is_active"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This user account is deactivated.",
            )

        is_verified = bool(user_row["is_verified"])
        otp_dispatch: tuple[str, str, str, str] | None = None
        if not is_verified or config.REQUIRE_LOGIN_OTP:
            purpose = "register" if not is_verified else "login"
            raw_code = _create_otp_token(conn, user_id=user_row["id"], purpose=purpose)
            otp_dispatch = (user_row["email"], user_row["full_name"], raw_code, purpose)
        else:
            now_iso = datetime.now(timezone.utc).isoformat()
            conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now_iso, user_row["id"]))
            updated_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_row["id"],)).fetchone()

    if otp_dispatch is not None:
        email, full_name, raw_code, purpose = otp_dispatch
        verification_payload = _send_otp_and_build_response(
            email=email,
            full_name=full_name,
            raw_code=raw_code,
            purpose=purpose,
        )
        verification_payload["remember_me"] = payload.remember_me
        return {"status": "ok", "data": verification_payload}

    user = serialize_user(updated_row)
    token, expires_at = create_access_token(user, remember_me=payload.remember_me)
    return {
        "status": "ok",
        "data": {
            "verification_required": False,
            "access_token": token,
            "token_type": "bearer",
            "expires_at": expires_at,
            "user": user,
        },
    }


@router.post("/verify-otp")
def verify_otp(payload: VerifyOtpRequest) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    with db_session() as conn:
        user_row = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
        if not user_row or not user_row["is_active"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid verification request.",
            )

        otp_row = conn.execute(
            """
            SELECT * FROM email_otp_tokens
            WHERE user_id = ? AND purpose = ? AND used = 0
            ORDER BY id DESC
            LIMIT 1
            """,
            (user_row["id"], payload.purpose),
        ).fetchone()

        if not otp_row:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No active verification code found. Please request a new code.",
            )

        if datetime.fromisoformat(otp_row["expires_at"]) < now:
            conn.execute("UPDATE email_otp_tokens SET used = 1 WHERE id = ?", (otp_row["id"],))
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Verification code expired. Please click Resend Code.",
            )

        expected_hash = otp_row["otp_hash"]
        actual_hash = hash_otp_code(user_row["id"], payload.purpose, payload.otp_code)
        if not hmac.compare_digest(actual_hash, expected_hash):
            next_attempts = otp_row["attempts"] + 1
            if next_attempts >= MAX_OTP_ATTEMPTS:
                conn.execute(
                    "UPDATE email_otp_tokens SET attempts = ?, used = 1 WHERE id = ?",
                    (next_attempts, otp_row["id"]),
                )
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Too many incorrect attempts. Please request a new verification code.",
                )
            conn.execute(
                "UPDATE email_otp_tokens SET attempts = ? WHERE id = ?",
                (next_attempts, otp_row["id"]),
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Incorrect 6-digit verification code ({MAX_OTP_ATTEMPTS - next_attempts} attempts remaining).",
            )

        conn.execute("UPDATE email_otp_tokens SET used = 1 WHERE id = ?", (otp_row["id"],))
        conn.execute(
            "UPDATE users SET is_verified = 1, last_login_at = ? WHERE id = ?",
            (now_iso, user_row["id"]),
        )
        updated_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_row["id"],)).fetchone()

    user = serialize_user(updated_row)
    token, expires_at = create_access_token(user, remember_me=payload.remember_me)
    return {
        "status": "ok",
        "data": {
            "verification_required": False,
            "access_token": token,
            "token_type": "bearer",
            "expires_at": expires_at,
            "user": user,
        },
    }


@router.post("/resend-otp")
def resend_otp(payload: ResendOtpRequest) -> dict[str, Any]:
    with db_session() as conn:
        user_row = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
        if not user_row or not user_row["is_active"]:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Account not found.",
            )
        raw_code = _create_otp_token(conn, user_id=user_row["id"], purpose=payload.purpose)
        user_email = user_row["email"]
        user_full_name = user_row["full_name"]

    verification_payload = _send_otp_and_build_response(
        email=user_email,
        full_name=user_full_name,
        raw_code=raw_code,
        purpose=payload.purpose,
    )
    return {"status": "ok", "data": verification_payload}


@router.get("/me")
def get_me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    clean_user = {k: v for k, v in current_user.items() if not k.startswith("_")}
    return {"status": "ok", "data": clean_user}


@router.post("/logout")
def logout_user(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    jti = current_user.get("_jti")
    exp_ts = current_user.get("_exp")
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        conn.execute("DELETE FROM revoked_tokens WHERE expires_at < ?", (now_iso,))
        if jti:
            exp_iso = (
                datetime.fromtimestamp(exp_ts, tz=timezone.utc).isoformat()
                if exp_ts
                else now_iso
            )
            conn.execute(
                "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)",
                (jti, exp_iso),
            )
    return {"status": "ok", "data": {"logged_out": True}}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(minutes=config.OTP_TTL_MINUTES)).isoformat()
    reset_dispatch: tuple[str, str, str] | None = None

    with db_session() as conn:
        user_row = conn.execute(
            "SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
        if user_row:
            raw_code = f"{secrets.randbelow(900000) + 100000}"
            conn.execute(
                "UPDATE password_reset_tokens SET used = 1 WHERE user_id = ? AND used = 0",
                (user_row["id"],),
            )
            conn.execute(
                """
                INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used, created_at)
                VALUES (?, ?, ?, 0, ?)
                """,
                (user_row["id"], hash_reset_token(raw_code), expires_at, now.isoformat()),
            )
            reset_dispatch = (user_row["email"], user_row["full_name"], raw_code)

    if reset_dispatch is not None:
        target_email, target_name, raw_code = reset_dispatch
        send_otp_email(target_email, target_name, raw_code, "reset")

    return {
        "status": "ok",
        "data": {
            "message": "If an account exists for that email address, a 6-digit verification reset code has been sent.",
        },
    }


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    token_digest = hash_reset_token(payload.reset_code)

    with db_session() as conn:
        user_row = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
        if not user_row:
            raise HTTPException(status_code=400, detail="Invalid email address or reset code.")

        token_row = conn.execute(
            """
            SELECT * FROM password_reset_tokens
            WHERE user_id = ? AND token_hash = ? AND used = 0
            ORDER BY id DESC
            LIMIT 1
            """,
            (user_row["id"], token_digest),
        ).fetchone()
        if not token_row:
            raise HTTPException(status_code=400, detail="Invalid or already used reset code.")

        if datetime.fromisoformat(token_row["expires_at"]) < now:
            raise HTTPException(status_code=400, detail="Reset code has expired. Please request a new one.")

        conn.execute(
            "UPDATE users SET password_hash = ?, is_verified = 1 WHERE id = ?",
            (hash_password(payload.new_password), user_row["id"]),
        )
        conn.execute(
            "UPDATE password_reset_tokens SET used = 1 WHERE id = ?",
            (token_row["id"],),
        )

    return {
        "status": "ok",
        "data": {"message": "Password updated successfully. You may now sign in with your new password."},
    }


@router.get("/users")
def list_users(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
    return {"status": "ok", "data": [serialize_user(r) for r in rows]}


@router.patch("/users/{user_id}/role")
def update_user_role(
    user_id: int,
    payload: UserRoleUpdateRequest,
    current_admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    with db_session() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="User not found.")

        if target["role"] == "Admin" and payload.role != "Admin":
            admin_count = conn.execute(
                "SELECT COUNT(*) FROM users WHERE role = 'Admin' AND is_active = 1"
            ).fetchone()[0]
            if admin_count <= 1:
                raise HTTPException(
                    status_code=400,
                    detail="Cannot demote the last active Admin account.",
                )

        if target["id"] == current_admin["id"] and payload.role != "Admin":
            raise HTTPException(
                status_code=400,
                detail="Admins cannot demote their own active session.",
            )

        conn.execute("UPDATE users SET role = ? WHERE id = ?", (payload.role, user_id))
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

    return {"status": "ok", "data": serialize_user(updated)}
