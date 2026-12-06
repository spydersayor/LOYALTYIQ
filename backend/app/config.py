"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

APP_NAME = "LOYALTYIQ"
APP_TAGLINE = "Predict. Explain. Retain."
APP_VERSION = "1.2.0"

ENV = os.getenv("LOYALTYIQ_ENV", "development")
DB_PATH = Path(os.getenv("LOYALTYIQ_DB_PATH", str(BASE_DIR / "data" / "loyaltyiq.db")))
if not DB_PATH.is_absolute():
    DB_PATH = BASE_DIR / DB_PATH

ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "churn_model.joblib"
PREPROCESSOR_PATH = ARTIFACTS_DIR / "preprocessor.joblib"
METRICS_PATH = ARTIFACTS_DIR / "training_metrics.json"
DATASET_PATH = ARTIFACTS_DIR / "telco_customers.csv"

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "LOYALTYIQ_CORS_ORIGINS",
        ",".join(
            [
                "https://loyaltyiq-frontend.onrender.com",
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "http://localhost:5174",
                "http://127.0.0.1:5174",
                "http://localhost:4173",
                "http://127.0.0.1:4173",
            ]
        ),
    ).split(",")
    if origin.strip()
]

AUTHORIZED_REVIEWERS = [
    r.strip()
    for r in os.getenv(
        "LOYALTYIQ_AUTHORIZED_REVIEWERS",
        "Elena Vance (Authorized Reviewer),Marcus Chen (Admin),Priya Nair (Authorized Reviewer)",
    ).split(",")
    if r.strip()
]

HIGH_RISK_THRESHOLD = float(os.getenv("LOYALTYIQ_HIGH_RISK_THRESHOLD", "0.65"))
MEDIUM_RISK_THRESHOLD = float(os.getenv("LOYALTYIQ_MEDIUM_RISK_THRESHOLD", "0.35"))

# 4-tier AI Churn Intelligence thresholds (Low < 25%, Medium 25-50%, High 50-75%, Critical >= 75%)
INTELLIGENCE_MEDIUM_THRESHOLD = float(os.getenv("LOYALTYIQ_INTELLIGENCE_MEDIUM_THRESHOLD", "0.25"))
INTELLIGENCE_HIGH_THRESHOLD = float(os.getenv("LOYALTYIQ_INTELLIGENCE_HIGH_THRESHOLD", "0.50"))
INTELLIGENCE_CRITICAL_THRESHOLD = float(os.getenv("LOYALTYIQ_INTELLIGENCE_CRITICAL_THRESHOLD", "0.75"))

# Optional Server-Side LLM Provider for AI Retention Copilot (falls back to deterministic grounded synthesis if unset)
LLM_PROVIDER = os.getenv("LOYALTYIQ_LLM_PROVIDER", "openai_compatible").strip()
LLM_API_KEY = os.getenv("LOYALTYIQ_LLM_API_KEY", "").strip()
LLM_BASE_URL = os.getenv("LOYALTYIQ_LLM_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/")
LLM_MODEL = os.getenv("LOYALTYIQ_LLM_MODEL", "gpt-4o-mini").strip()
LLM_TIMEOUT_SECONDS = max(2, int(os.getenv("LOYALTYIQ_LLM_TIMEOUT_SECONDS", "12")))

AUTH_TOKEN_TTL_HOURS = int(os.getenv("LOYALTYIQ_TOKEN_TTL_HOURS", "12"))
AUTH_REMEMBER_TTL_DAYS = int(os.getenv("LOYALTYIQ_REMEMBER_TTL_DAYS", "14"))

# Gmail / SMTP Email Verification Configuration
SMTP_HOST = os.getenv("LOYALTYIQ_SMTP_HOST", "smtp.gmail.com").strip()
SMTP_PORT = int(os.getenv("LOYALTYIQ_SMTP_PORT", "587"))
SMTP_USER = os.getenv("LOYALTYIQ_SMTP_USER", "").strip()
SMTP_PASSWORD = os.getenv("LOYALTYIQ_SMTP_PASSWORD", "").strip()
SMTP_FROM = os.getenv("LOYALTYIQ_SMTP_FROM", "").strip() or SMTP_USER
SMTP_TIMEOUT_SECONDS = max(1, int(os.getenv("LOYALTYIQ_SMTP_TIMEOUT_SECONDS", "8")))
OTP_TTL_MINUTES = int(os.getenv("LOYALTYIQ_OTP_TTL_MINUTES", "10"))
REQUIRE_LOGIN_OTP = os.getenv("LOYALTYIQ_REQUIRE_LOGIN_OTP", "true").lower() in ("1", "true", "yes")


def get_auth_secret_key() -> str:
    env_secret = os.getenv("LOYALTYIQ_SECRET_KEY", "").strip()
    if env_secret:
        return env_secret
    secret_file = BASE_DIR / "data" / ".auth_secret"
    secret_file.parent.mkdir(parents=True, exist_ok=True)
    if secret_file.exists():
        stored = secret_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_urlsafe(48)
    secret_file.write_text(generated, encoding="utf-8")
    return generated
