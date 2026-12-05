"""Automated end-to-end API, Gmail/SMTP OTP auth, and ML tests for LOYALTYIQ."""

from __future__ import annotations

import asyncio
import sys
import tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import config
from app.main import app


async def _run_all_api_checks(db_file: Path) -> None:
    orig_db_path = config.DB_PATH
    orig_smtp_user = config.SMTP_USER
    orig_smtp_pass = config.SMTP_PASSWORD
    orig_env = config.ENV
    config.DB_PATH = db_file
    try:
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                # 1. Public health check & protected route enforcement
                health_res = await client.get("/health")
                assert health_res.status_code == 200
                body = health_res.json()
                assert body["status"] == "ok"
                assert body["data"]["model_loaded"] is True
                assert body["data"]["explainer_loaded"] is True
                assert body["data"]["customers_count"] > 0

                for protected_path in (
                    "/model/info",
                    "/auth/me",
                    "/auth/users",
                    "/customers",
                    "/retention/actions",
                    "/analytics/overview",
                ):
                    unauth = await client.get(protected_path)
                    assert unauth.status_code == 401, f"Expected 401 on {protected_path}, got {unauth.status_code}"

                # 1b. Email validation rejects malformed addresses across auth schemas
                for bad_email in ("plainaddress", "user@domain..com", "user@.com", "user@-bad.com"):
                    bad_login_email = await client.post(
                        "/auth/login",
                        json={"email": bad_email, "password": "Password1"},
                    )
                    assert bad_login_email.status_code == 422, f"Expected 422 for {bad_email}"
                    bad_reset_email = await client.post(
                        "/auth/reset-password",
                        json={
                            "email": bad_email,
                            "reset_code": "123456",
                            "new_password": "NewPassword9",
                            "confirm_password": "NewPassword9",
                        },
                    )
                    assert bad_reset_email.status_code == 422, f"Expected 422 on reset for {bad_email}"

                # 1c. Missing SMTP credentials must fail closed (503) even in development mode
                config.SMTP_USER = ""
                config.SMTP_PASSWORD = ""
                config.ENV = "development"
                dev_missing_smtp = await client.post(
                    "/auth/register",
                    json={
                        "full_name": "Priya Nair",
                        "email": "priya@gmail.com",
                        "password": "Password1",
                        "confirm_password": "Password1",
                    },
                )
                assert dev_missing_smtp.status_code == 503
                assert "dev_otp_code" not in dev_missing_smtp.text

                # Capture delivered OTPs via mocked send_otp_email (no OTPs ever returned in API responses)
                sent_emails: list[dict[str, str]] = []

                def _capture_send_otp(recipient_email: str, full_name: str, otp_code: str, purpose: str):
                    sent_emails.append(
                        {
                            "email": recipient_email,
                            "full_name": full_name,
                            "otp_code": otp_code,
                            "purpose": purpose,
                        }
                    )
                    return {"delivered": True, "mode": "smtp"}

                with patch("app.routers.auth.send_otp_email", side_effect=_capture_send_otp):
                    # 2. Registration validation & 6-digit OTP verification flow
                    bad_reg = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Priya Nair",
                            "email": "priya@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password2",
                        },
                    )
                    assert bad_reg.status_code == 422

                    reg_res = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Priya Nair",
                            "email": "priya@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password1",
                        },
                    )
                    assert reg_res.status_code == 201
                    reg_data = reg_res.json()["data"]
                    assert reg_data["verification_required"] is True
                    assert reg_data["purpose"] == "register"
                    assert "dev_otp_code" not in reg_data
                    reg_otp = sent_emails[-1]["otp_code"]
                    assert len(reg_otp) == 6 and reg_otp.isdigit()

                    # Wrong OTP rejected
                    wrong_otp = await client.post(
                        "/auth/verify-otp",
                        json={
                            "email": "priya@gmail.com",
                            "otp_code": "000000" if reg_otp != "000000" else "111111",
                            "purpose": "register",
                        },
                    )
                    assert wrong_otp.status_code == 401

                    # Resend OTP issues fresh code & verify completes registration
                    resend_res = await client.post(
                        "/auth/resend-otp",
                        json={"email": "priya@gmail.com", "purpose": "register"},
                    )
                    assert resend_res.status_code == 200
                    assert "dev_otp_code" not in resend_res.json()["data"]
                    fresh_reg_otp = sent_emails[-1]["otp_code"]

                    verify_reg = await client.post(
                        "/auth/verify-otp",
                        json={
                            "email": "priya@gmail.com",
                            "otp_code": fresh_reg_otp,
                            "purpose": "register",
                        },
                    )
                    assert verify_reg.status_code == 200
                    verify_data = verify_reg.json()["data"]
                    assert verify_data["user"]["is_verified"] is True
                    assert verify_data["user"]["role"] == "Authorized Reviewer"

                    # Duplicate registration on verified email blocked with 409
                    dup_reg = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Priya Nair",
                            "email": "priya@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password1",
                        },
                    )
                    assert dup_reg.status_code == 409

                    # 3. Forgot Password -> Reset Password -> 2-step Login OTP
                    forgot_res = await client.post(
                        "/auth/forgot-password",
                        json={"email": "priya@gmail.com"},
                    )
                    assert forgot_res.status_code == 200
                    assert "dev_reset_code" not in forgot_res.json()["data"]
                    reset_code = sent_emails[-1]["otp_code"]
                    assert len(reset_code) == 6 and reset_code.isdigit()

                    reset_res = await client.post(
                        "/auth/reset-password",
                        json={
                            "email": "priya@gmail.com",
                            "reset_code": reset_code,
                            "new_password": "NewPassword9",
                            "confirm_password": "NewPassword9",
                        },
                    )
                    assert reset_res.status_code == 200

                    login_step1 = await client.post(
                        "/auth/login",
                        json={"email": "priya@gmail.com", "password": "NewPassword9", "remember_me": True},
                    )
                    assert login_step1.status_code == 200
                    login_challenge = login_step1.json()["data"]
                    assert login_challenge["verification_required"] is True
                    assert login_challenge["purpose"] == "login"
                    assert "dev_otp_code" not in login_challenge
                    login_otp = sent_emails[-1]["otp_code"]

                    login_step2 = await client.post(
                        "/auth/verify-otp",
                        json={
                            "email": "priya@gmail.com",
                            "otp_code": login_otp,
                            "purpose": "login",
                            "remember_me": True,
                        },
                    )
                    assert login_step2.status_code == 200
                    priya_token = login_step2.json()["data"]["access_token"]
                    priya_headers = {"Authorization": f"Bearer {priya_token}"}

                # 4. Verify Gmail SMTP delivery path via mocked smtplib.SMTP (ensures real STARTTLS/login/send_message)
                config.SMTP_USER = "sender@gmail.com"
                config.SMTP_PASSWORD = "app-password-demo"
                mock_smtp_instance = MagicMock()
                mock_smtp_cm = MagicMock()
                mock_smtp_cm.__enter__.return_value = mock_smtp_instance
                with patch("app.email_service.smtplib.SMTP", return_value=mock_smtp_cm) as smtp_cls:
                    smtp_login = await client.post(
                        "/auth/login",
                        json={"email": "admin@loyaltyiq.ai", "password": "Admin@1234", "remember_me": False},
                    )
                    assert smtp_login.status_code == 200
                    smtp_data = smtp_login.json()["data"]
                    assert smtp_data["delivery_mode"] == "smtp"
                    assert "dev_otp_code" not in smtp_data
                    smtp_cls.assert_called_once_with(
                        config.SMTP_HOST,
                        config.SMTP_PORT,
                        timeout=config.SMTP_TIMEOUT_SECONDS,
                    )
                    mock_smtp_instance.starttls.assert_called_once()
                    mock_smtp_instance.login.assert_called_once_with("sender@gmail.com", "app-password-demo")
                    mock_smtp_instance.send_message.assert_called_once()

                # Production mode without SMTP creds must fail closed (503)
                config.SMTP_USER = ""
                config.SMTP_PASSWORD = ""
                config.ENV = "production"
                prod_missing_smtp = await client.post(
                    "/auth/login",
                    json={"email": "admin@loyaltyiq.ai", "password": "Admin@1234"},
                )
                assert prod_missing_smtp.status_code == 503
                config.ENV = "development"

                # 5. Role Guards: Reviewer cannot access Admin endpoints; Seeded Admin can
                forbidden_users = await client.get("/auth/users", headers=priya_headers)
                assert forbidden_users.status_code == 403

                with patch("app.routers.auth.send_otp_email", side_effect=_capture_send_otp):
                    admin_step1 = await client.post(
                        "/auth/login",
                        json={"email": "admin@loyaltyiq.ai", "password": "Admin@1234", "remember_me": False},
                    )
                    assert "dev_otp_code" not in admin_step1.json()["data"]
                    admin_otp = sent_emails[-1]["otp_code"]
                admin_step2 = await client.post(
                    "/auth/verify-otp",
                    json={"email": "admin@loyaltyiq.ai", "otp_code": admin_otp, "purpose": "login"},
                )
                assert admin_step2.status_code == 200
                admin_data = admin_step2.json()["data"]
                assert admin_data["user"]["role"] == "Admin"
                admin_headers = {"Authorization": f"Bearer {admin_data['access_token']}"}

                users_res = await client.get("/auth/users", headers=admin_headers)
                assert users_res.status_code == 200
                assert len(users_res.json()["data"]) >= 3

                info = await client.get("/model/info", headers=priya_headers)
                assert info.status_code == 200
                assert info.json()["data"]["metrics"]["roc_auc"] > 0.75

                # 6. Simplified 13-field Analyze Payload + Revenue at Risk + SHAP
                simplified_payload = {
                    "customer_id": "CUST-TEST-9001",
                    "customer_name": "Jordan Mercer",
                    "tenure": 2,
                    "phone_service": "Yes",
                    "multiple_lines": "No",
                    "internet_service": "Fiber optic",
                    "online_security": "No",
                    "contract": "Month-to-month",
                    "paperless_billing": "Yes",
                    "payment_method": "Electronic check",
                    "tech_support": "No",
                    "monthly_charges": 96.5,
                    "total_charges": 193.0,
                    "save_prediction": True,
                    "save_recommendation": True,
                }
                res = await client.post("/analyze", json=simplified_payload, headers=priya_headers)
                assert res.status_code == 200
                data = res.json()["data"]
                assert data["risk_level"] == "High"
                assert data["churn_probability"] >= 0.65
                assert data["monthly_charges"] == 96.5
                assert data["monthly_revenue_at_risk"] == round(96.5 * data["churn_probability"], 2)
                assert data["annual_revenue_at_risk"] == round(96.5 * 12 * data["churn_probability"], 2)
                assert len(data["shap_contributions"]) == 19
                assert len(data["top_positive_contributors"]) > 0
                assert "do not establish proven causal" in data["explanation_disclaimer"].lower()
                assert data["saved_action_id"] is not None

                # 7. Retention Center approval attributed to authenticated user
                action_id = data["saved_action_id"]
                decision_res = await client.patch(
                    f"/retention/actions/{action_id}/decision",
                    json={"decision": "approved", "reviewer_notes": "Approved annual rate-lock outreach."},
                    headers=priya_headers,
                )
                assert decision_res.status_code == 200
                updated = decision_res.json()["data"]
                assert updated["status"] == "approved"
                assert updated["reviewer_name"] == "Priya Nair"
                assert updated["reviewer_role"] == "Authorized Reviewer"

                # 8. Logout revokes bearer token
                logout_res = await client.post("/auth/logout", headers=priya_headers)
                assert logout_res.status_code == 200
                after_logout = await client.get("/auth/me", headers=priya_headers)
                assert after_logout.status_code == 401
    finally:
        config.DB_PATH = orig_db_path
        config.SMTP_USER = orig_smtp_user
        config.SMTP_PASSWORD = orig_smtp_pass
        config.ENV = orig_env


def test_full_api_workflow():
    with tempfile.TemporaryDirectory() as tmpdir:
        asyncio.run(_run_all_api_checks(Path(tmpdir) / "test_loyaltyiq.db"))


async def _run_registration_resilience_checks(db_file: Path) -> None:
    import sqlite3
    from concurrent.futures import ThreadPoolExecutor
    from app.database import db_session, get_connection

    orig_db_path = config.DB_PATH
    orig_smtp_user = config.SMTP_USER
    orig_smtp_pass = config.SMTP_PASSWORD
    orig_timeout = config.SMTP_TIMEOUT_SECONDS
    config.DB_PATH = db_file
    try:
        async with app.router.lifespan_context(app):
            # 1. Verify SQLite WAL mode and busy_timeout=5000
            conn = get_connection()
            try:
                journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
                busy_timeout = conn.execute("PRAGMA busy_timeout;").fetchone()[0]
                assert str(journal_mode).lower() == "wal"
                assert int(busy_timeout) == 5000
            finally:
                conn.close()

            # 2. Verify concurrent SQLite writes succeed without lock errors
            def _concurrent_write(idx: int) -> int:
                with db_session() as c:
                    c.execute(
                        "INSERT INTO revoked_tokens (jti, expires_at) VALUES (?, ?)",
                        (f"concurrent-jti-{idx}", "2099-01-01T00:00:00+00:00"),
                    )
                return idx

            with ThreadPoolExecutor(max_workers=6) as pool:
                results = list(pool.map(_concurrent_write, range(12)))
            assert len(results) == 12

            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                config.SMTP_USER = "sender@gmail.com"
                config.SMTP_PASSWORD = "app-password-demo"
                config.SMTP_TIMEOUT_SECONDS = 8

                # 3. SMTP connection timeout -> 504, user remains unverified, no OTP exposed
                with patch("app.email_service.smtplib.SMTP", side_effect=TimeoutError("timed out")) as smtp_cls:
                    timeout_res = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Retry User",
                            "email": "retry.user@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password1",
                        },
                    )
                    assert timeout_res.status_code == 504
                    assert "dev_otp_code" not in timeout_res.text
                    smtp_cls.assert_called_once_with(config.SMTP_HOST, config.SMTP_PORT, timeout=8)

                with db_session() as c:
                    row = c.execute(
                        "SELECT is_verified FROM users WHERE email = ?",
                        ("retry.user@gmail.com",),
                    ).fetchone()
                    assert row is not None
                    assert row["is_verified"] == 0

                # 3b. Multi-step SMTP workflow exceeding total time budget -> 504 before login/send
                import time as _time

                slow_smtp_instance = MagicMock()
                slow_smtp_cm = MagicMock()
                slow_smtp_cm.__enter__.return_value = slow_smtp_instance
                slow_smtp_instance.starttls.side_effect = lambda: _time.sleep(1.05)

                config.SMTP_TIMEOUT_SECONDS = 1
                with patch("app.email_service.smtplib.SMTP", return_value=slow_smtp_cm):
                    budget_res = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Retry User",
                            "email": "retry.user@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password1",
                        },
                    )
                    assert budget_res.status_code == 504
                    assert "dev_otp_code" not in budget_res.text
                    slow_smtp_instance.login.assert_not_called()
                    slow_smtp_instance.send_message.assert_not_called()
                config.SMTP_TIMEOUT_SECONDS = 8

                # 4. SMTP auth/delivery failure -> 502, user still unverified
                with patch("app.email_service.smtplib.SMTP", side_effect=OSError("Network unreachable")):
                    fail_res = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Retry User",
                            "email": "retry.user@gmail.com",
                            "password": "Password1",
                            "confirm_password": "Password1",
                        },
                    )
                    assert fail_res.status_code == 502
                    assert "dev_otp_code" not in fail_res.text

                # 5. Unverified retry succeeds once SMTP works AND DB transaction is already closed before SMTP I/O
                mock_smtp_instance = MagicMock()
                mock_smtp_cm = MagicMock()
                mock_smtp_cm.__enter__.return_value = mock_smtp_instance

                def _assert_db_unlocked_during_smtp(*args, **kwargs):
                    # Must be able to write to SQLite while SMTP is executing (proves transaction closed first)
                    with db_session() as c:
                        u = c.execute(
                            "SELECT is_verified FROM users WHERE email = ?",
                            ("retry.user@gmail.com",),
                        ).fetchone()
                        assert u is not None and u["is_verified"] == 0
                        c.execute(
                            "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)",
                            ("during-smtp-write", "2099-01-01T00:00:00+00:00"),
                        )
                    return mock_smtp_cm

                with patch("app.email_service.smtplib.SMTP", side_effect=_assert_db_unlocked_during_smtp):
                    ok_res = await client.post(
                        "/auth/register",
                        json={
                            "full_name": "Retry User",
                            "email": "retry.user@gmail.com",
                            "password": "Password2",
                            "confirm_password": "Password2",
                        },
                    )
                    assert ok_res.status_code == 201
                    ok_data = ok_res.json()["data"]
                    assert ok_data["verification_required"] is True
                    assert "dev_otp_code" not in ok_data
                    mock_smtp_instance.starttls.assert_called_once()
                    mock_smtp_instance.login.assert_called_once_with("sender@gmail.com", "app-password-demo")
                    mock_smtp_instance.send_message.assert_called_once()
    finally:
        config.DB_PATH = orig_db_path
        config.SMTP_USER = orig_smtp_user
        config.SMTP_PASSWORD = orig_smtp_pass
        config.SMTP_TIMEOUT_SECONDS = orig_timeout


def test_registration_smtp_timeout_and_sqlite_concurrency():
    with tempfile.TemporaryDirectory() as tmpdir:
        asyncio.run(_run_registration_resilience_checks(Path(tmpdir) / "test_resilience.db"))


if __name__ == "__main__":
    test_full_api_workflow()
    test_registration_smtp_timeout_and_sqlite_concurrency()
    print("ALL_API_CHECKS_PASSED")
