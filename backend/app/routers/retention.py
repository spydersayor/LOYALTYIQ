"""Human-in-the-loop Retention Command Center endpoints with audit trail."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app import config
from app.auth import get_current_user, require_reviewer
from app.config import AUTHORIZED_REVIEWERS
from app.database import db_session
from app.ml.recommendations import generate_recommendations
from app.ml.train import ALL_FEATURES
from app.schemas import RetentionActionCreate, RetentionAssignRequest, RetentionDecisionRequest
from app.services.intelligence_service import (
    classify_intelligence_risk,
    get_customer_intelligence_detail,
    validate_customer_id,
)

router = APIRouter(prefix="/retention", tags=["Retention Center"])

VALID_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"approved", "rejected"},
    "approved": {"completed"},
    "rejected": set(),
    "completed": set(),
}


def _safe_json_loads(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _serialize_action(row, audit_rows=None) -> dict:
    keys = set(row.keys())
    prob = float(row["churn_probability"])
    item = {
        "id": row["id"],
        "customer_id": row["customer_id"],
        "customer_name": row["customer_name"],
        "prediction_id": row["prediction_id"],
        "churn_probability": prob,
        "churn_probability_pct": round(prob * 100, 2),
        "risk_level": row["risk_level"],
        "risk_category": classify_intelligence_risk(prob),
        "prediction_drivers": _safe_json_loads(row["prediction_drivers_json"], []),
        "recommended_action": row["recommended_action"],
        "strategy_code": row["strategy_code"],
        "rationale": row["rationale"],
        "supporting_signal": row["supporting_signal"] if "supporting_signal" in keys else None,
        "recommendation_reason": row["recommendation_reason"] if "recommendation_reason" in keys else None,
        "estimated_monthly_revenue": row["estimated_monthly_revenue"],
        "status": row["status"],
        "reviewer_name": row["reviewer_name"],
        "reviewer_role": row["reviewer_role"],
        "reviewer_notes": row["reviewer_notes"],
        "assigned_reviewer_id": row["assigned_reviewer_id"] if "assigned_reviewer_id" in keys else None,
        "assigned_reviewer_name": row["assigned_reviewer_name"] if "assigned_reviewer_name" in keys else None,
        "reviewed_at": row["reviewed_at"],
        "completed_at": row["completed_at"] if "completed_at" in keys else None,
        "updated_at": (row["updated_at"] if "updated_at" in keys and row["updated_at"] else None)
        or row["reviewed_at"]
        or row["created_at"],
        "created_at": row["created_at"],
    }
    if audit_rows is not None:
        item["audit_trail"] = [dict(a) for a in audit_rows]
    return item


@router.get("/reviewers")
def list_retention_reviewers(_: dict[str, Any] = Depends(require_reviewer)) -> dict:
    """Return active Admin and Authorized Reviewer accounts eligible for assignment."""
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id, full_name, role
            FROM users
            WHERE is_active = 1 AND role IN ('Admin', 'Authorized Reviewer')
            ORDER BY full_name ASC
            """
        ).fetchall()
    return {"status": "ok", "data": [dict(r) for r in rows]}


@router.get("/actions")
def list_retention_actions(
    status: Optional[str] = Query("all"),
    risk_level: Optional[str] = Query("all"),
    risk_category: Optional[str] = Query("all"),
    strategy_code: Optional[str] = Query("all"),
    assigned_reviewer: Optional[str] = Query("all"),
    search: Optional[str] = Query(None, max_length=100),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict:
    clauses = []
    params: list[Any] = []

    if status and status.lower() in ("pending", "approved", "rejected", "completed"):
        clauses.append("LOWER(status) = LOWER(?)")
        params.append(status.strip())
    if risk_level and risk_level.lower() in ("high", "medium", "low"):
        clauses.append("LOWER(risk_level) = LOWER(?)")
        params.append(risk_level.strip())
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
    if strategy_code and strategy_code.lower() != "all":
        clauses.append("UPPER(strategy_code) = UPPER(?)")
        params.append(strategy_code.strip())
    if assigned_reviewer and assigned_reviewer.lower() != "all":
        if assigned_reviewer.lower() == "unassigned":
            clauses.append("(assigned_reviewer_name IS NULL OR assigned_reviewer_name = '')")
        else:
            clauses.append("LOWER(assigned_reviewer_name) = LOWER(?)")
            params.append(assigned_reviewer.strip())
    if search and search.strip():
        q = f"%{search.strip()}%"
        clauses.append("(customer_id LIKE ? OR customer_name LIKE ? OR recommended_action LIKE ? OR strategy_code LIKE ?)")
        params.extend([q, q, q, q])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM retention_actions {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT * FROM retention_actions
            {where_sql}
            ORDER BY
                CASE
                    WHEN status = 'pending' THEN 0
                    WHEN status = 'approved' THEN 1
                    ELSE 2
                END,
                churn_probability DESC,
                id DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

        strategy_opts = [
            r["strategy_code"]
            for r in conn.execute(
                "SELECT DISTINCT strategy_code FROM retention_actions ORDER BY strategy_code ASC"
            ).fetchall()
        ]

        action_ids = [r["id"] for r in rows]
        audits_by_action: dict[int, list] = {aid: [] for aid in action_ids}
        if action_ids:
            placeholders = ",".join("?" for _ in action_ids)
            audit_rows = conn.execute(
                f"""
                SELECT * FROM retention_audit_log
                WHERE action_id IN ({placeholders})
                ORDER BY id DESC
                """,
                action_ids,
            ).fetchall()
            for a in audit_rows:
                audits_by_action[a["action_id"]].append(a)

    items = [_serialize_action(r, audits_by_action.get(r["id"], [])) for r in rows]
    return {
        "status": "ok",
        "data": items,
        "meta": {
            "total": total,
            "limit": limit,
            "offset": offset,
            "authorized_reviewers": AUTHORIZED_REVIEWERS,
            "strategy_options": strategy_opts,
        },
    }


@router.post("/actions", status_code=201)
def create_retention_action(
    payload: RetentionActionCreate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict:
    created_at = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        existing_active = conn.execute(
            """
            SELECT id, status FROM retention_actions
            WHERE customer_id = ? AND UPPER(strategy_code) = UPPER(?)
              AND status IN ('pending', 'approved')
            LIMIT 1
            """,
            (payload.customer_id, payload.strategy_code),
        ).fetchone()
        if existing_active:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"An active ({existing_active['status']}) retention action #{existing_active['id']} "
                    f"with strategy {payload.strategy_code} already exists for {payload.customer_id}."
                ),
            )

        cur = conn.execute(
            """
            INSERT INTO retention_actions (
                customer_id, customer_name, prediction_id, churn_probability,
                risk_level, prediction_drivers_json, recommended_action,
                strategy_code, rationale, supporting_signal, recommendation_reason,
                estimated_monthly_revenue, status, updated_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            """,
            (
                payload.customer_id,
                payload.customer_name,
                payload.prediction_id,
                payload.churn_probability,
                payload.risk_level,
                json.dumps(payload.prediction_drivers),
                payload.recommended_action,
                payload.strategy_code,
                payload.rationale,
                payload.supporting_signal,
                payload.recommendation_reason,
                payload.estimated_monthly_revenue,
                created_at,
                created_at,
            ),
        )
        action_id = cur.lastrowid
        conn.execute(
            """
            INSERT INTO retention_audit_log (
                action_id, customer_id, customer_name, event_type,
                previous_status, new_status, actor_name, actor_role, notes, created_at
            ) VALUES (?, ?, ?, 'created', NULL, 'pending', ?, ?, ?, ?)
            """,
            (
                action_id,
                payload.customer_id,
                payload.customer_name,
                current_user["full_name"],
                current_user["role"],
                f"Queued {payload.strategy_code} for authorized human approval (no automated outreach sent).",
                created_at,
            ),
        )
        row = conn.execute("SELECT * FROM retention_actions WHERE id = ?", (action_id,)).fetchone()
        audits = conn.execute(
            "SELECT * FROM retention_audit_log WHERE action_id = ? ORDER BY id DESC",
            (action_id,),
        ).fetchall()

    return {"status": "ok", "data": _serialize_action(row, audits)}


@router.get("/summary")
def get_retention_summary(_: dict[str, Any] = Depends(get_current_user)) -> dict:
    crit_t = config.INTELLIGENCE_CRITICAL_THRESHOLD
    high_t = config.INTELLIGENCE_HIGH_THRESHOLD

    with db_session() as conn:
        counts = conn.execute(
            """
            SELECT
                COUNT(*) AS total_actions,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_actions,
                SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_actions,
                SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_actions,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_actions,
                COALESCE(SUM(CASE WHEN status IN ('approved', 'completed') THEN estimated_monthly_revenue ELSE 0 END), 0) AS approved_mrr_protected,
                COALESCE(SUM(CASE WHEN status = 'pending' THEN estimated_monthly_revenue ELSE 0 END), 0) AS pending_mrr_at_risk
            FROM retention_actions
            """
        ).fetchone()

        awaiting = conn.execute(
            """
            SELECT
                SUM(CASE WHEN c.churn_probability >= ? THEN 1 ELSE 0 END) AS critical_awaiting,
                SUM(CASE WHEN c.churn_probability >= ? AND c.churn_probability < ? THEN 1 ELSE 0 END) AS high_awaiting
            FROM customers c
            WHERE c.churn_probability IS NOT NULL
              AND c.last_analyzed_at IS NOT NULL
              AND c.churn_probability >= ?
              AND NOT EXISTS (
                  SELECT 1 FROM retention_actions ra
                  WHERE ra.customer_id = c.customer_id
                    AND ra.status IN ('pending', 'approved', 'completed')
              )
            """,
            (crit_t, high_t, crit_t, high_t),
        ).fetchone()

        recent_activities = conn.execute(
            """
            SELECT id, action_id, customer_id, customer_name, event_type,
                   previous_status, new_status, actor_name, actor_role, notes, created_at
            FROM retention_audit_log
            ORDER BY id DESC
            LIMIT 12
            """
        ).fetchall()

        strategy_rows = conn.execute(
            """
            SELECT strategy_code, recommended_action,
                   COUNT(*) AS total,
                   SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
                   SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
                   SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
                   SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
            FROM retention_actions
            GROUP BY strategy_code, recommended_action
            ORDER BY total DESC
            """
        ).fetchall()

    total = counts["total_actions"] or 0
    approved = counts["approved_actions"] or 0
    rejected = counts["rejected_actions"] or 0
    completed = counts["completed_actions"] or 0
    reviewed = approved + rejected + completed
    approval_rate_pct = round(((approved + completed) / reviewed) * 100, 1) if reviewed > 0 else 0.0

    return {
        "status": "ok",
        "data": {
            "total_actions": total,
            "pending_actions": counts["pending_actions"] or 0,
            "approved_actions": approved,
            "rejected_actions": rejected,
            "completed_actions": completed,
            "critical_awaiting_action": awaiting["critical_awaiting"] or 0,
            "high_awaiting_action": awaiting["high_awaiting"] or 0,
            "approval_rate_pct": approval_rate_pct,
            "approved_mrr_protected": round(float(counts["approved_mrr_protected"] or 0.0), 2),
            "pending_mrr_at_risk": round(float(counts["pending_mrr_at_risk"] or 0.0), 2),
            "recent_activities": [dict(a) for a in recent_activities],
            "strategy_breakdown": [dict(s) for s in strategy_rows],
            "human_approval_required": True,
        },
    }


@router.patch("/actions/{action_id}/decision")
def decide_retention_action(
    action_id: int,
    decision_req: RetentionDecisionRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict:
    """Record an authorized human reviewer's approval, rejection, or completion with strict state transitions."""
    now_iso = datetime.now(timezone.utc).isoformat()
    actor_name = current_user["full_name"]
    actor_role = current_user["role"]
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM retention_actions WHERE id = ?",
            (action_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Retention action {action_id} not found.")

        previous_status = row["status"]
        next_status = decision_req.decision
        allowed_next = VALID_TRANSITIONS.get(previous_status, set())
        if next_status not in allowed_next:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid state transition from '{previous_status}' to '{next_status}'.",
            )

        notes = (decision_req.reviewer_notes or "").strip()
        completed_at = now_iso if next_status == "completed" else row["completed_at"]
        reviewed_at = now_iso if next_status in ("approved", "rejected") else (row["reviewed_at"] or now_iso)

        conn.execute(
            """
            UPDATE retention_actions
            SET status = ?, reviewer_name = ?, reviewer_role = ?,
                reviewer_notes = ?, reviewed_at = ?, completed_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                next_status,
                actor_name,
                actor_role,
                notes or row["reviewer_notes"] or "",
                reviewed_at,
                completed_at,
                now_iso,
                action_id,
            ),
        )

        conn.execute(
            """
            INSERT INTO retention_audit_log (
                action_id, customer_id, customer_name, event_type,
                previous_status, new_status, actor_name, actor_role, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                action_id,
                row["customer_id"],
                row["customer_name"],
                next_status,
                previous_status,
                next_status,
                actor_name,
                actor_role,
                notes or f"Decision recorded as {next_status}.",
                now_iso,
            ),
        )

        updated = conn.execute("SELECT * FROM retention_actions WHERE id = ?", (action_id,)).fetchone()
        audits = conn.execute(
            "SELECT * FROM retention_audit_log WHERE action_id = ? ORDER BY id DESC",
            (action_id,),
        ).fetchall()

    return {"status": "ok", "data": _serialize_action(updated, audits)}


@router.patch("/actions/{action_id}/assign")
def assign_retention_action(
    action_id: int,
    assign_req: RetentionAssignRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict:
    """Assign an authorized reviewer to a retention action and log the assignment."""
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        action_row = conn.execute("SELECT * FROM retention_actions WHERE id = ?", (action_id,)).fetchone()
        if not action_row:
            raise HTTPException(status_code=404, detail=f"Retention action {action_id} not found.")

        reviewer_row = conn.execute(
            """
            SELECT id, full_name, role FROM users
            WHERE id = ? AND is_active = 1 AND role IN ('Admin', 'Authorized Reviewer')
            """,
            (assign_req.reviewer_user_id,),
        ).fetchone()
        if not reviewer_row:
            raise HTTPException(status_code=404, detail="Eligible active reviewer not found.")

        conn.execute(
            """
            UPDATE retention_actions
            SET assigned_reviewer_id = ?, assigned_reviewer_name = ?, updated_at = ?
            WHERE id = ?
            """,
            (reviewer_row["id"], reviewer_row["full_name"], now_iso, action_id),
        )
        conn.execute(
            """
            INSERT INTO retention_audit_log (
                action_id, customer_id, customer_name, event_type,
                previous_status, new_status, actor_name, actor_role, notes, created_at
            ) VALUES (?, ?, ?, 'assigned', ?, ?, ?, ?, ?, ?)
            """,
            (
                action_id,
                action_row["customer_id"],
                action_row["customer_name"],
                action_row["status"],
                action_row["status"],
                current_user["full_name"],
                current_user["role"],
                f"Assigned to {reviewer_row['full_name']} ({reviewer_row['role']}).",
                now_iso,
            ),
        )
        updated = conn.execute("SELECT * FROM retention_actions WHERE id = ?", (action_id,)).fetchone()
        audits = conn.execute(
            "SELECT * FROM retention_audit_log WHERE action_id = ? ORDER BY id DESC",
            (action_id,),
        ).fetchall()

    return {"status": "ok", "data": _serialize_action(updated, audits)}


@router.get("/customers/{customer_id}/timeline")
def get_customer_retention_timeline(
    customer_id: str,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict:
    """Return customer retention actions, audit history, and AI churn/SHAP context."""
    detail = get_customer_intelligence_detail(customer_id)
    clean_id = detail["customer"]["customer_id"]

    with db_session() as conn:
        action_rows = conn.execute(
            "SELECT * FROM retention_actions WHERE customer_id = ? ORDER BY id DESC",
            (clean_id,),
        ).fetchall()
        audit_rows = conn.execute(
            "SELECT * FROM retention_audit_log WHERE customer_id = ? ORDER BY id DESC",
            (clean_id,),
        ).fetchall()

    return {
        "status": "ok",
        "data": {
            "customer": detail["customer"],
            "churn_probability_pct": detail["churn_probability_pct"],
            "risk_category": detail["risk_category"],
            "shap_available": detail["shap_available"],
            "top_positive_contributors": detail["top_positive_contributors"][:5],
            "explanation_summary": detail["explanation_summary"],
            "actions": [_serialize_action(r) for r in action_rows],
            "audit_history": [dict(a) for a in audit_rows],
        },
    }


@router.post("/customers/{customer_id}/preview-recommendation")
def preview_customer_recommendation(
    customer_id: str,
    _: dict[str, Any] = Depends(require_reviewer),
) -> dict:
    """Preview deterministic AI recommendations for a customer without writing to the database."""
    clean_id = validate_customer_id(customer_id)
    detail = get_customer_intelligence_detail(clean_id)
    cust = detail["customer"]

    with db_session() as conn:
        active_rows = conn.execute(
            """
            SELECT strategy_code FROM retention_actions
            WHERE customer_id = ? AND status IN ('pending', 'approved')
            """,
            (clean_id,),
        ).fetchall()
    active_codes = {r["strategy_code"].upper() for r in active_rows}

    features = {f: cust[f] for f in ALL_FEATURES if f in cust}
    features["senior_citizen"] = 1 if cust["senior_citizen"] else 0
    recs = generate_recommendations(
        features,
        float(detail["churn_probability"]),
        detail["risk_category"],
        detail["top_positive_contributors"],
    )
    enriched = [
        {
            **rec,
            "already_active": rec["strategy_code"].upper() in active_codes,
        }
        for rec in recs
    ]
    return {
        "status": "ok",
        "data": {
            "customer_id": clean_id,
            "customer_name": cust["customer_name"],
            "churn_probability": detail["churn_probability"],
            "churn_probability_pct": detail["churn_probability_pct"],
            "risk_category": detail["risk_category"],
            "top_drivers": [
                f"{c['label']}: {c['customer_value']}"
                for c in detail["top_positive_contributors"][:3]
            ],
            "estimated_monthly_revenue": cust["monthly_charges"],
            "recommendations": enriched,
        },
    }
