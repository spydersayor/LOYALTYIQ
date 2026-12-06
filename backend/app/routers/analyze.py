"""Customer churn analysis & SHAP explanation endpoints."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.auth import get_current_user
from app.database import db_session
from app.ml.predictor import predictor_service
from app.ml.recommendations import generate_recommendations
from app.ml.train import ALL_FEATURES
from app.schemas import AnalyzeRequest

router = APIRouter(tags=["AI Predictions & Explainable AI"])
logger = logging.getLogger("loyaltyiq.analyze")


def run_and_persist_analysis(payload: dict[str, Any], save_prediction: bool = True, save_recommendation: bool = False) -> dict[str, Any]:
    """Run churn inference, SHAP explanation, and retention recommendations, optionally persisting to SQLite."""
    features = {f: payload[f] for f in ALL_FEATURES}
    analysis = predictor_service.analyze_customer(features)
    recs = generate_recommendations(
        features,
        analysis["churn_probability"],
        analysis["risk_level"],
        analysis["top_positive_contributors"],
    )
    primary_rec = recs[0]
    analyzed_at = datetime.now(timezone.utc).isoformat()

    customer_id = payload.get("customer_id") or None
    customer_name = payload.get("customer_name") or None
    top_drivers = [
        f"{c['label']}: {c['customer_value']}"
        for c in analysis["top_positive_contributors"][:3]
    ]

    prediction_id = None
    saved_action_id = None

    with db_session() as conn:
        if customer_id:
            existing = conn.execute(
                "SELECT customer_id, customer_name FROM customers WHERE customer_id = ?",
                (customer_id,),
            ).fetchone()
            if existing:
                customer_name = customer_name or existing["customer_name"]
                conn.execute(
                    """
                    UPDATE customers
                    SET gender = ?, senior_citizen = ?, partner = ?, dependents = ?,
                        tenure = ?, phone_service = ?, multiple_lines = ?, internet_service = ?,
                        online_security = ?, online_backup = ?, device_protection = ?, tech_support = ?,
                        streaming_tv = ?, streaming_movies = ?, contract = ?, paperless_billing = ?,
                        payment_method = ?, monthly_charges = ?, total_charges = ?,
                        churn_probability = ?, risk_level = ?, prediction_label = ?, last_analyzed_at = ?
                    WHERE customer_id = ?
                    """,
                    (
                        features["gender"],
                        int(features["senior_citizen"]),
                        features["partner"],
                        features["dependents"],
                        int(features["tenure"]),
                        features["phone_service"],
                        features["multiple_lines"],
                        features["internet_service"],
                        features["online_security"],
                        features["online_backup"],
                        features["device_protection"],
                        features["tech_support"],
                        features["streaming_tv"],
                        features["streaming_movies"],
                        features["contract"],
                        features["paperless_billing"],
                        features["payment_method"],
                        float(features["monthly_charges"]),
                        float(features["total_charges"]),
                        analysis["churn_probability"],
                        analysis["risk_level"],
                        analysis["prediction_label"],
                        analyzed_at,
                        customer_id,
                    ),
                )

        if save_prediction:
            cur = conn.execute(
                """
                INSERT INTO predictions (
                    customer_id, customer_name, churn_probability, risk_level,
                    prediction_label, top_drivers_json, shap_contributions_json,
                    explanation_summary, recommendations_json, features_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    customer_id,
                    customer_name or "Ad-Hoc Prospect",
                    analysis["churn_probability"],
                    analysis["risk_level"],
                    analysis["prediction_label"],
                    json.dumps(top_drivers),
                    json.dumps(analysis["shap_contributions"]),
                    analysis["explanation_summary"],
                    json.dumps(recs),
                    json.dumps(features),
                    analyzed_at,
                ),
            )
            prediction_id = cur.lastrowid

        if save_recommendation:
            target_cust_id = customer_id or f"ADHOC-{prediction_id or int(datetime.now().timestamp())}"
            target_cust_name = customer_name or "Ad-Hoc Analyzed Customer"
            act_cur = conn.execute(
                """
                INSERT INTO retention_actions (
                    customer_id, customer_name, prediction_id, churn_probability,
                    risk_level, prediction_drivers_json, recommended_action,
                    strategy_code, rationale, estimated_monthly_revenue,
                    status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (
                    target_cust_id,
                    target_cust_name,
                    prediction_id,
                    analysis["churn_probability"],
                    analysis["risk_level"],
                    json.dumps(top_drivers),
                    primary_rec["title"],
                    primary_rec["strategy_code"],
                    primary_rec["summary"],
                    float(features["monthly_charges"]),
                    analyzed_at,
                ),
            )
            saved_action_id = act_cur.lastrowid
            conn.execute(
                """
                INSERT INTO retention_audit_log (
                    action_id, customer_id, customer_name, event_type,
                    previous_status, new_status, actor_name, actor_role, notes, created_at
                ) VALUES (?, ?, ?, 'created', NULL, 'pending', 'LOYALTYIQ Recommendation Engine', 'AI Decision Support', ?, ?)
                """,
                (
                    saved_action_id,
                    target_cust_id,
                    target_cust_name,
                    f"Recommendation {primary_rec['strategy_code']} saved for human reviewer approval.",
                    analyzed_at,
                ),
            )

    monthly_charges = round(float(features["monthly_charges"]), 2)
    monthly_revenue_at_risk = round(monthly_charges * analysis["churn_probability"], 2)
    annual_revenue_at_risk = round(monthly_charges * 12.0 * analysis["churn_probability"], 2)

    return {
        "prediction_id": prediction_id,
        "customer_id": customer_id,
        "customer_name": customer_name,
        **analysis,
        "monthly_charges": monthly_charges,
        "monthly_revenue_at_risk": monthly_revenue_at_risk,
        "annual_revenue_at_risk": annual_revenue_at_risk,
        "recommendations": recs,
        "primary_recommendation": primary_rec,
        "saved_action_id": saved_action_id,
        "analyzed_at": analyzed_at,
    }


@router.post("/analyze")
def analyze_customer_endpoint(
    request: AnalyzeRequest,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict:
    try:
        result = run_and_persist_analysis(
            request.model_dump(),
            save_prediction=request.save_prediction,
            save_recommendation=request.save_recommendation,
        )
        return {"status": "ok", "data": result}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(
            "Customer analysis failed (customer_id=%s): %s",
            request.customer_id or "ad-hoc",
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Unable to complete customer churn analysis. Please try again.",
        ) from exc


@router.get("/predictions/recent")
def list_recent_predictions(
    limit: int = 12,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict:
    bounded_limit = max(1, min(limit, 50))
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, customer_id, customer_name, churn_probability, risk_level,
                   prediction_label, top_drivers_json, shap_contributions_json,
                   explanation_summary, recommendations_json, features_json, created_at
            FROM predictions
            ORDER BY id DESC
            LIMIT ?
            """,
            (bounded_limit,),
        ).fetchall()

    items = []
    for row in rows:
        features = json.loads(row["features_json"])
        monthly = round(float(features.get("monthly_charges", 0.0)), 2)
        prob = float(row["churn_probability"])
        items.append(
            {
                "id": row["id"],
                "customer_id": row["customer_id"],
                "customer_name": row["customer_name"],
                "churn_probability": prob,
                "churn_probability_pct": round(prob * 100, 2),
                "risk_level": row["risk_level"],
                "prediction_label": row["prediction_label"],
                "monthly_charges": monthly,
                "monthly_revenue_at_risk": round(monthly * prob, 2),
                "annual_revenue_at_risk": round(monthly * 12.0 * prob, 2),
                "top_drivers": json.loads(row["top_drivers_json"]),
                "shap_contributions": json.loads(row["shap_contributions_json"]),
                "explanation_summary": row["explanation_summary"],
                "recommendations": json.loads(row["recommendations_json"]),
                "features": features,
                "created_at": row["created_at"],
            }
        )
    return {"status": "ok", "data": items}

