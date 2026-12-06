"""Retention Campaign Intelligence, Audience Snapshots, Outcome Tracking & ROI Analytics."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException, status

from app import config
from app.database import db_session
from app.schemas import (
    AudienceFilterCriteria,
    CampaignCreateRequest,
    CampaignMemberOutcomeRequest,
    CampaignStatusUpdateRequest,
    CampaignUpdateRequest,
)
from app.services.intelligence_service import RISK_CATEGORY_COLORS, classify_intelligence_risk, validate_customer_id

logger = logging.getLogger("loyaltyiq.campaigns")

VALID_CAMPAIGN_TRANSITIONS: dict[str, set[str]] = {
    "Draft": {"Planned", "Active", "Cancelled"},
    "Planned": {"Active", "Paused", "Cancelled"},
    "Active": {"Paused", "Completed", "Cancelled"},
    "Paused": {"Active", "Completed", "Cancelled"},
    "Completed": set(),
    "Cancelled": set(),
}


def _safe_json(raw: Optional[str], default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _build_audience_where(filters: AudienceFilterCriteria) -> tuple[str, list[Any]]:
    clauses: list[str] = ["c.churn_probability IS NOT NULL", "c.last_analyzed_at IS NOT NULL"]
    params: list[Any] = []

    if filters.risk_categories:
        crit_t = config.INTELLIGENCE_CRITICAL_THRESHOLD
        high_t = config.INTELLIGENCE_HIGH_THRESHOLD
        med_t = config.INTELLIGENCE_MEDIUM_THRESHOLD
        tier_sql: list[str] = []
        for cat in filters.risk_categories:
            if cat == "Critical":
                tier_sql.append("c.churn_probability >= ?")
                params.append(crit_t)
            elif cat == "High":
                tier_sql.append("(c.churn_probability >= ? AND c.churn_probability < ?)")
                params.extend([high_t, crit_t])
            elif cat == "Medium":
                tier_sql.append("(c.churn_probability >= ? AND c.churn_probability < ?)")
                params.extend([med_t, high_t])
            elif cat == "Low":
                tier_sql.append("c.churn_probability < ?")
                params.append(med_t)
        if tier_sql:
            clauses.append(f"({' OR '.join(tier_sql)})")

    if filters.min_probability is not None:
        clauses.append("c.churn_probability >= ?")
        params.append(filters.min_probability)
    if filters.max_probability is not None:
        clauses.append("c.churn_probability <= ?")
        params.append(filters.max_probability)
    if filters.min_monthly_charges is not None:
        clauses.append("c.monthly_charges >= ?")
        params.append(filters.min_monthly_charges)
    if filters.max_monthly_charges is not None:
        clauses.append("c.monthly_charges <= ?")
        params.append(filters.max_monthly_charges)
    if filters.min_tenure is not None:
        clauses.append("c.tenure >= ?")
        params.append(filters.min_tenure)
    if filters.max_tenure is not None:
        clauses.append("c.tenure <= ?")
        params.append(filters.max_tenure)
    if filters.contract:
        clauses.append("c.contract = ?")
        params.append(filters.contract)
    if filters.internet_service:
        clauses.append("c.internet_service = ?")
        params.append(filters.internet_service)
    if filters.payment_method:
        clauses.append("c.payment_method = ?")
        params.append(filters.payment_method)
    if filters.retention_status:
        if filters.retention_status == "none":
            clauses.append("NOT EXISTS (SELECT 1 FROM retention_actions ra WHERE ra.customer_id = c.customer_id)")
        else:
            clauses.append(
                "EXISTS (SELECT 1 FROM retention_actions ra WHERE ra.customer_id = c.customer_id AND LOWER(ra.status) = LOWER(?))"
            )
            params.append(filters.retention_status)

    return " AND ".join(clauses), params


def _serialize_campaign(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "campaign_name": row["campaign_name"],
        "description": row["description"] or "",
        "objective": row["objective"] or "",
        "target_risk_categories": _safe_json(row["target_risk_categories_json"], []),
        "target_segment": row["target_segment"] or "",
        "target_customer_count": row["target_customer_count"],
        "strategy_code": row["strategy_code"],
        "planned_budget": row["planned_budget"],
        "actual_cost": row["actual_cost"],
        "status": row["status"],
        "audience_filters": _safe_json(row["audience_filters_json"], {}),
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "created_by_id": row["created_by_id"],
        "created_by_name": row["created_by_name"],
        "activated_at": row["activated_at"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _compute_campaign_analytics_from_rows(campaign_row: Any, member_rows: list[Any]) -> dict[str, Any]:
    total_members = len(member_rows)
    excluded = sum(1 for m in member_rows if m["membership_status"] == "Excluded")
    eligible_targeted = total_members - excluded

    contacted = sum(
        1
        for m in member_rows
        if m["membership_status"] in ("Contacted", "Responded", "Retained", "Not Retained")
    )
    responded = sum(
        1
        for m in member_rows
        if m["membership_status"] in ("Responded", "Retained", "Not Retained")
    )
    retained = sum(1 for m in member_rows if m["membership_status"] == "Retained")
    not_retained = sum(1 for m in member_rows if m["membership_status"] == "Not Retained")
    recorded_outcomes = retained + not_retained
    pending_outcomes = max(0, eligible_targeted - recorded_outcomes)

    contact_rate_pct = round((contacted / eligible_targeted) * 100.0, 2) if eligible_targeted > 0 else None
    response_rate_pct = round((responded / contacted) * 100.0, 2) if contacted > 0 else None
    observed_retention_rate_pct = (
        round((retained / recorded_outcomes) * 100.0, 2) if recorded_outcomes > 0 else None
    )

    eligible_members = [m for m in member_rows if m["membership_status"] != "Excluded"]
    targeted_mrr = round(
        sum(float(m["snapshot_monthly_charges"] or 0.0) for m in eligible_members), 2
    )
    estimated_mrr_at_risk = round(
        sum(
            float(m["snapshot_monthly_charges"] or 0.0) * float(m["snapshot_churn_probability"] or 0.0)
            for m in eligible_members
        ),
        2,
    )
    retained_associated_mrr = round(
        sum(
            float(m["snapshot_monthly_charges"] or 0.0)
            for m in eligible_members
            if m["membership_status"] == "Retained"
        ),
        2,
    )

    intervention_costs = [
        float(m["intervention_cost"])
        for m in member_rows
        if m["intervention_cost"] is not None
    ]
    recorded_intervention_cost = round(sum(intervention_costs), 2)
    campaign_actual_cost = (
        round(float(campaign_row["actual_cost"]), 2)
        if campaign_row["actual_cost"] is not None
        else None
    )
    effective_actual_cost = (
        campaign_actual_cost
        if campaign_actual_cost is not None
        else (recorded_intervention_cost if intervention_costs else None)
    )

    missing_warnings: list[str] = []
    if total_members == 0:
        missing_warnings.append("No audience snapshot members recorded yet (campaign not activated).")
    if effective_actual_cost is None or effective_actual_cost <= 0:
        missing_warnings.append("Actual campaign or intervention cost (> 0) is required to calculate ROI.")
    if recorded_outcomes == 0:
        missing_warnings.append("At least one confirmed retention outcome (Retained / Not Retained) is required for ROI.")

    roi_calculable = bool(
        effective_actual_cost is not None
        and effective_actual_cost > 0
        and recorded_outcomes > 0
    )
    estimated_roi_pct = (
        round(((retained_associated_mrr - effective_actual_cost) / effective_actual_cost) * 100.0, 2)
        if roi_calculable
        else None
    )

    status_counts = {
        status_name: sum(1 for m in member_rows if m["membership_status"] == status_name)
        for status_name in ("Targeted", "Contacted", "Responded", "Retained", "Not Retained", "Excluded")
    }

    risk_counts = {
        tier: sum(1 for m in eligible_members if m["snapshot_risk_category"] == tier)
        for tier in ("Critical", "High", "Medium", "Low")
    }

    return {
        "campaign_id": campaign_row["id"],
        "campaign_name": campaign_row["campaign_name"],
        "status": campaign_row["status"],
        "performance": {
            "total_targeted": eligible_targeted,
            "excluded": excluded,
            "contacted": contacted,
            "responses": responded,
            "confirmed_retained": retained,
            "not_retained": not_retained,
            "pending_outcomes": pending_outcomes,
            "contact_rate_pct": contact_rate_pct,
            "response_rate_pct": response_rate_pct,
            "observed_retention_rate_pct": observed_retention_rate_pct,
            "denominators": {
                "contact_rate": "contacted / eligible_targeted",
                "response_rate": "responded / contacted",
                "observed_retention_rate": "confirmed_retained / (confirmed_retained + not_retained)",
            },
        },
        "financials": {
            "actual": {
                "planned_budget": campaign_row["planned_budget"],
                "actual_cost": campaign_actual_cost,
                "recorded_intervention_cost": recorded_intervention_cost,
                "effective_total_cost": effective_actual_cost,
            },
            "estimated": {
                "targeted_mrr": targeted_mrr,
                "estimated_monthly_revenue_at_risk": estimated_mrr_at_risk,
            },
            "attributed": {
                "retained_associated_mrr": retained_associated_mrr,
                "attribution_note": (
                    "Observed MRR associated with customers manually marked Retained; "
                    "not proven incremental causal lift."
                ),
            },
            "roi": {
                "calculable": roi_calculable,
                "estimated_roi_pct": estimated_roi_pct,
                "formula": "((retained_associated_mrr - effective_total_cost) / effective_total_cost) * 100",
                "inputs": {
                    "retained_associated_mrr": retained_associated_mrr,
                    "effective_total_cost": effective_actual_cost,
                    "recorded_outcomes": recorded_outcomes,
                },
                "missing_data_warnings": missing_warnings,
            },
        },
        "outcome_distribution": [
            {"name": k, "value": v} for k, v in status_counts.items()
        ],
        "risk_distribution": [
            {"name": k, "value": v, "color": RISK_CATEGORY_COLORS[k]} for k, v in risk_counts.items()
        ],
    }


def list_campaigns(
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 25,
    offset: int = 0,
) -> dict[str, Any]:
    clauses: list[str] = []
    params: list[Any] = []
    if status_filter and status_filter.lower() != "all":
        clauses.append("LOWER(status) = LOWER(?)")
        params.append(status_filter.strip())
    if search and search.strip():
        q = f"%{search.strip()}%"
        clauses.append("(campaign_name LIKE ? OR description LIKE ? OR strategy_code LIKE ?)")
        params.extend([q, q, q])
    if start_date and start_date.strip():
        clauses.append("created_at >= ?")
        params.append(start_date.strip())
    if end_date and end_date.strip():
        clauses.append("created_at <= ?")
        params.append(end_date.strip())

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM retention_campaigns {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT * FROM retention_campaigns
            {where_sql}
            ORDER BY id DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

    return {
        "items": [_serialize_campaign(r) for r in rows],
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


def create_campaign(payload: CampaignCreateRequest, actor: dict[str, Any]) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    filters_json = json.dumps(payload.audience_filters.model_dump())
    risk_cats_json = json.dumps(payload.target_risk_categories)

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO retention_campaigns (
                campaign_name, description, objective, target_risk_categories_json,
                target_segment, target_customer_count, strategy_code, planned_budget,
                actual_cost, status, audience_filters_json, start_date, end_date,
                created_by_id, created_by_name, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.campaign_name.strip(),
                (payload.description or "").strip(),
                (payload.objective or "").strip(),
                risk_cats_json,
                (payload.target_segment or "").strip(),
                payload.strategy_code.strip(),
                payload.planned_budget,
                payload.actual_cost,
                payload.status,
                filters_json,
                payload.start_date,
                payload.end_date,
                actor["id"],
                actor["full_name"],
                now_iso,
                now_iso,
            ),
        )
        cid = cur.lastrowid
        conn.execute(
            """
            INSERT INTO campaign_audit_log (
                campaign_id, customer_id, event_type, previous_value, new_value,
                actor_name, actor_role, notes, created_at
            ) VALUES (?, NULL, 'created', NULL, ?, ?, ?, ?, ?)
            """,
            (
                cid,
                payload.status,
                actor["full_name"],
                actor["role"],
                f"Created campaign '{payload.campaign_name.strip()}'.",
                now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (cid,)).fetchone()
    return _serialize_campaign(row)


def get_campaign_detail(campaign_id: int) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        audits = conn.execute(
            "SELECT * FROM campaign_audit_log WHERE campaign_id = ? ORDER BY id DESC LIMIT 30",
            (campaign_id,),
        ).fetchall()
    data = _serialize_campaign(row)
    data["audit_trail"] = [dict(a) for a in audits]
    return data


def update_campaign(campaign_id: int, payload: CampaignUpdateRequest, actor: dict[str, Any]) -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        if row["status"] not in ("Draft", "Planned"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Campaign in status '{row['status']}' cannot be edited. Only Draft or Planned campaigns are editable.",
            )

        updates = payload.model_dump(exclude_unset=True)
        if not updates:
            return _serialize_campaign(row)

        name = updates.get("campaign_name", row["campaign_name"])
        desc = updates.get("description", row["description"])
        obj = updates.get("objective", row["objective"])
        risk_cats = (
            json.dumps(updates["target_risk_categories"])
            if "target_risk_categories" in updates and updates["target_risk_categories"] is not None
            else row["target_risk_categories_json"]
        )
        seg = updates.get("target_segment", row["target_segment"])
        strat = updates.get("strategy_code", row["strategy_code"])
        budget = updates.get("planned_budget", row["planned_budget"])
        cost = updates.get("actual_cost", row["actual_cost"])
        filters_json = (
            json.dumps(updates["audience_filters"])
            if "audience_filters" in updates and updates["audience_filters"] is not None
            else row["audience_filters_json"]
        )
        start_d = updates.get("start_date", row["start_date"])
        end_d = updates.get("end_date", row["end_date"])

        conn.execute(
            """
            UPDATE retention_campaigns
            SET campaign_name = ?, description = ?, objective = ?, target_risk_categories_json = ?,
                target_segment = ?, strategy_code = ?, planned_budget = ?, actual_cost = ?,
                audience_filters_json = ?, start_date = ?, end_date = ?, updated_at = ?
            WHERE id = ?
            """,
            (name, desc, obj, risk_cats, seg, strat, budget, cost, filters_json, start_d, end_d, now_iso, campaign_id),
        )
        conn.execute(
            """
            INSERT INTO campaign_audit_log (
                campaign_id, customer_id, event_type, previous_value, new_value,
                actor_name, actor_role, notes, created_at
            ) VALUES (?, NULL, 'updated', ?, ?, ?, ?, ?, ?)
            """,
            (
                campaign_id,
                row["status"],
                row["status"],
                actor["full_name"],
                actor["role"],
                f"Updated fields: {', '.join(sorted(updates.keys()))}",
                now_iso,
            ),
        )
        updated = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
    return _serialize_campaign(updated)


def update_campaign_status(
    campaign_id: int,
    payload: CampaignStatusUpdateRequest,
    actor: dict[str, Any],
) -> dict[str, Any]:
    if payload.status == "Active":
        # Check if draft/planned -> must activate via snapshot workflow
        with db_session() as conn:
            row = conn.execute("SELECT status FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
            if row["status"] in ("Draft", "Planned"):
                return activate_campaign(campaign_id, actor, actual_cost=payload.actual_cost)

    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        prev = row["status"]
        nxt = payload.status
        if nxt not in VALID_CAMPAIGN_TRANSITIONS.get(prev, set()):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid campaign status transition from '{prev}' to '{nxt}'.",
            )
        new_cost = payload.actual_cost if payload.actual_cost is not None else row["actual_cost"]
        conn.execute(
            "UPDATE retention_campaigns SET status = ?, actual_cost = ?, updated_at = ? WHERE id = ?",
            (nxt, new_cost, now_iso, campaign_id),
        )
        conn.execute(
            """
            INSERT INTO campaign_audit_log (
                campaign_id, customer_id, event_type, previous_value, new_value,
                actor_name, actor_role, notes, created_at
            ) VALUES (?, NULL, 'status_changed', ?, ?, ?, ?, ?, ?)
            """,
            (
                campaign_id,
                prev,
                nxt,
                actor["full_name"],
                actor["role"],
                (payload.notes or "").strip() or f"Status changed from {prev} to {nxt}.",
                now_iso,
            ),
        )
        updated = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
    return _serialize_campaign(updated)


def preview_campaign_audience(
    filters: AudienceFilterCriteria,
    limit: int = 20,
    offset: int = 0,
) -> dict[str, Any]:
    where_sql, params = _build_audience_where(filters)
    crit_t = config.INTELLIGENCE_CRITICAL_THRESHOLD
    high_t = config.INTELLIGENCE_HIGH_THRESHOLD
    med_t = config.INTELLIGENCE_MEDIUM_THRESHOLD

    with db_session() as conn:
        stats = conn.execute(
            f"""
            SELECT
                COUNT(*) AS total_matching,
                SUM(CASE WHEN c.churn_probability >= ? THEN 1 ELSE 0 END) AS critical_count,
                SUM(CASE WHEN c.churn_probability >= ? AND c.churn_probability < ? THEN 1 ELSE 0 END) AS high_count,
                SUM(CASE WHEN c.churn_probability >= ? AND c.churn_probability < ? THEN 1 ELSE 0 END) AS medium_count,
                SUM(CASE WHEN c.churn_probability < ? THEN 1 ELSE 0 END) AS low_count,
                COALESCE(AVG(c.churn_probability), 0) AS avg_prob,
                COALESCE(SUM(c.monthly_charges), 0) AS total_mrr,
                COALESCE(SUM(c.monthly_charges * c.churn_probability), 0) AS est_mrr_at_risk
            FROM customers c
            WHERE {where_sql}
            """,
            [crit_t, high_t, crit_t, med_t, high_t, med_t, *params],
        ).fetchone()

        rows = conn.execute(
            f"""
            SELECT c.customer_id, c.customer_name, c.churn_probability, c.monthly_charges,
                   c.contract, c.tenure, c.internet_service, c.payment_method
            FROM customers c
            WHERE {where_sql}
            ORDER BY c.churn_probability DESC, c.monthly_charges DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

    total_matching = stats["total_matching"] or 0
    items = []
    for r in rows:
        prob = float(r["churn_probability"])
        items.append(
            {
                "customer_id": r["customer_id"],
                "customer_name": r["customer_name"],
                "churn_probability_pct": round(prob * 100.0, 2),
                "risk_category": classify_intelligence_risk(prob),
                "monthly_charges": round(float(r["monthly_charges"]), 2) if r["monthly_charges"] is not None else None,
                "contract": r["contract"],
                "tenure": r["tenure"],
                "internet_service": r["internet_service"],
                "payment_method": r["payment_method"],
            }
        )

    return {
        "source": "live_audience_estimate",
        "matching_customer_count": total_matching,
        "average_churn_probability_pct": round(float(stats["avg_prob"] or 0.0) * 100.0, 2),
        "total_monthly_recurring_revenue": round(float(stats["total_mrr"] or 0.0), 2),
        "estimated_monthly_revenue_at_risk": round(float(stats["est_mrr_at_risk"] or 0.0), 2),
        "risk_distribution": [
            {"name": "Critical", "value": stats["critical_count"] or 0, "color": RISK_CATEGORY_COLORS["Critical"]},
            {"name": "High", "value": stats["high_count"] or 0, "color": RISK_CATEGORY_COLORS["High"]},
            {"name": "Medium", "value": stats["medium_count"] or 0, "color": RISK_CATEGORY_COLORS["Medium"]},
            {"name": "Low", "value": stats["low_count"] or 0, "color": RISK_CATEGORY_COLORS["Low"]},
        ],
        "items": items,
        "meta": {"total": total_matching, "limit": limit, "offset": offset},
    }


def activate_campaign(
    campaign_id: int,
    actor: dict[str, Any],
    filters_override: Optional[AudienceFilterCriteria] = None,
    actual_cost: Optional[float] = None,
) -> dict[str, Any]:
    """Activate a Draft/Planned campaign and persist an immutable audience snapshot in campaign_members."""
    now_iso = datetime.now(timezone.utc).isoformat()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        if row["status"] not in ("Draft", "Planned"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Campaign '{row['campaign_name']}' is already {row['status']} and cannot be re-activated.",
            )

        filters = filters_override or AudienceFilterCriteria(**_safe_json(row["audience_filters_json"], {}))
        where_sql, params = _build_audience_where(filters)
        matched_rows = conn.execute(
            f"""
            SELECT c.customer_id, c.customer_name, c.churn_probability,
                   c.monthly_charges, c.contract, c.tenure
            FROM customers c
            WHERE {where_sql}
            ORDER BY c.churn_probability DESC
            """,
            params,
        ).fetchall()

        if not matched_rows:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot activate campaign: 0 customers match the configured audience criteria.",
            )

        member_tuples = []
        for m in matched_rows:
            prob = float(m["churn_probability"])
            member_tuples.append(
                (
                    campaign_id,
                    m["customer_id"],
                    m["customer_name"],
                    round(prob, 4),
                    classify_intelligence_risk(prob),
                    round(float(m["monthly_charges"]), 2) if m["monthly_charges"] is not None else None,
                    m["contract"],
                    m["tenure"],
                    "Targeted",
                    now_iso,
                    now_iso,
                )
            )

        conn.executemany(
            """
            INSERT INTO campaign_members (
                campaign_id, customer_id, customer_name, snapshot_churn_probability,
                snapshot_risk_category, snapshot_monthly_charges, snapshot_contract,
                snapshot_tenure, membership_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            member_tuples,
        )

        new_cost = actual_cost if actual_cost is not None else row["actual_cost"]
        conn.execute(
            """
            UPDATE retention_campaigns
            SET status = 'Active', target_customer_count = ?, actual_cost = ?,
                audience_filters_json = ?, activated_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                len(matched_rows),
                new_cost,
                json.dumps(filters.model_dump()),
                now_iso,
                now_iso,
                campaign_id,
            ),
        )
        conn.execute(
            """
            INSERT INTO campaign_audit_log (
                campaign_id, customer_id, event_type, previous_value, new_value,
                actor_name, actor_role, notes, created_at
            ) VALUES (?, NULL, 'activated', ?, 'Active', ?, ?, ?, ?)
            """,
            (
                campaign_id,
                row["status"],
                actor["full_name"],
                actor["role"],
                f"Activated campaign with immutable snapshot of {len(matched_rows)} customers (manual outreach only).",
                now_iso,
            ),
        )
        updated = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
    return _serialize_campaign(updated)


def get_campaign_audience(campaign_id: int, limit: int = 20, offset: int = 0) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")

    if row["status"] in ("Draft", "Planned"):
        filters = AudienceFilterCriteria(**_safe_json(row["audience_filters_json"], {}))
        return preview_campaign_audience(filters, limit=limit, offset=offset)

    members_res = list_campaign_members(campaign_id, limit=limit, offset=offset)
    return {
        "source": "activated_snapshot",
        "matching_customer_count": members_res["meta"]["total"],
        "items": members_res["items"],
        "meta": members_res["meta"],
    }


def list_campaign_members(
    campaign_id: int,
    status_filter: Optional[str] = None,
    limit: int = 25,
    offset: int = 0,
) -> dict[str, Any]:
    with db_session() as conn:
        exists = conn.execute("SELECT 1 FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")

        clauses = ["campaign_id = ?"]
        params: list[Any] = [campaign_id]
        if status_filter and status_filter.lower() != "all":
            clauses.append("LOWER(membership_status) = LOWER(?)")
            params.append(status_filter.strip())

        where_sql = " AND ".join(clauses)
        total = conn.execute(f"SELECT COUNT(*) FROM campaign_members WHERE {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT * FROM campaign_members
            WHERE {where_sql}
            ORDER BY snapshot_churn_probability DESC, id ASC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

    items = []
    for r in rows:
        item = dict(r)
        item["snapshot_churn_probability_pct"] = round(float(r["snapshot_churn_probability"]) * 100.0, 2)
        items.append(item)

    return {
        "items": items,
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


def update_member_outcome(
    campaign_id: int,
    customer_id: str,
    payload: CampaignMemberOutcomeRequest,
    actor: dict[str, Any],
) -> dict[str, Any]:
    clean_cid = validate_customer_id(customer_id)
    now_iso = datetime.now(timezone.utc).isoformat()

    with db_session() as conn:
        camp = conn.execute("SELECT status FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not camp:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        if camp["status"] in ("Draft", "Planned", "Cancelled"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot record member outcomes while campaign status is '{camp['status']}'.",
            )

        member = conn.execute(
            "SELECT * FROM campaign_members WHERE campaign_id = ? AND customer_id = ?",
            (campaign_id, clean_cid),
        ).fetchone()
        if not member:
            raise HTTPException(
                status_code=404,
                detail=f"Customer {clean_cid} is not a member of campaign {campaign_id}.",
            )

        prev_status = member["membership_status"]
        new_status = payload.membership_status
        contacted_at = member["contacted_at"] or (
            now_iso if new_status in ("Contacted", "Responded", "Retained", "Not Retained") else None
        )
        outcome_at = (
            now_iso
            if new_status in ("Retained", "Not Retained")
            else (None if new_status in ("Targeted", "Excluded") else member["outcome_at"])
        )
        new_cost = payload.intervention_cost if payload.intervention_cost is not None else member["intervention_cost"]
        new_notes = (payload.notes or "").strip() or member["notes"]

        conn.execute(
            """
            UPDATE campaign_members
            SET membership_status = ?, contacted_at = ?, outcome_at = ?,
                intervention_cost = ?, operator_name = ?, notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                new_status,
                contacted_at,
                outcome_at,
                new_cost,
                actor["full_name"],
                new_notes,
                now_iso,
                member["id"],
            ),
        )
        conn.execute(
            """
            INSERT INTO campaign_audit_log (
                campaign_id, customer_id, event_type, previous_value, new_value,
                actor_name, actor_role, notes, created_at
            ) VALUES (?, ?, 'member_outcome_updated', ?, ?, ?, ?, ?, ?)
            """,
            (
                campaign_id,
                clean_cid,
                prev_status,
                new_status,
                actor["full_name"],
                actor["role"],
                new_notes or f"Updated outcome for {clean_cid}: {prev_status} -> {new_status}",
                now_iso,
            ),
        )
        updated = conn.execute("SELECT * FROM campaign_members WHERE id = ?", (member["id"],)).fetchone()

    res = dict(updated)
    res["snapshot_churn_probability_pct"] = round(float(updated["snapshot_churn_probability"]) * 100.0, 2)
    return res


def get_campaign_analytics(campaign_id: int) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM retention_campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Campaign {campaign_id} not found.")
        members = conn.execute(
            "SELECT * FROM campaign_members WHERE campaign_id = ?",
            (campaign_id,),
        ).fetchall()
    return _compute_campaign_analytics_from_rows(row, members)


def get_campaigns_overview() -> dict[str, Any]:
    with db_session() as conn:
        campaigns = conn.execute("SELECT * FROM retention_campaigns ORDER BY id DESC").fetchall()
        members = conn.execute("SELECT * FROM campaign_members").fetchall()

    members_by_camp: dict[int, list[Any]] = {c["id"]: [] for c in campaigns}
    for m in members:
        members_by_camp.setdefault(m["campaign_id"], []).append(m)

    total_campaigns = len(campaigns)
    active_campaigns = sum(1 for c in campaigns if c["status"] == "Active")
    status_counts = {
        s: sum(1 for c in campaigns if c["status"] == s)
        for s in ("Draft", "Planned", "Active", "Paused", "Completed", "Cancelled")
    }

    total_targeted = 0
    confirmed_retained = 0
    total_actual_cost = 0.0
    total_planned_budget = 0.0
    total_est_mrr_at_risk = 0.0
    measurable_roi_count = 0

    outcome_totals = {k: 0 for k in ("Targeted", "Contacted", "Responded", "Retained", "Not Retained", "Excluded")}
    cost_vs_budget = []

    for c in campaigns:
        c_analytics = _compute_campaign_analytics_from_rows(c, members_by_camp.get(c["id"], []))
        perf = c_analytics["performance"]
        fin = c_analytics["financials"]

        total_targeted += perf["total_targeted"]
        confirmed_retained += perf["confirmed_retained"]
        total_est_mrr_at_risk += fin["estimated"]["estimated_monthly_revenue_at_risk"]

        eff_cost = fin["actual"]["effective_total_cost"]
        if eff_cost is not None:
            total_actual_cost += eff_cost
        if c["planned_budget"] is not None:
            total_planned_budget += float(c["planned_budget"])
        if fin["roi"]["calculable"]:
            measurable_roi_count += 1

        for item in c_analytics["outcome_distribution"]:
            outcome_totals[item["name"]] = outcome_totals.get(item["name"], 0) + item["value"]

        cost_vs_budget.append(
            {
                "name": c["campaign_name"][:18],
                "planned_budget": float(c["planned_budget"] or 0.0),
                "actual_cost": float(eff_cost or 0.0),
            }
        )

    return {
        "kpis": {
            "total_campaigns": total_campaigns,
            "active_campaigns": active_campaigns,
            "total_targeted_customers": total_targeted,
            "confirmed_retained_customers": confirmed_retained,
            "total_actual_expenditure": round(total_actual_cost, 2),
            "total_planned_budget": round(total_planned_budget, 2),
            "estimated_revenue_at_risk": round(total_est_mrr_at_risk, 2),
            "campaigns_with_measurable_roi": measurable_roi_count,
        },
        "status_distribution": [{"name": k, "value": v} for k, v in status_counts.items()],
        "outcome_distribution": [{"name": k, "value": v} for k, v in outcome_totals.items()],
        "cost_vs_budget": cost_vs_budget[:8],
    }


def get_campaigns_comparison() -> list[dict[str, Any]]:
    with db_session() as conn:
        campaigns = conn.execute("SELECT * FROM retention_campaigns ORDER BY id DESC").fetchall()
        members = conn.execute("SELECT * FROM campaign_members").fetchall()

    members_by_camp: dict[int, list[Any]] = {c["id"]: [] for c in campaigns}
    for m in members:
        members_by_camp.setdefault(m["campaign_id"], []).append(m)

    comparison = []
    for c in campaigns:
        a = _compute_campaign_analytics_from_rows(c, members_by_camp.get(c["id"], []))
        perf = a["performance"]
        fin = a["financials"]
        comparison.append(
            {
                "campaign_id": c["id"],
                "campaign_name": c["campaign_name"],
                "status": c["status"],
                "strategy_code": c["strategy_code"],
                "targeted_customers": perf["total_targeted"],
                "contact_rate_pct": perf["contact_rate_pct"],
                "response_rate_pct": perf["response_rate_pct"],
                "observed_retention_rate_pct": perf["observed_retention_rate_pct"],
                "actual_cost": fin["actual"]["effective_total_cost"],
                "planned_budget": fin["actual"]["planned_budget"],
                "estimated_mrr_at_risk": fin["estimated"]["estimated_monthly_revenue_at_risk"],
                "retained_associated_mrr": fin["attributed"]["retained_associated_mrr"],
                "estimated_roi_pct": fin["roi"]["estimated_roi_pct"],
                "roi_calculable": fin["roi"]["calculable"],
            }
        )
    return comparison
