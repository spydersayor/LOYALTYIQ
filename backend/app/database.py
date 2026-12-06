"""SQLite database initialization and connection helpers for LOYALTYIQ."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from typing import Iterator

from app import config


def get_connection() -> sqlite3.Connection:
    db_path = config.DB_PATH
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create persistent tables if they do not already exist."""
    with db_session() as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS customers (
                customer_id TEXT PRIMARY KEY,
                customer_name TEXT NOT NULL,
                gender TEXT NOT NULL,
                senior_citizen INTEGER NOT NULL,
                partner TEXT NOT NULL,
                dependents TEXT NOT NULL,
                tenure INTEGER NOT NULL,
                phone_service TEXT NOT NULL,
                multiple_lines TEXT NOT NULL,
                internet_service TEXT NOT NULL,
                online_security TEXT NOT NULL,
                online_backup TEXT NOT NULL,
                device_protection TEXT NOT NULL,
                tech_support TEXT NOT NULL,
                streaming_tv TEXT NOT NULL,
                streaming_movies TEXT NOT NULL,
                contract TEXT NOT NULL,
                paperless_billing TEXT NOT NULL,
                payment_method TEXT NOT NULL,
                monthly_charges REAL NOT NULL,
                total_charges REAL NOT NULL,
                churn_probability REAL NOT NULL,
                risk_level TEXT NOT NULL,
                prediction_label TEXT NOT NULL,
                last_analyzed_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS predictions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_id TEXT,
                customer_name TEXT,
                churn_probability REAL NOT NULL,
                risk_level TEXT NOT NULL,
                prediction_label TEXT NOT NULL,
                top_drivers_json TEXT NOT NULL,
                shap_contributions_json TEXT NOT NULL,
                explanation_summary TEXT NOT NULL,
                recommendations_json TEXT NOT NULL,
                features_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS retention_actions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                prediction_id INTEGER,
                churn_probability REAL NOT NULL,
                risk_level TEXT NOT NULL,
                prediction_drivers_json TEXT NOT NULL,
                recommended_action TEXT NOT NULL,
                strategy_code TEXT NOT NULL,
                rationale TEXT,
                estimated_monthly_revenue REAL DEFAULT 0.0,
                status TEXT NOT NULL DEFAULT 'pending',
                reviewer_name TEXT,
                reviewer_role TEXT,
                reviewer_notes TEXT,
                reviewed_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS retention_audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action_id INTEGER NOT NULL,
                customer_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                event_type TEXT NOT NULL,
                previous_status TEXT,
                new_status TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                notes TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (action_id) REFERENCES retention_actions(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS monthly_trend_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                month_label TEXT NOT NULL,
                month_order INTEGER NOT NULL,
                churn_rate_pct REAL NOT NULL,
                high_risk_count INTEGER NOT NULL,
                retained_count INTEGER NOT NULL,
                retention_success_pct REAL NOT NULL,
                is_sample_baseline INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'Authorized Reviewer',
                is_active INTEGER NOT NULL DEFAULT 1,
                is_verified INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                last_login_at TEXT
            );

            CREATE TABLE IF NOT EXISTS email_otp_tokens (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                purpose TEXT NOT NULL,
                otp_hash TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                expires_at TEXT NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                token_hash TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS revoked_tokens (
                jti TEXT PRIMARY KEY,
                expires_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS retention_campaigns (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                campaign_name TEXT NOT NULL,
                description TEXT,
                objective TEXT,
                target_risk_categories_json TEXT NOT NULL,
                target_segment TEXT,
                target_customer_count INTEGER NOT NULL DEFAULT 0,
                strategy_code TEXT NOT NULL,
                planned_budget REAL,
                actual_cost REAL,
                status TEXT NOT NULL DEFAULT 'Draft',
                audience_filters_json TEXT NOT NULL DEFAULT '{}',
                start_date TEXT,
                end_date TEXT,
                created_by_id INTEGER,
                created_by_name TEXT NOT NULL,
                activated_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS campaign_members (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                campaign_id INTEGER NOT NULL,
                customer_id TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                snapshot_churn_probability REAL NOT NULL,
                snapshot_risk_category TEXT NOT NULL,
                snapshot_monthly_charges REAL,
                snapshot_contract TEXT,
                snapshot_tenure INTEGER,
                membership_status TEXT NOT NULL DEFAULT 'Targeted',
                contacted_at TEXT,
                outcome_at TEXT,
                intervention_cost REAL,
                operator_name TEXT,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(campaign_id, customer_id),
                FOREIGN KEY (campaign_id) REFERENCES retention_campaigns(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS campaign_audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                campaign_id INTEGER NOT NULL,
                customer_id TEXT,
                event_type TEXT NOT NULL,
                previous_value TEXT,
                new_value TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                notes TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (campaign_id) REFERENCES retention_campaigns(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_customers_risk ON customers(risk_level);
            CREATE INDEX IF NOT EXISTS idx_predictions_customer ON predictions(customer_id);
            CREATE INDEX IF NOT EXISTS idx_retention_status ON retention_actions(status);
            CREATE INDEX IF NOT EXISTS idx_audit_action ON retention_audit_log(action_id);
            CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
            CREATE INDEX IF NOT EXISTS idx_otp_user_purpose ON email_otp_tokens(user_id, purpose);
            CREATE INDEX IF NOT EXISTS idx_campaigns_status ON retention_campaigns(status);
            CREATE INDEX IF NOT EXISTS idx_campaign_members_cid ON campaign_members(campaign_id, customer_id);
            CREATE INDEX IF NOT EXISTS idx_campaign_audit_cid ON campaign_audit_log(campaign_id);
            """
        )

        # Safe migration for pre-existing users table without is_verified column
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "is_verified" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN is_verified INTEGER NOT NULL DEFAULT 1")

        # Safe additive migrations for retention_actions command center columns
        ret_cols = {row["name"] for row in conn.execute("PRAGMA table_info(retention_actions)").fetchall()}
        for col_name, col_def in (
            ("supporting_signal", "TEXT"),
            ("recommendation_reason", "TEXT"),
            ("assigned_reviewer_id", "INTEGER"),
            ("assigned_reviewer_name", "TEXT"),
            ("updated_at", "TEXT"),
            ("completed_at", "TEXT"),
        ):
            if col_name not in ret_cols:
                conn.execute(f"ALTER TABLE retention_actions ADD COLUMN {col_name} {col_def}")
