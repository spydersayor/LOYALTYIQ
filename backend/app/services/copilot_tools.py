"""Restricted, parameterized, strictly read-only data access tools for the AI Retention Copilot."""

from __future__ import annotations

import json
import re
from typing import Any, Optional

from app import config
from app.database import db_session
from app.services.intelligence_service import (
    classify_intelligence_risk,
    get_customer_intelligence_detail,
    get_intelligence_overview,
)

MAX_QUERY_LIMIT = 25
CUSTOMER_ID_TOKEN_RE = re.compile(r"\b(CUST-[A-Za-z0-9_-]+)\b", re.IGNORECASE)


def _clamp_limit(limit: int, default: int = 10) -> int:
    try:
        val = int(limit)
    except (TypeError, ValueError):
        val = default
    return max(1, min(val, MAX_QUERY_LIMIT))


def _safe_json(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def get_risk_distribution() -> dict[str, Any]:
    """Return 4-tier churn risk distribution, total analyzed cohort, and SHAP coverage freshness."""
    ov = get_intelligence_overview()
    return {
        "tool": "get_risk_distribution",
        "total_customers_analyzed": ov["total_customers_analyzed"],
        "average_churn_probability_pct": ov["average_churn_probability_pct"],
        "critical_risk_customers": ov["critical_risk_customers"],
        "high_risk_customers": ov["high_risk_customers"],
        "medium_risk_customers": ov["medium_risk_customers"],
        "low_risk_customers": ov["low_risk_customers"],
        "risk_distribution": ov["risk_distribution"],
        "coverage_summary": ov["coverage_summary"],
        "cohort_rule": ov["cohort_rule"],
    }


def get_top_risk_customers(
    risk_category: Optional[str] = None,
    limit: int = 10,
    high_value_only: bool = False,
) -> dict[str, Any]:
    """Return top at-risk customers using parameterized SQL and capped limits."""
    safe_limit = _clamp_limit(limit, 10)
    clauses = ["c.churn_probability IS NOT NULL", "c.last_analyzed_at IS NOT NULL"]
    params: list[Any] = []

    norm_cat = (risk_category or "").strip().lower()
    if norm_cat == "critical":
        clauses.append("c.churn_probability >= ?")
        params.append(config.INTELLIGENCE_CRITICAL_THRESHOLD)
    elif norm_cat == "high":
        clauses.append("c.churn_probability >= ? AND c.churn_probability < ?")
        params.extend([config.INTELLIGENCE_HIGH_THRESHOLD, config.INTELLIGENCE_CRITICAL_THRESHOLD])
    elif norm_cat == "elevated":
        clauses.append("c.churn_probability >= ?")
        params.append(config.INTELLIGENCE_HIGH_THRESHOLD)
    elif norm_cat == "medium":
        clauses.append("c.churn_probability >= ? AND c.churn_probability < ?")
        params.extend([config.INTELLIGENCE_MEDIUM_THRESHOLD, config.INTELLIGENCE_HIGH_THRESHOLD])
    elif norm_cat == "low":
        clauses.append("c.churn_probability < ?")
        params.append(config.INTELLIGENCE_MEDIUM_THRESHOLD)

    if high_value_only:
        clauses.append("c.monthly_charges >= ?")
        params.append(80.0)

    where_sql = " AND ".join(clauses)
    order_sql = "c.monthly_charges DESC, c.churn_probability DESC" if high_value_only else "c.churn_probability DESC, c.monthly_charges DESC"

    with db_session() as conn:
        total_matching = conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE {where_sql}",
            params,
        ).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT c.customer_id, c.customer_name, c.contract, c.tenure, c.internet_service,
                   c.payment_method, c.monthly_charges, c.churn_probability, c.prediction_label,
                   c.last_analyzed_at,
                   lp.created_at AS latest_pred_at,
                   lp.top_drivers_json
            FROM customers c
            LEFT JOIN (
                SELECT p1.customer_id, p1.created_at, p1.top_drivers_json
                FROM predictions p1
                INNER JOIN (
                    SELECT customer_id, MAX(id) AS max_id
                    FROM predictions
                    WHERE customer_id IS NOT NULL
                    GROUP BY customer_id
                ) mp ON p1.id = mp.max_id
            ) lp ON lp.customer_id = c.customer_id
            WHERE {where_sql}
            ORDER BY {order_sql}
            LIMIT ?
            """,
            [*params, safe_limit],
        ).fetchall()

    customers = []
    for r in rows:
        prob = float(r["churn_probability"])
        freshness = (
            "fresh"
            if r["latest_pred_at"] and r["latest_pred_at"] >= r["last_analyzed_at"]
            else ("stale" if r["latest_pred_at"] else "missing")
        )
        drivers = _safe_json(r["top_drivers_json"], []) if freshness == "fresh" else []
        customers.append(
            {
                "customer_id": r["customer_id"],
                "customer_name": r["customer_name"],
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": classify_intelligence_risk(prob),
                "monthly_charges": round(float(r["monthly_charges"]), 2) if r["monthly_charges"] is not None else None,
                "contract": r["contract"],
                "tenure": r["tenure"],
                "internet_service": r["internet_service"],
                "prediction_freshness": freshness,
                "top_driver": drivers[0] if drivers else None,
                "last_analyzed_at": r["last_analyzed_at"],
            }
        )

    return {
        "tool": "get_top_risk_customers",
        "filter_risk_category": risk_category or "all",
        "high_value_only": high_value_only,
        "total_matching": total_matching,
        "returned_count": len(customers),
        "limit": safe_limit,
        "customers": customers,
    }


def resolve_customer_by_query(query_text: str) -> Optional[dict[str, str]]:
    """Find a matching customer_id and customer_name from natural text using parameterized SQL."""
    text = (query_text or "").strip()
    if not text:
        return None

    id_match = CUSTOMER_ID_TOKEN_RE.search(text)
    with db_session() as conn:
        if id_match:
            cid = id_match.group(1).upper()
            row = conn.execute(
                "SELECT customer_id, customer_name FROM customers WHERE UPPER(customer_id) = ?",
                (cid,),
            ).fetchone()
            if row:
                return {"customer_id": row["customer_id"], "customer_name": row["customer_name"]}

        # Match any full customer_name mentioned in the question
        all_names = conn.execute("SELECT customer_id, customer_name FROM customers").fetchall()
        lowered = text.lower()
        for row in all_names:
            name = (row["customer_name"] or "").strip()
            if name and name.lower() in lowered:
                return {"customer_id": row["customer_id"], "customer_name": name}
    return None


def get_customer_profile(customer_id: str) -> dict[str, Any]:
    """Return grounded customer profile, prediction freshness, and retention history."""
    detail = get_customer_intelligence_detail(customer_id)
    with db_session() as conn:
        pred_row = conn.execute(
            "SELECT created_at, shap_contributions_json FROM predictions WHERE customer_id = ? ORDER BY id DESC LIMIT 1",
            (detail["customer"]["customer_id"],),
        ).fetchone()
    if not pred_row:
        pred_freshness = "missing"
    elif detail["prediction_timestamp"] and pred_row["created_at"] >= detail["prediction_timestamp"]:
        pred_freshness = "fresh"
    else:
        pred_freshness = "stale"
    return {
        "tool": "get_customer_profile",
        "customer": detail["customer"],
        "churn_probability_pct": detail["churn_probability_pct"],
        "risk_category": detail["risk_category"],
        "prediction_label": detail["prediction_label"],
        "prediction_timestamp": detail["prediction_timestamp"],
        "prediction_freshness": pred_freshness,
        "shap_available": detail["shap_available"],
        "shap_unavailable_reason": detail["shap_unavailable_reason"],
        "prediction_history_count": len(detail["prediction_history"]),
        "retention_history": detail["retention_history"],
    }


def get_customer_shap_explanations(customer_id: str) -> dict[str, Any]:
    """Return customer SHAP positive/negative contributors and summary."""
    detail = get_customer_intelligence_detail(customer_id)
    return {
        "tool": "get_customer_shap_explanations",
        "customer_id": detail["customer"]["customer_id"],
        "customer_name": detail["customer"]["customer_name"],
        "churn_probability_pct": detail["churn_probability_pct"],
        "risk_category": detail["risk_category"],
        "shap_available": detail["shap_available"],
        "shap_unavailable_reason": detail["shap_unavailable_reason"],
        "top_positive_contributors": detail["top_positive_contributors"][:5],
        "top_negative_contributors": detail["top_negative_contributors"][:5],
        "explanation_summary": detail["explanation_summary"],
        "explanation_disclaimer": detail["explanation_disclaimer"],
    }


def get_customer_retention_recommendations(customer_id: str) -> dict[str, Any]:
    """Return deterministic retention recommendations and existing review status for a customer."""
    detail = get_customer_intelligence_detail(customer_id)
    return {
        "tool": "get_customer_retention_recommendations",
        "customer_id": detail["customer"]["customer_id"],
        "customer_name": detail["customer"]["customer_name"],
        "churn_probability_pct": detail["churn_probability_pct"],
        "risk_category": detail["risk_category"],
        "recommendations": detail["recommendations"],
        "retention_history": detail["retention_history"],
    }


def get_revenue_at_risk(risk_category: Optional[str] = None) -> dict[str, Any]:
    """Aggregate monthly MRR and annualized ARR at risk across risk tiers from SQLite."""
    crit_t = config.INTELLIGENCE_CRITICAL_THRESHOLD
    high_t = config.INTELLIGENCE_HIGH_THRESHOLD
    med_t = config.INTELLIGENCE_MEDIUM_THRESHOLD

    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT
                CASE
                    WHEN churn_probability >= ? THEN 'Critical'
                    WHEN churn_probability >= ? THEN 'High'
                    WHEN churn_probability >= ? THEN 'Medium'
                    ELSE 'Low'
                END AS tier,
                COUNT(*) AS customer_count,
                COALESCE(SUM(monthly_charges), 0) AS total_mrr,
                COALESCE(SUM(monthly_charges * churn_probability), 0) AS expected_mrr_at_risk
            FROM customers
            WHERE churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL
            GROUP BY tier
            """,
            (crit_t, high_t, med_t),
        ).fetchall()

    by_tier = {
        r["tier"]: {
            "customer_count": r["customer_count"],
            "total_mrr": round(float(r["total_mrr"]), 2),
            "expected_mrr_at_risk": round(float(r["expected_mrr_at_risk"]), 2),
            "expected_arr_at_risk": round(float(r["expected_mrr_at_risk"]) * 12.0, 2),
        }
        for r in rows
    }

    norm = (risk_category or "").strip().capitalize()
    focus = by_tier.get(norm) if norm in ("Critical", "High", "Medium", "Low") else None
    return {
        "tool": "get_revenue_at_risk",
        "focus_category": norm if focus else "All",
        "focus_metrics": focus,
        "by_tier": by_tier,
    }


def get_retention_status_summary(unreviewed_only: bool = False, limit: int = 10) -> dict[str, Any]:
    """Return retention review counts and customers without retention review."""
    safe_limit = _clamp_limit(limit, 10)
    with db_session() as conn:
        status_rows = conn.execute(
            "SELECT status, COUNT(*) AS cnt FROM retention_actions GROUP BY status"
        ).fetchall()
        status_counts = {r["status"]: r["cnt"] for r in status_rows}

        unreviewed_total = conn.execute(
            """
            SELECT COUNT(*)
            FROM customers c
            LEFT JOIN retention_actions ra ON ra.customer_id = c.customer_id
            WHERE c.churn_probability IS NOT NULL
              AND c.last_analyzed_at IS NOT NULL
              AND ra.id IS NULL
              AND c.churn_probability >= ?
            """,
            (config.INTELLIGENCE_HIGH_THRESHOLD,),
        ).fetchone()[0]

        unreviewed_rows = conn.execute(
            """
            SELECT c.customer_id, c.customer_name, c.churn_probability, c.monthly_charges, c.contract
            FROM customers c
            LEFT JOIN retention_actions ra ON ra.customer_id = c.customer_id
            WHERE c.churn_probability IS NOT NULL
              AND c.last_analyzed_at IS NOT NULL
              AND ra.id IS NULL
              AND c.churn_probability >= ?
            ORDER BY c.churn_probability DESC
            LIMIT ?
            """,
            (config.INTELLIGENCE_HIGH_THRESHOLD, safe_limit),
        ).fetchall()

    unreviewed_customers = [
        {
            "customer_id": r["customer_id"],
            "customer_name": r["customer_name"],
            "churn_probability_pct": round(float(r["churn_probability"]) * 100.0, 2),
            "risk_category": classify_intelligence_risk(float(r["churn_probability"])),
            "monthly_charges": round(float(r["monthly_charges"]), 2) if r["monthly_charges"] is not None else None,
            "contract": r["contract"],
        }
        for r in unreviewed_rows
    ]

    return {
        "tool": "get_retention_status_summary",
        "unreviewed_only": unreviewed_only,
        "status_counts": {
            "pending": status_counts.get("pending", 0),
            "approved": status_counts.get("approved", 0),
            "rejected": status_counts.get("rejected", 0),
        },
        "high_or_critical_without_review_count": unreviewed_total,
        "unreviewed_customers": unreviewed_customers,
    }


def get_segment_comparison(dimension: str = "risk") -> dict[str, Any]:
    """Compare High/Critical vs Low risk cohorts or contract/internet/payment segments."""
    crit_t = config.INTELLIGENCE_CRITICAL_THRESHOLD
    high_t = config.INTELLIGENCE_HIGH_THRESHOLD
    med_t = config.INTELLIGENCE_MEDIUM_THRESHOLD

    with db_session() as conn:
        if dimension == "contract":
            rows = conn.execute(
                """
                SELECT contract AS segment,
                       COUNT(*) AS customers,
                       ROUND(AVG(churn_probability) * 100, 2) AS avg_prob_pct,
                       ROUND(AVG(monthly_charges), 2) AS avg_mrr,
                       ROUND(AVG(tenure), 1) AS avg_tenure
                FROM customers
                WHERE churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL
                GROUP BY contract
                ORDER BY avg_prob_pct DESC
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT
                    CASE
                        WHEN churn_probability >= ? THEN 'Critical'
                        WHEN churn_probability >= ? THEN 'High'
                        WHEN churn_probability >= ? THEN 'Medium'
                        ELSE 'Low'
                    END AS segment,
                    COUNT(*) AS customers,
                    ROUND(AVG(churn_probability) * 100, 2) AS avg_prob_pct,
                    ROUND(AVG(monthly_charges), 2) AS avg_mrr,
                    ROUND(AVG(tenure), 1) AS avg_tenure
                FROM customers
                WHERE churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL
                GROUP BY segment
                ORDER BY avg_prob_pct DESC
                """,
                (crit_t, high_t, med_t),
            ).fetchall()

    return {
        "tool": "get_segment_comparison",
        "dimension": dimension,
        "segments": [dict(r) for r in rows],
    }


def get_common_churn_drivers() -> dict[str, Any]:
    """Return top common SHAP churn drivers from fresh predictions."""
    ov = get_intelligence_overview()
    return {
        "tool": "get_common_churn_drivers",
        "shap_explained_customers": ov["shap_explained_customers"],
        "total_customers_analyzed": ov["total_customers_analyzed"],
        "top_common_churn_contributors": ov["top_common_churn_contributors"],
        "cohort_rule": ov["cohort_rule"],
    }


def get_prediction_trends() -> dict[str, Any]:
    """Return stored monthly trend snapshots with explicit sample-baseline disclosure."""
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT month_label, churn_rate_pct, high_risk_count, retained_count,
                   retention_success_pct, is_sample_baseline
            FROM monthly_trend_snapshots
            ORDER BY month_order ASC
            """
        ).fetchall()
    return {
        "tool": "get_prediction_trends",
        "available": len(rows) > 0,
        "is_sample_baseline": all(bool(r["is_sample_baseline"]) for r in rows) if rows else False,
        "snapshots": [dict(r) for r in rows],
    }


def get_campaign_intelligence_summary() -> dict[str, Any]:
    """Read-only summary of retention campaigns, performance comparison, ROI, and pending outcomes."""
    from app.services.campaign_service import get_campaigns_comparison, get_campaigns_overview

    overview = get_campaigns_overview()
    comparison = get_campaigns_comparison()
    incomplete = [
        c
        for c in comparison
        if c["status"] in ("Active", "Paused", "Completed") and c["observed_retention_rate_pct"] is None
    ]
    return {
        "tool": "get_campaign_intelligence_summary",
        "kpis": overview["kpis"],
        "campaigns": comparison[:10],
        "incomplete_outcome_campaigns": incomplete[:10],
    }
