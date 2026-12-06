"""AI Churn Intelligence business logic: risk classification, SHAP explanations, and recommendations."""

from __future__ import annotations

import json
import logging
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException, status

from app import config
from app.database import db_session
from app.ml.predictor import EXPLANATION_DISCLAIMER, predictor_service
from app.ml.recommendations import generate_recommendations
from app.ml.train import ALL_FEATURES, FEATURE_DISPLAY_NAMES
from app.schemas import SIMULATABLE_FEATURE_TYPES, CustomerFeatures

logger = logging.getLogger("loyaltyiq.intelligence")

LABEL_TO_FEATURE = {label: feat for feat, label in FEATURE_DISPLAY_NAMES.items()}

COHORT_SELECTION_RULE = (
    "Eligible cohort includes all customers with non-null churn_probability and last_analyzed_at; "
    "SHAP prediction joins include only the latest prediction per customer where predictions.created_at >= customers.last_analyzed_at."
)

CUSTOMER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$")

ALLOWED_SORT_FIELDS = {
    "customer_id",
    "customer_name",
    "tenure",
    "monthly_charges",
    "churn_probability",
    "contract",
    "last_analyzed_at",
}

RISK_CATEGORY_COLORS = {
    "Critical": "#f43f5e",
    "High": "#ef4444",
    "Medium": "#f59e0b",
    "Low": "#10b981",
}


def validate_customer_id(customer_id: str) -> str:
    cleaned = (customer_id or "").strip()
    if not CUSTOMER_ID_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid customer ID format. Expected 2-64 alphanumeric, hyphen, or underscore characters.",
        )
    return cleaned


def classify_intelligence_risk(probability: float) -> str:
    """Classify predicted churn probability into Low / Medium / High / Critical."""
    if probability >= config.INTELLIGENCE_CRITICAL_THRESHOLD:
        return "Critical"
    if probability >= config.INTELLIGENCE_HIGH_THRESHOLD:
        return "High"
    if probability >= config.INTELLIGENCE_MEDIUM_THRESHOLD:
        return "Medium"
    return "Low"


def _risk_sql_case(col: str = "churn_probability") -> str:
    return (
        f"CASE "
        f"WHEN {col} >= ? THEN 'Critical' "
        f"WHEN {col} >= ? THEN 'High' "
        f"WHEN {col} >= ? THEN 'Medium' "
        f"ELSE 'Low' END"
    )


def _threshold_params() -> list[float]:
    return [
        config.INTELLIGENCE_CRITICAL_THRESHOLD,
        config.INTELLIGENCE_HIGH_THRESHOLD,
        config.INTELLIGENCE_MEDIUM_THRESHOLD,
    ]


def _extract_customer_features(row: Any) -> dict[str, Any]:
    missing = [f for f in ALL_FEATURES if row[f] is None or str(row[f]).strip() == ""]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Customer record is missing required model features: {', '.join(missing)}.",
        )
    return {f: row[f] for f in ALL_FEATURES}


def _safe_json_loads(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _build_unavailable_shap(prob: float, risk_category: str, reason: str) -> dict[str, Any]:
    prob_pct = round(prob * 100.0, 2)
    return {
        "shap_available": False,
        "shap_unavailable_reason": reason,
        "base_value": None,
        "shap_contributions": [],
        "top_positive_contributors": [],
        "top_negative_contributors": [],
        "explanation_summary": (
            f"Predicted churn probability is {prob_pct}% ({risk_category} Risk). "
            f"SHAP explanation is currently unavailable: {reason}"
        ),
        "explanation_disclaimer": EXPLANATION_DISCLAIMER,
    }


def _run_or_load_customer_analysis(
    conn,
    row: Any,
) -> dict[str, Any]:
    """Reuse latest stored prediction/SHAP breakdown when fresh, otherwise run predictor_service."""
    customer_id = row["customer_id"]
    last_analyzed_at = row["last_analyzed_at"]

    latest_pred = conn.execute(
        """
        SELECT id, churn_probability, risk_level, prediction_label,
               shap_contributions_json, explanation_summary, recommendations_json, created_at
        FROM predictions
        WHERE customer_id = ?
        ORDER BY id DESC
        LIMIT 1
        """,
        (customer_id,),
    ).fetchone()

    if latest_pred and latest_pred["created_at"] >= last_analyzed_at:
        contributions = _safe_json_loads(latest_pred["shap_contributions_json"], [])
        recs = _safe_json_loads(latest_pred["recommendations_json"], [])
        if contributions:
            prob = float(latest_pred["churn_probability"])
            risk_cat = classify_intelligence_risk(prob)
            top_pos = [c for c in contributions if c.get("shap_value", 0) > 0.005][:5]
            top_neg = [c for c in contributions if c.get("shap_value", 0) < -0.005][:5]
            if not recs:
                features = _extract_customer_features(row)
                recs = generate_recommendations(features, prob, "High" if risk_cat in ("Critical", "High") else risk_cat, top_pos)
            return {
                "churn_probability": round(prob, 4),
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": risk_cat,
                "prediction_label": latest_pred["prediction_label"],
                "prediction_timestamp": latest_pred["created_at"],
                "shap_available": True,
                "shap_unavailable_reason": None,
                "base_value": None,
                "shap_contributions": contributions,
                "top_positive_contributors": top_pos,
                "top_negative_contributors": top_neg,
                "explanation_summary": latest_pred["explanation_summary"],
                "explanation_disclaimer": EXPLANATION_DISCLAIMER,
                "recommendations": recs,
                "source": "cached_prediction",
            }

    features = _extract_customer_features(row)
    try:
        predictor_service.ensure_loaded()
    except Exception as exc:
        logger.error("ML model unavailable during intelligence analysis: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Churn prediction model is currently unavailable.",
        ) from exc

    try:
        analysis = predictor_service.analyze_customer(features)
        prob = float(analysis["churn_probability"])
        risk_cat = classify_intelligence_risk(prob)
        recs = generate_recommendations(
            features,
            prob,
            "High" if risk_cat in ("Critical", "High") else risk_cat,
            analysis["top_positive_contributors"],
        )
        return {
            "churn_probability": round(prob, 4),
            "churn_probability_pct": round(prob * 100.0, 2),
            "risk_category": risk_cat,
            "prediction_label": analysis["prediction_label"],
            "prediction_timestamp": row["last_analyzed_at"] or datetime.now(timezone.utc).isoformat(),
            "shap_available": True,
            "shap_unavailable_reason": None,
            "base_value": analysis["base_value"],
            "shap_contributions": analysis["shap_contributions"],
            "top_positive_contributors": analysis["top_positive_contributors"],
            "top_negative_contributors": analysis["top_negative_contributors"],
            "explanation_summary": analysis["explanation_summary"],
            "explanation_disclaimer": analysis["explanation_disclaimer"],
            "recommendations": recs,
            "source": "live_inference",
        }
    except Exception as exc:
        logger.warning(
            "SHAP/analysis fallback triggered for customer %s: %s",
            customer_id,
            type(exc).__name__,
        )
        try:
            batch_pred = predictor_service.predict_batch([features])[0]
            prob = float(batch_pred["churn_probability"])
            risk_cat = classify_intelligence_risk(prob)
            shap_fallback = _build_unavailable_shap(
                prob,
                risk_cat,
                "SHAP explainer could not compute feature attributions for this record.",
            )
            recs = generate_recommendations(
                features,
                prob,
                "High" if risk_cat in ("Critical", "High") else risk_cat,
                [],
            )
            return {
                "churn_probability": round(prob, 4),
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": risk_cat,
                "prediction_label": batch_pred["prediction_label"],
                "prediction_timestamp": row["last_analyzed_at"] or datetime.now(timezone.utc).isoformat(),
                **shap_fallback,
                "recommendations": recs,
                "source": "prediction_without_shap",
            }
        except Exception as inner_exc:
            logger.error("Churn prediction failed for customer %s: %s", customer_id, type(inner_exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unable to compute churn intelligence for this customer.",
            ) from inner_exc


def get_intelligence_overview() -> dict[str, Any]:
    """Compute business-level churn intelligence KPIs, 4-tier distribution, and top contributors.

    Cohort selection rule:
    - Customer metrics include only rows in `customers` with non-null `churn_probability` and `last_analyzed_at`.
    - Stored SHAP driver aggregations include only the latest prediction per customer where
      `predictions.created_at >= customers.last_analyzed_at` (excluding stale predictions).
    """
    crit_t, high_t, med_t = _threshold_params()
    with db_session() as conn:
        stats = conn.execute(
            """
            SELECT
                COUNT(*) AS total_customers,
                SUM(CASE WHEN churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS eligible_customers,
                SUM(CASE WHEN churn_probability >= ? AND churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS critical_count,
                SUM(CASE WHEN churn_probability >= ? AND churn_probability < ? AND churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS high_count,
                SUM(CASE WHEN churn_probability >= ? AND churn_probability < ? AND churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS medium_count,
                SUM(CASE WHEN churn_probability < ? AND churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN 1 ELSE 0 END) AS low_count,
                COALESCE(AVG(CASE WHEN churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN churn_probability END), 0) AS avg_churn_probability,
                COALESCE(SUM(CASE WHEN churn_probability >= ? AND churn_probability IS NOT NULL AND last_analyzed_at IS NOT NULL THEN monthly_charges ELSE 0 END), 0) AS elevated_mrr
            FROM customers
            """,
            (crit_t, high_t, crit_t, med_t, high_t, med_t, high_t),
        ).fetchone()

        pred_rows = conn.execute(
            """
            SELECT p.customer_id, p.top_drivers_json, p.shap_contributions_json,
                   p.created_at, c.last_analyzed_at
            FROM predictions p
            INNER JOIN (
                SELECT p2.customer_id, MAX(p2.id) AS max_id
                FROM predictions p2
                INNER JOIN customers c2 ON c2.customer_id = p2.customer_id
                WHERE c2.churn_probability IS NOT NULL
                  AND c2.last_analyzed_at IS NOT NULL
                GROUP BY p2.customer_id
            ) latest ON p.id = latest.max_id
            INNER JOIN customers c ON c.customer_id = p.customer_id
            """
        ).fetchall()

    fresh_pred_count = 0
    fresh_shap_count = 0
    stale_pred_count = 0
    driver_counter: Counter[str] = Counter()
    driver_shap_sums: dict[str, float] = {}
    for pr in pred_rows:
        is_fresh = pr["created_at"] >= pr["last_analyzed_at"]
        if not is_fresh:
            stale_pred_count += 1
            continue
        fresh_pred_count += 1
        contribs = _safe_json_loads(pr["shap_contributions_json"], [])
        if contribs:
            fresh_shap_count += 1
        drivers = _safe_json_loads(pr["top_drivers_json"], [])
        contrib_map = {
            f"{c.get('label', '')}: {c.get('customer_value', '')}": float(c.get("shap_value", 0.0))
            for c in contribs
            if isinstance(c, dict)
        }
        for d in drivers:
            if isinstance(d, str) and d.strip():
                key = d.strip()
                driver_counter[key] += 1
                if key in contrib_map:
                    driver_shap_sums[key] = driver_shap_sums.get(key, 0.0) + contrib_map[key]

    top_common_contributors = []
    for name, count in driver_counter.most_common(6):
        mean_shap = round(driver_shap_sums.get(name, 0.0) / count, 4) if count else 0.0
        top_common_contributors.append(
            {
                "contributor": name,
                "customer_count": count,
                "mean_shap_value": mean_shap,
            }
        )

    critical_count = stats["critical_count"] or 0
    high_count = stats["high_count"] or 0
    medium_count = stats["medium_count"] or 0
    low_count = stats["low_count"] or 0
    total_in_db = stats["total_customers"] or 0
    total_customers = stats["eligible_customers"] or 0
    avg_prob = float(stats["avg_churn_probability"] or 0.0)
    missing_pred_count = max(0, total_customers - fresh_pred_count - stale_pred_count)
    shap_unavailable_count = max(0, total_customers - fresh_shap_count)
    prediction_coverage_pct = round((total_customers / total_in_db) * 100.0, 1) if total_in_db > 0 else 0.0
    explanation_coverage_pct = round((fresh_shap_count / total_customers) * 100.0, 1) if total_customers > 0 else 0.0

    risk_distribution = [
        {"name": "Critical", "value": critical_count, "color": RISK_CATEGORY_COLORS["Critical"]},
        {"name": "High", "value": high_count, "color": RISK_CATEGORY_COLORS["High"]},
        {"name": "Medium", "value": medium_count, "color": RISK_CATEGORY_COLORS["Medium"]},
        {"name": "Low", "value": low_count, "color": RISK_CATEGORY_COLORS["Low"]},
    ]

    return {
        "total_customers_analyzed": total_customers,
        "shap_explained_customers": fresh_shap_count,
        "critical_risk_customers": critical_count,
        "high_risk_customers": high_count,
        "medium_risk_customers": medium_count,
        "low_risk_customers": low_count,
        "average_churn_probability": round(avg_prob, 4),
        "average_churn_probability_pct": round(avg_prob * 100.0, 2),
        "elevated_risk_mrr": round(float(stats["elevated_mrr"] or 0.0), 2),
        "risk_distribution": risk_distribution,
        "top_common_churn_contributors": top_common_contributors,
        "coverage_summary": {
            "total_eligible_customers": total_customers,
            "fresh_predictions": fresh_pred_count,
            "fresh_shap_explanations": fresh_shap_count,
            "shap_unavailable_count": shap_unavailable_count,
            "stale_prediction_count": stale_pred_count,
            "missing_prediction_count": missing_pred_count,
            "missing_or_stale_count": stale_pred_count + missing_pred_count,
            "prediction_coverage_pct": prediction_coverage_pct,
            "explanation_coverage_pct": explanation_coverage_pct,
        },
        "cohort_rule": COHORT_SELECTION_RULE,
        "thresholds": {
            "low_below_pct": round(med_t * 100, 1),
            "medium_from_pct": round(med_t * 100, 1),
            "high_from_pct": round(high_t * 100, 1),
            "critical_from_pct": round(crit_t * 100, 1),
        },
    }


def _compute_priority_score(
    prob: float,
    risk_category: str,
    monthly_charges: Optional[float],
    retention_status: str,
    has_shap_driver: bool,
) -> float:
    tier_weight = {"Critical": 400.0, "High": 300.0, "Medium": 150.0, "Low": 0.0}.get(risk_category, 0.0)
    prob_weight = prob * 100.0
    mrr_weight = min(max(float(monthly_charges), 0.0), 250.0) * 0.25 if monthly_charges is not None else 0.0
    retention_adj = {"approved": -80.0, "pending": -20.0}.get(retention_status, 25.0)
    shap_adj = 10.0 if has_shap_driver else 0.0
    return round(tier_weight + prob_weight + mrr_weight + retention_adj + shap_adj, 2)


def get_priority_queue(limit: int = 10, offset: int = 0) -> dict[str, Any]:
    """Return paginated priority queue ranked by risk tier, probability, MRR, retention status, and SHAP drivers."""
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT
                c.customer_id, c.customer_name, c.contract, c.tenure, c.internet_service,
                c.online_security, c.tech_support, c.payment_method, c.monthly_charges,
                c.churn_probability, c.last_analyzed_at,
                p.top_drivers_json, p.recommendations_json,
                ra.status AS latest_retention_status,
                ra.recommended_action AS latest_retention_action,
                COALESCE(ra_cnt.action_count, 0) AS retention_action_count
            FROM customers c
            LEFT JOIN (
                SELECT p1.customer_id, p1.top_drivers_json, p1.recommendations_json
                FROM predictions p1
                INNER JOIN (
                    SELECT p2.customer_id, MAX(p2.id) AS max_id
                    FROM predictions p2
                    INNER JOIN customers c2 ON c2.customer_id = p2.customer_id
                    WHERE c2.last_analyzed_at IS NOT NULL
                      AND p2.created_at >= c2.last_analyzed_at
                    GROUP BY p2.customer_id
                ) latest_p ON p1.id = latest_p.max_id
            ) p ON p.customer_id = c.customer_id
            LEFT JOIN (
                SELECT r1.customer_id, r1.status, r1.recommended_action
                FROM retention_actions r1
                INNER JOIN (
                    SELECT customer_id, MAX(id) AS max_id
                    FROM retention_actions
                    GROUP BY customer_id
                ) latest_r ON r1.id = latest_r.max_id
            ) ra ON ra.customer_id = c.customer_id
            LEFT JOIN (
                SELECT customer_id, COUNT(*) AS action_count
                FROM retention_actions
                GROUP BY customer_id
            ) ra_cnt ON ra_cnt.customer_id = c.customer_id
            WHERE c.churn_probability IS NOT NULL AND c.last_analyzed_at IS NOT NULL
            """
        ).fetchall()

    ranked: list[dict[str, Any]] = []
    for row in rows:
        prob = float(row["churn_probability"])
        risk_cat = classify_intelligence_risk(prob)
        mrr_raw = row["monthly_charges"]
        monthly_charges = round(float(mrr_raw), 2) if mrr_raw is not None else None
        retention_status = (row["latest_retention_status"] or "none").lower()

        top_drivers = _safe_json_loads(row["top_drivers_json"], [])
        top_risk_driver = top_drivers[0] if top_drivers else None

        recs = _safe_json_loads(row["recommendations_json"], [])
        if recs and isinstance(recs[0], dict):
            next_action = recs[0].get("title")
            rec_signal = recs[0].get("supporting_signal")
        else:
            features = {
                "contract": row["contract"] or "",
                "payment_method": row["payment_method"] or "",
                "internet_service": row["internet_service"] or "",
                "online_security": row["online_security"] or "",
                "tech_support": row["tech_support"] or "",
                "tenure": int(row["tenure"]) if row["tenure"] is not None else None,
                "monthly_charges": float(monthly_charges) if monthly_charges is not None else None,
            }
            generated = generate_recommendations(
                features,
                prob,
                risk_cat,
                [],
            )
            next_action = generated[0]["title"] if generated else None
            rec_signal = generated[0].get("supporting_signal") if generated else None

        score = _compute_priority_score(
            prob=prob,
            risk_category=risk_cat,
            monthly_charges=monthly_charges,
            retention_status=retention_status,
            has_shap_driver=bool(top_risk_driver),
        )
        mrr_part = f"${monthly_charges:.2f}/mo MRR" if monthly_charges is not None else "MRR unavailable"
        review_part = (
            "Approved (-80)"
            if retention_status == "approved"
            else ("Pending (-20)" if retention_status == "pending" else "Unreviewed (+25)")
        )
        shap_part = "Fresh SHAP (+10)" if top_risk_driver else "No cached SHAP"
        rationale = f"{risk_cat} ({round(prob * 100.0, 1)}%) · {mrr_part} · {review_part} · {shap_part}"

        ranked.append(
            {
                "customer_id": row["customer_id"],
                "customer_name": row["customer_name"],
                "churn_probability": round(prob, 4),
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": risk_cat,
                "monthly_charges": monthly_charges,
                "retention_status": retention_status,
                "retention_action_count": int(row["retention_action_count"] or 0),
                "top_risk_driver": top_risk_driver,
                "recommended_next_action": next_action,
                "recommendation_signal": rec_signal,
                "priority_score": score,
                "priority_rationale": rationale,
            }
        )

    ranked.sort(
        key=lambda item: (
            item["priority_score"],
            item["churn_probability"],
            item["monthly_charges"] if item["monthly_charges"] is not None else -1.0,
            item["customer_id"],
        ),
        reverse=True,
    )

    total = len(ranked)
    paged = ranked[offset : offset + limit]
    return {
        "items": paged,
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


def _parse_contributor_condition(contributor: str) -> tuple[str, str, str, Any]:
    """Parse 'Label: Value' into (feature_col, condition_label, sql_clause, sql_param)."""
    cleaned = (contributor or "").strip()
    if ":" not in cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid contributor format. Expected 'Feature Label: Value'.",
        )
    label, raw_val = [part.strip() for part in cleaned.split(":", 1)]
    feature = LABEL_TO_FEATURE.get(label)
    if not feature or feature not in ALL_FEATURES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown churn contributor feature '{label}'.",
        )

    if feature == "senior_citizen":
        val = 1 if raw_val.lower() in ("yes", "1", "true") else 0
        return feature, raw_val, f"{feature} = ?", val
    if feature == "tenure":
        num_str = raw_val.lower().replace("months", "").replace("month", "").strip()
        try:
            months = int(num_str)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid tenure contributor value.") from exc
        return feature, raw_val, "tenure = ?", months
    if feature in ("monthly_charges", "total_charges"):
        num_str = raw_val.replace("$", "").replace(",", "").strip()
        try:
            amt = float(num_str)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid charge contributor value.") from exc
        return feature, raw_val, f"ROUND({feature}, 2) = ROUND(?, 2)", amt

    return feature, raw_val, f"LOWER({feature}) = LOWER(?)", raw_val


def get_contributor_customers(
    contributor: str,
    limit: int = 10,
    offset: int = 0,
) -> dict[str, Any]:
    """Return eligible cohort customers matching a selected contributor condition and their risk distribution."""
    feature, raw_val, sql_cond, sql_param = _parse_contributor_condition(contributor)
    crit_t, high_t, med_t = _threshold_params()

    with db_session() as conn:
        stats = conn.execute(
            f"""
            SELECT
                COUNT(*) AS total_matched,
                SUM(CASE WHEN churn_probability >= ? THEN 1 ELSE 0 END) AS critical_count,
                SUM(CASE WHEN churn_probability >= ? AND churn_probability < ? THEN 1 ELSE 0 END) AS high_count,
                SUM(CASE WHEN churn_probability >= ? AND churn_probability < ? THEN 1 ELSE 0 END) AS medium_count,
                SUM(CASE WHEN churn_probability < ? THEN 1 ELSE 0 END) AS low_count
            FROM customers
            WHERE churn_probability IS NOT NULL
              AND last_analyzed_at IS NOT NULL
              AND {sql_cond}
            """,
            (crit_t, high_t, crit_t, med_t, high_t, med_t, sql_param),
        ).fetchone()

        rows = conn.execute(
            f"""
            SELECT customer_id, customer_name, contract, tenure, internet_service,
                   monthly_charges, churn_probability, prediction_label, last_analyzed_at
            FROM customers
            WHERE churn_probability IS NOT NULL
              AND last_analyzed_at IS NOT NULL
              AND {sql_cond}
            ORDER BY churn_probability DESC
            LIMIT ? OFFSET ?
            """,
            (sql_param, limit, offset),
        ).fetchall()

    total_matched = stats["total_matched"] or 0
    risk_distribution = [
        {"name": "Critical", "value": stats["critical_count"] or 0, "color": RISK_CATEGORY_COLORS["Critical"]},
        {"name": "High", "value": stats["high_count"] or 0, "color": RISK_CATEGORY_COLORS["High"]},
        {"name": "Medium", "value": stats["medium_count"] or 0, "color": RISK_CATEGORY_COLORS["Medium"]},
        {"name": "Low", "value": stats["low_count"] or 0, "color": RISK_CATEGORY_COLORS["Low"]},
    ]

    items = []
    for row in rows:
        prob = float(row["churn_probability"])
        items.append(
            {
                "customer_id": row["customer_id"],
                "customer_name": row["customer_name"],
                "churn_probability": round(prob, 4),
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": classify_intelligence_risk(prob),
                "prediction_label": row["prediction_label"],
                "contract": row["contract"],
                "tenure": row["tenure"],
                "internet_service": row["internet_service"],
                "monthly_charges": round(float(row["monthly_charges"]), 2) if row["monthly_charges"] is not None else None,
            }
        )

    return {
        "contributor": contributor.strip(),
        "feature": feature,
        "condition_value": raw_val,
        "matched_customers_count": total_matched,
        "risk_distribution": risk_distribution,
        "items": items,
        "meta": {"total": total_matched, "limit": limit, "offset": offset},
    }


def list_intelligence_customers(
    search: Optional[str] = None,
    risk_category: Optional[str] = None,
    sort_by: str = "churn_probability",
    sort_dir: str = "desc",
    limit: int = 25,
    offset: int = 0,
) -> dict[str, Any]:
    """Return paginated, filtered, sorted customer churn intelligence rows."""
    order_col = sort_by if sort_by in ALLOWED_SORT_FIELDS else "churn_probability"
    order_dir = "ASC" if sort_dir.lower() == "asc" else "DESC"

    clauses: list[str] = ["churn_probability IS NOT NULL", "last_analyzed_at IS NOT NULL"]
    params: list[Any] = []

    if search and search.strip():
        q = f"%{search.strip()}%"
        clauses.append(
            "(customer_id LIKE ? OR customer_name LIKE ? OR contract LIKE ? OR internet_service LIKE ?)"
        )
        params.extend([q, q, q, q])

    if risk_category and risk_category.lower() != "all":
        cat = risk_category.strip().lower()
        if cat == "critical":
            clauses.append("churn_probability >= ?")
            params.append(config.INTELLIGENCE_CRITICAL_THRESHOLD)
        elif cat == "high":
            clauses.append("churn_probability >= ? AND churn_probability < ?")
            params.extend([config.INTELLIGENCE_HIGH_THRESHOLD, config.INTELLIGENCE_CRITICAL_THRESHOLD])
        elif cat == "medium":
            clauses.append("churn_probability >= ? AND churn_probability < ?")
            params.extend([config.INTELLIGENCE_MEDIUM_THRESHOLD, config.INTELLIGENCE_HIGH_THRESHOLD])
        elif cat == "low":
            clauses.append("churn_probability < ?")
            params.append(config.INTELLIGENCE_MEDIUM_THRESHOLD)
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid risk_category filter. Use all, Critical, High, Medium, or Low.",
            )

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM customers {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT customer_id, customer_name, contract, tenure, internet_service,
                   payment_method, monthly_charges, total_charges,
                   churn_probability, prediction_label, last_analyzed_at
            FROM customers
            {where_sql}
            ORDER BY {order_col} {order_dir}
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

    items = []
    for row in rows:
        prob = float(row["churn_probability"])
        items.append(
            {
                "customer_id": row["customer_id"],
                "customer_name": row["customer_name"],
                "churn_probability": round(prob, 4),
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": classify_intelligence_risk(prob),
                "prediction_label": row["prediction_label"],
                "prediction_timestamp": row["last_analyzed_at"],
                "segment": {
                    "contract": row["contract"],
                    "tenure": row["tenure"],
                    "internet_service": row["internet_service"],
                    "payment_method": row["payment_method"],
                    "monthly_charges": round(float(row["monthly_charges"]), 2),
                },
            }
        )

    return {
        "items": items,
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


def get_customer_intelligence_detail(customer_id: str) -> dict[str, Any]:
    """Return complete AI Churn Intelligence profile for a single customer."""
    clean_id = validate_customer_id(customer_id)
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM customers WHERE customer_id = ?",
            (clean_id,),
        ).fetchone()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Customer {clean_id} not found.",
            )

        analysis = _run_or_load_customer_analysis(conn, row)

        history_rows = conn.execute(
            """
            SELECT id, churn_probability, risk_level, prediction_label,
                   top_drivers_json, explanation_summary, created_at
            FROM predictions
            WHERE customer_id = ?
            ORDER BY id DESC
            LIMIT 10
            """,
            (clean_id,),
        ).fetchall()

        action_rows = conn.execute(
            """
            SELECT id, strategy_code, recommended_action, status, churn_probability,
                   risk_level, reviewer_name, reviewed_at, created_at
            FROM retention_actions
            WHERE customer_id = ?
            ORDER BY id DESC
            LIMIT 10
            """,
            (clean_id,),
        ).fetchall()

    customer_profile = {
        "customer_id": row["customer_id"],
        "customer_name": row["customer_name"],
        "gender": row["gender"],
        "senior_citizen": bool(row["senior_citizen"]),
        "partner": row["partner"],
        "dependents": row["dependents"],
        "tenure": row["tenure"],
        "phone_service": row["phone_service"],
        "multiple_lines": row["multiple_lines"],
        "internet_service": row["internet_service"],
        "online_security": row["online_security"],
        "online_backup": row["online_backup"],
        "device_protection": row["device_protection"],
        "tech_support": row["tech_support"],
        "streaming_tv": row["streaming_tv"],
        "streaming_movies": row["streaming_movies"],
        "contract": row["contract"],
        "paperless_billing": row["paperless_billing"],
        "payment_method": row["payment_method"],
        "monthly_charges": round(float(row["monthly_charges"]), 2),
        "total_charges": round(float(row["total_charges"]), 2),
    }

    prediction_history = [
        {
            "id": h["id"],
            "churn_probability": h["churn_probability"],
            "churn_probability_pct": round(float(h["churn_probability"]) * 100.0, 2),
            "risk_category": classify_intelligence_risk(float(h["churn_probability"])),
            "prediction_label": h["prediction_label"],
            "top_drivers": _safe_json_loads(h["top_drivers_json"], []),
            "explanation_summary": h["explanation_summary"],
            "created_at": h["created_at"],
        }
        for h in history_rows
    ]

    retention_history = [dict(a) for a in action_rows]

    return {
        "customer": customer_profile,
        "churn_probability": analysis["churn_probability"],
        "churn_probability_pct": analysis["churn_probability_pct"],
        "risk_category": analysis["risk_category"],
        "prediction_label": analysis["prediction_label"],
        "prediction_timestamp": analysis["prediction_timestamp"],
        "shap_available": analysis["shap_available"],
        "shap_unavailable_reason": analysis["shap_unavailable_reason"],
        "base_value": analysis["base_value"],
        "shap_contributions": analysis["shap_contributions"],
        "top_positive_contributors": analysis["top_positive_contributors"],
        "top_negative_contributors": analysis["top_negative_contributors"],
        "explanation_summary": analysis["explanation_summary"],
        "explanation_disclaimer": analysis["explanation_disclaimer"],
        "recommendations": analysis["recommendations"],
        "prediction_history": prediction_history,
        "retention_history": retention_history,
    }


def get_customer_explanations(customer_id: str) -> dict[str, Any]:
    detail = get_customer_intelligence_detail(customer_id)
    return {
        "customer_id": detail["customer"]["customer_id"],
        "customer_name": detail["customer"]["customer_name"],
        "churn_probability": detail["churn_probability"],
        "churn_probability_pct": detail["churn_probability_pct"],
        "risk_category": detail["risk_category"],
        "shap_available": detail["shap_available"],
        "shap_unavailable_reason": detail["shap_unavailable_reason"],
        "base_value": detail["base_value"],
        "shap_contributions": detail["shap_contributions"],
        "top_positive_contributors": detail["top_positive_contributors"],
        "top_negative_contributors": detail["top_negative_contributors"],
        "explanation_summary": detail["explanation_summary"],
        "explanation_disclaimer": detail["explanation_disclaimer"],
    }


def get_customer_recommendations(customer_id: str) -> dict[str, Any]:
    detail = get_customer_intelligence_detail(customer_id)
    return {
        "customer_id": detail["customer"]["customer_id"],
        "customer_name": detail["customer"]["customer_name"],
        "churn_probability": detail["churn_probability"],
        "churn_probability_pct": detail["churn_probability_pct"],
        "risk_category": detail["risk_category"],
        "recommendations": detail["recommendations"],
    }


def _validate_customer_row_features(row: Any) -> dict[str, Any]:
    features = _extract_customer_features(row)
    try:
        features["senior_citizen"] = int(features["senior_citizen"])
        features["tenure"] = int(features["tenure"])
        features["monthly_charges"] = float(features["monthly_charges"])
        features["total_charges"] = float(features["total_charges"])
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid numeric feature value: {type(exc).__name__}") from exc
    if features["tenure"] < 0 or features["monthly_charges"] <= 0 or features["total_charges"] < 0:
        raise ValueError("Customer numeric features out of valid range.")
    return features


def refresh_missing_and_stale_predictions(
    batch_size: int = 50,
    max_customers: Optional[int] = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Idempotently compute and persist churn probabilities + SHAP explanations for missing/stale customers."""
    coverage_before = get_intelligence_overview()["coverage_summary"]

    with db_session() as conn:
        candidate_rows = conn.execute(
            """
            SELECT c.*,
                   lp.created_at AS latest_pred_created_at,
                   lp.shap_contributions_json AS latest_shap_json
            FROM customers c
            LEFT JOIN (
                SELECT p1.customer_id, p1.created_at, p1.shap_contributions_json
                FROM predictions p1
                INNER JOIN (
                    SELECT customer_id, MAX(id) AS max_id
                    FROM predictions
                    WHERE customer_id IS NOT NULL
                    GROUP BY customer_id
                ) max_p ON p1.id = max_p.max_id
            ) lp ON lp.customer_id = c.customer_id
            WHERE lp.created_at IS NULL
               OR c.last_analyzed_at IS NULL
               OR lp.created_at < c.last_analyzed_at
               OR lp.shap_contributions_json IS NULL
               OR lp.shap_contributions_json = ''
               OR lp.shap_contributions_json = '[]'
            ORDER BY c.customer_id ASC
            """
        ).fetchall()

    missing_count = 0
    stale_count = 0
    for r in candidate_rows:
        if r["latest_pred_created_at"] is None:
            missing_count += 1
        else:
            stale_count += 1

    if max_customers is not None:
        selected_rows = candidate_rows[:max_customers]
    else:
        selected_rows = candidate_rows

    if dry_run:
        return {
            "dry_run": True,
            "batch_size": batch_size,
            "candidates_found": len(candidate_rows),
            "selected_count": len(selected_rows),
            "missing_count": missing_count,
            "stale_count": stale_count,
            "refreshed_count": 0,
            "failed_count": 0,
            "failed_records": [],
            "coverage_before": coverage_before,
            "coverage_after": coverage_before,
        }

    if selected_rows:
        try:
            predictor_service.ensure_loaded()
        except Exception as exc:
            logger.error("Model load failed before batch refresh: %s", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Churn prediction model is currently unavailable.",
            ) from exc

    refreshed_count = 0
    failed_records: list[dict[str, str]] = []

    for start in range(0, len(selected_rows), batch_size):
        batch = selected_rows[start : start + batch_size]
        prepared: list[tuple[Any, dict[str, Any], dict[str, Any], list[dict[str, Any]], list[str]]] = []

        for row in batch:
            cid = row["customer_id"]
            try:
                features = _validate_customer_row_features(row)
                analysis = predictor_service.analyze_customer(features)
                if not analysis.get("shap_contributions"):
                    raise RuntimeError("SHAP explainer returned empty contributions.")
                recs = generate_recommendations(
                    features,
                    float(analysis["churn_probability"]),
                    classify_intelligence_risk(float(analysis["churn_probability"])),
                    analysis["top_positive_contributors"],
                )
                top_drivers = [
                    f"{c['label']}: {c['customer_value']}"
                    for c in analysis["top_positive_contributors"][:3]
                ]
                prepared.append((row, features, analysis, recs, top_drivers))
            except HTTPException as exc:
                failed_records.append({"customer_id": cid, "reason": str(exc.detail)})
            except Exception as exc:
                logger.warning("Skipping customer %s during SHAP refresh: %s", cid, type(exc).__name__)
                failed_records.append({"customer_id": cid, "reason": f"{type(exc).__name__}"})

        if not prepared:
            continue

        batch_ts = datetime.now(timezone.utc).isoformat()
        try:
            with db_session() as conn:
                for row, features, analysis, recs, top_drivers in prepared:
                    cid = row["customer_id"]
                    conn.execute(
                        """
                        INSERT INTO predictions (
                            customer_id, customer_name, churn_probability, risk_level,
                            prediction_label, top_drivers_json, shap_contributions_json,
                            explanation_summary, recommendations_json, features_json, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            cid,
                            row["customer_name"],
                            analysis["churn_probability"],
                            analysis["risk_level"],
                            analysis["prediction_label"],
                            json.dumps(top_drivers),
                            json.dumps(analysis["shap_contributions"]),
                            analysis["explanation_summary"],
                            json.dumps(recs),
                            json.dumps(features),
                            batch_ts,
                        ),
                    )
                    conn.execute(
                        """
                        UPDATE customers
                        SET churn_probability = ?,
                            risk_level = ?,
                            prediction_label = ?,
                            last_analyzed_at = ?
                        WHERE customer_id = ?
                        """,
                        (
                            analysis["churn_probability"],
                            analysis["risk_level"],
                            analysis["prediction_label"],
                            batch_ts,
                            cid,
                        ),
                    )
            refreshed_count += len(prepared)
        except Exception as exc:
            logger.error("Database transaction failed during batch SHAP refresh: %s", type(exc).__name__)
            for row, *_ in prepared:
                failed_records.append(
                    {"customer_id": row["customer_id"], "reason": f"DatabaseError: {type(exc).__name__}"}
                )

    coverage_after = get_intelligence_overview()["coverage_summary"]
    return {
        "dry_run": False,
        "batch_size": batch_size,
        "candidates_found": len(candidate_rows),
        "selected_count": len(selected_rows),
        "missing_count": missing_count,
        "stale_count": stale_count,
        "refreshed_count": refreshed_count,
        "failed_count": len(failed_records),
        "failed_records": failed_records,
        "coverage_before": coverage_before,
        "coverage_after": coverage_after,
    }


SIMULATION_DISCLAIMER = (
    "Hypothetical simulation results reflect the trained XGBoost model's response to modified inputs "
    "in memory. They do not modify stored customer records and do not guarantee real-world churn reduction."
)


def get_feature_schema() -> list[dict[str, Any]]:
    """Return dynamic schema metadata for all 19 editable model features."""
    schema: list[dict[str, Any]] = []
    for feat in ALL_FEATURES:
        spec = SIMULATABLE_FEATURE_TYPES[feat]
        entry: dict[str, Any] = {
            "name": feat,
            "label": FEATURE_DISPLAY_NAMES.get(feat, feat),
            "type": spec["type"],
        }
        if spec["type"] in ("integer", "number", "boolean"):
            entry["min"] = spec["min"]
            entry["max"] = spec["max"]
            entry["step"] = spec["step"]
        else:
            entry["options"] = list(spec["options"])
        schema.append(entry)
    return schema


def simulate_customer_churn(
    customer_id: str,
    feature_overrides: dict[str, Any],
    include_shap: bool = True,
) -> dict[str, Any]:
    """Run an in-memory, non-mutating what-if churn simulation for an existing customer."""
    clean_id = validate_customer_id(customer_id)

    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM customers WHERE customer_id = ?",
            (clean_id,),
        ).fetchone()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Customer {clean_id} not found.",
            )

        raw_features = _validate_customer_row_features(row)
        original_features = CustomerFeatures(**raw_features).model_dump()

        cached_orig_shap: list[dict[str, Any]] = []
        cached_orig_prob: Optional[float] = None
        if include_shap and row["last_analyzed_at"]:
            latest_pred = conn.execute(
                """
                SELECT churn_probability, shap_contributions_json, created_at
                FROM predictions
                WHERE customer_id = ?
                ORDER BY id DESC
                LIMIT 1
                """,
                (clean_id,),
            ).fetchone()
            if latest_pred and latest_pred["created_at"] >= row["last_analyzed_at"]:
                parsed_shap = _safe_json_loads(latest_pred["shap_contributions_json"], [])
                if parsed_shap:
                    cached_orig_shap = parsed_shap
                    cached_orig_prob = float(latest_pred["churn_probability"])

    # In-memory copy only; never mutate DB or shared state
    merged = {**original_features, **feature_overrides}
    simulated_features = CustomerFeatures(**merged).model_dump()

    changed_features: list[dict[str, Any]] = []
    for feat in ALL_FEATURES:
        orig_v = original_features[feat]
        sim_v = simulated_features[feat]
        if orig_v != sim_v:
            changed_features.append(
                {
                    "feature": feat,
                    "label": FEATURE_DISPLAY_NAMES.get(feat, feat),
                    "original_value": orig_v,
                    "simulated_value": sim_v,
                }
            )

    try:
        predictor_service.ensure_loaded()
    except Exception as exc:
        logger.error("Model unavailable during simulation: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Churn prediction model is currently unavailable.",
        ) from exc

    orig_shap_contributions: list[dict[str, Any]] = []
    sim_shap_contributions: list[dict[str, Any]] = []
    shap_comparison: list[dict[str, Any]] = []
    orig_shap_available = False
    sim_shap_available = False
    shap_unavailable_reason: Optional[str] = None

    if include_shap:
        try:
            if cached_orig_shap and cached_orig_prob is not None:
                orig_prob = cached_orig_prob
                orig_shap_contributions = cached_orig_shap
            else:
                orig_analysis = predictor_service.analyze_customer(original_features)
                orig_prob = float(orig_analysis["churn_probability"])
                orig_shap_contributions = orig_analysis["shap_contributions"]
            orig_shap_available = True

            sim_analysis = predictor_service.analyze_customer(simulated_features)
            sim_prob = float(sim_analysis["churn_probability"])
            sim_shap_contributions = sim_analysis["shap_contributions"]
            sim_shap_available = True

            orig_map = {c["feature"]: c for c in orig_shap_contributions}
            sim_map = {c["feature"]: c for c in sim_shap_contributions}
            for feat in ALL_FEATURES:
                o_item = orig_map.get(feat, {})
                s_item = sim_map.get(feat, {})
                o_val = float(o_item.get("shap_value", 0.0))
                s_val = float(s_item.get("shap_value", 0.0))
                delta = round(s_val - o_val, 4)
                shap_comparison.append(
                    {
                        "feature": feat,
                        "label": FEATURE_DISPLAY_NAMES.get(feat, feat),
                        "original_value": o_item.get("customer_value", str(original_features[feat])),
                        "simulated_value": s_item.get("customer_value", str(simulated_features[feat])),
                        "original_shap": round(o_val, 4),
                        "simulated_shap": round(s_val, 4),
                        "shap_delta": delta,
                    }
                )
            shap_comparison.sort(key=lambda item: abs(item["shap_delta"]), reverse=True)
        except Exception as exc:
            logger.warning("SHAP unavailable during simulation for %s: %s", clean_id, type(exc).__name__)
            batch_preds = predictor_service.predict_batch([original_features, simulated_features])
            orig_prob = float(batch_preds[0]["churn_probability"])
            sim_prob = float(batch_preds[1]["churn_probability"])
            orig_shap_contributions = []
            sim_shap_contributions = []
            shap_comparison = []
            orig_shap_available = False
            sim_shap_available = False
            shap_unavailable_reason = "SHAP explainer could not compute feature attributions for this simulation."
    else:
        batch_preds = predictor_service.predict_batch([original_features, simulated_features])
        orig_prob = float(batch_preds[0]["churn_probability"])
        sim_prob = float(batch_preds[1]["churn_probability"])
        shap_unavailable_reason = "SHAP comparison was not requested for this simulation."

    orig_prob_pct = round(orig_prob * 100.0, 2)
    sim_prob_pct = round(sim_prob * 100.0, 2)
    prob_delta = round(sim_prob - orig_prob, 4)
    prob_delta_pct = round(sim_prob_pct - orig_prob_pct, 2)
    delta_direction = "increase" if prob_delta_pct > 0 else ("decrease" if prob_delta_pct < 0 else "unchanged")

    orig_risk = classify_intelligence_risk(orig_prob)
    sim_risk = classify_intelligence_risk(sim_prob)

    return {
        "customer_id": clean_id,
        "customer_name": row["customer_name"],
        "original_features": original_features,
        "simulated_features": simulated_features,
        "original_probability": round(orig_prob, 4),
        "original_probability_pct": orig_prob_pct,
        "simulated_probability": round(sim_prob, 4),
        "simulated_probability_pct": sim_prob_pct,
        "probability_delta": prob_delta,
        "probability_delta_pct": prob_delta_pct,
        "delta_direction": delta_direction,
        "original_risk_category": orig_risk,
        "simulated_risk_category": sim_risk,
        "risk_transition": f"{orig_risk} -> {sim_risk}",
        "changed_features": changed_features,
        "explanation_availability": {
            "original_shap_available": orig_shap_available,
            "simulated_shap_available": sim_shap_available,
            "reason": shap_unavailable_reason,
            "disclaimer": EXPLANATION_DISCLAIMER,
        },
        "original_shap": orig_shap_contributions,
        "simulated_shap": sim_shap_contributions,
        "shap_comparison": shap_comparison,
        "simulation_disclaimer": SIMULATION_DISCLAIMER,
    }


def get_customer_360_profile(customer_id: str) -> dict[str, Any]:
    """Return a strictly read-only, unified Customer 360 profile without triggering model inference or DB writes."""
    clean_id = validate_customer_id(customer_id)

    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM customers WHERE customer_id = ?",
            (clean_id,),
        ).fetchone()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Customer {clean_id} not found.",
            )

        cohort_mrr_row = conn.execute(
            "SELECT COALESCE(SUM(monthly_charges), 0) AS total_mrr FROM customers WHERE monthly_charges IS NOT NULL"
        ).fetchone()

        pred_rows = conn.execute(
            """
            SELECT id, churn_probability, risk_level, prediction_label,
                   top_drivers_json, shap_contributions_json,
                   explanation_summary, recommendations_json, created_at
            FROM predictions
            WHERE customer_id = ?
            ORDER BY id DESC
            LIMIT 15
            """,
            (clean_id,),
        ).fetchall()

        action_rows = conn.execute(
            "SELECT * FROM retention_actions WHERE customer_id = ? ORDER BY id DESC",
            (clean_id,),
        ).fetchall()

        audit_rows = conn.execute(
            "SELECT * FROM retention_audit_log WHERE customer_id = ? ORDER BY id DESC LIMIT 30",
            (clean_id,),
        ).fetchall()

        campaign_rows = conn.execute(
            """
            SELECT cm.campaign_id, rc.campaign_name, rc.status AS campaign_status,
                   rc.strategy_code, cm.membership_status, cm.contacted_at,
                   cm.outcome_at, cm.intervention_cost, cm.operator_name, cm.notes,
                   cm.created_at, cm.updated_at
            FROM campaign_members cm
            INNER JOIN retention_campaigns rc ON rc.id = cm.campaign_id
            WHERE cm.customer_id = ?
            ORDER BY cm.id DESC
            LIMIT 15
            """,
            (clean_id,),
        ).fetchall()

        campaign_audit_rows = conn.execute(
            """
            SELECT cal.*, rc.campaign_name
            FROM campaign_audit_log cal
            INNER JOIN retention_campaigns rc ON rc.id = cal.campaign_id
            WHERE cal.customer_id = ?
            ORDER BY cal.id DESC
            LIMIT 20
            """,
            (clean_id,),
        ).fetchall()

    prob = float(row["churn_probability"]) if row["churn_probability"] is not None else None
    prob_pct = round(prob * 100.0, 2) if prob is not None else None
    risk_cat = classify_intelligence_risk(prob) if prob is not None else None
    last_analyzed = row["last_analyzed_at"]

    latest_pred = pred_rows[0] if pred_rows else None
    if not latest_pred:
        pred_freshness = "missing"
    elif last_analyzed and latest_pred["created_at"] >= last_analyzed:
        pred_freshness = "fresh"
    else:
        pred_freshness = "stale"

    shap_contributions: list[dict[str, Any]] = []
    top_pos: list[dict[str, Any]] = []
    top_neg: list[dict[str, Any]] = []
    shap_available = False
    shap_unavailable_reason: Optional[str] = None
    explanation_summary: Optional[str] = None
    recommendations: list[dict[str, Any]] = []

    if pred_freshness == "fresh" and latest_pred is not None:
        parsed_shap = _safe_json_loads(latest_pred["shap_contributions_json"], [])
        if parsed_shap:
            shap_available = True
            shap_contributions = parsed_shap
            top_pos = [c for c in parsed_shap if c.get("shap_value", 0) > 0.005][:5]
            top_neg = [c for c in parsed_shap if c.get("shap_value", 0) < -0.005][:5]
            explanation_summary = latest_pred["explanation_summary"]
        else:
            shap_unavailable_reason = "Stored fresh prediction has no SHAP contribution payload."
        recommendations = _safe_json_loads(latest_pred["recommendations_json"], [])
    elif pred_freshness == "stale":
        shap_unavailable_reason = "Latest stored SHAP explanation is stale relative to customers.last_analyzed_at."
    else:
        shap_unavailable_reason = "No stored SHAP prediction record exists for this customer."

    if not recommendations and prob is not None and risk_cat is not None:
        features = {f: row[f] for f in ALL_FEATURES if f in row.keys()}
        recommendations = generate_recommendations(features, prob, risk_cat, top_pos)

    monthly_charges = round(float(row["monthly_charges"]), 2) if row["monthly_charges"] is not None else None
    total_charges = round(float(row["total_charges"]), 2) if row["total_charges"] is not None else None
    total_cohort_mrr = float(cohort_mrr_row["total_mrr"] or 0.0) if cohort_mrr_row else 0.0
    revenue_contribution_pct = (
        round((monthly_charges / total_cohort_mrr) * 100.0, 2)
        if monthly_charges is not None and total_cohort_mrr > 0
        else None
    )
    est_mrr_at_risk = (
        round(monthly_charges * prob, 2)
        if monthly_charges is not None and prob is not None
        else None
    )
    est_arr_at_risk = (
        round(est_mrr_at_risk * 12.0, 2)
        if est_mrr_at_risk is not None
        else None
    )

    # Build chronological activity timeline strictly from real database records
    timeline: list[dict[str, Any]] = []
    if row["created_at"]:
        timeline.append(
            {
                "event_type": "customer_created",
                "title": "Customer Record Created",
                "detail": f"Contract: {row['contract']} · Monthly Charges: ${monthly_charges:.2f}" if monthly_charges is not None else f"Contract: {row['contract']}",
                "timestamp": row["created_at"],
                "actor": "System",
            }
        )
    for p in pred_rows:
        p_prob_pct = round(float(p["churn_probability"]) * 100.0, 2)
        timeline.append(
            {
                "event_type": "prediction_recorded",
                "title": "Churn Prediction Recorded",
                "detail": f"{p_prob_pct}% ({classify_intelligence_risk(float(p['churn_probability']))} Risk) — {p['prediction_label']}",
                "timestamp": p["created_at"],
                "actor": "LOYALTYIQ ML Engine",
            }
        )
    for a in audit_rows:
        timeline.append(
            {
                "event_type": f"retention_{a['event_type']}",
                "title": f"Retention Action {a['event_type'].capitalize()}",
                "detail": f"{a['previous_status'] or 'new'} -> {a['new_status']}: {a['notes'] or ''}".strip(),
                "timestamp": a["created_at"],
                "actor": f"{a['actor_name']} ({a['actor_role']})",
            }
        )
    for cm in campaign_rows:
        timeline.append(
            {
                "event_type": "campaign_targeted",
                "title": f"Targeted in Campaign: {cm['campaign_name']}",
                "detail": f"Status: {cm['membership_status']} · Strategy: {cm['strategy_code']}",
                "timestamp": cm["created_at"],
                "actor": cm["operator_name"] or "Campaign Snapshot",
            }
        )
    for cal in campaign_audit_rows:
        timeline.append(
            {
                "event_type": f"campaign_{cal['event_type']}",
                "title": f"Campaign Outcome Update ({cal['campaign_name']})",
                "detail": f"{cal['previous_value'] or 'new'} -> {cal['new_value']}: {cal['notes'] or ''}".strip(),
                "timestamp": cal["created_at"],
                "actor": f"{cal['actor_name']} ({cal['actor_role']})",
            }
        )
    timeline.sort(key=lambda ev: ev["timestamp"] or "", reverse=True)

    customer_overview = {
        "customer_id": row["customer_id"],
        "customer_name": row["customer_name"],
        "contact_info": None,
        "contact_info_note": "Contact email and phone are not stored in the telco customer schema.",
        "gender": row["gender"],
        "senior_citizen": bool(row["senior_citizen"]),
        "partner": row["partner"],
        "dependents": row["dependents"],
        "tenure": row["tenure"],
        "contract": row["contract"],
        "paperless_billing": row["paperless_billing"],
        "payment_method": row["payment_method"],
        "phone_service": row["phone_service"],
        "multiple_lines": row["multiple_lines"],
        "internet_service": row["internet_service"],
        "online_security": row["online_security"],
        "online_backup": row["online_backup"],
        "device_protection": row["device_protection"],
        "tech_support": row["tech_support"],
        "streaming_tv": row["streaming_tv"],
        "streaming_movies": row["streaming_movies"],
        "monthly_charges": monthly_charges,
        "total_charges": total_charges,
        "created_at": row["created_at"],
    }

    ret_keys = set(action_rows[0].keys()) if action_rows else set()
    retention_actions = [
        {
            "id": a["id"],
            "strategy_code": a["strategy_code"],
            "recommended_action": a["recommended_action"],
            "status": a["status"],
            "supporting_signal": a["supporting_signal"] if "supporting_signal" in ret_keys else None,
            "recommendation_reason": a["recommendation_reason"] if "recommendation_reason" in ret_keys else None,
            "reviewer_name": a["reviewer_name"],
            "assigned_reviewer_name": a["assigned_reviewer_name"] if "assigned_reviewer_name" in ret_keys else None,
            "reviewed_at": a["reviewed_at"],
            "completed_at": a["completed_at"] if "completed_at" in ret_keys else None,
            "created_at": a["created_at"],
        }
        for a in action_rows
    ]

    return {
        "customer_overview": customer_overview,
        "churn_intelligence": {
            "churn_probability": round(prob, 4) if prob is not None else None,
            "churn_probability_pct": prob_pct,
            "risk_category": risk_cat,
            "prediction_label": row["prediction_label"],
            "prediction_freshness": pred_freshness,
            "last_analyzed_at": last_analyzed,
            "shap_available": shap_available,
            "shap_unavailable_reason": shap_unavailable_reason,
            "explanation_summary": explanation_summary,
            "explanation_disclaimer": EXPLANATION_DISCLAIMER,
            "shap_contributions": shap_contributions,
            "top_positive_contributors": top_pos,
            "top_negative_contributors": top_neg,
        },
        "revenue_intelligence": {
            "monthly_recurring_revenue": monthly_charges,
            "total_charges": total_charges,
            "revenue_contribution_pct": revenue_contribution_pct,
            "estimated_monthly_revenue_at_risk": est_mrr_at_risk,
            "estimated_annual_revenue_at_risk": est_arr_at_risk,
            "estimate_disclaimer": "Revenue at risk is an estimate calculated as monthly_charges * predicted churn probability.",
        },
        "retention_intelligence": {
            "recommendations": recommendations,
            "actions": retention_actions,
        },
        "campaign_participation": [dict(cm) for cm in campaign_rows],
        "activity_timeline": timeline,
    }
