"""AI Churn Intelligence API endpoints."""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Query

from app.auth import get_current_user, require_admin
from app.schemas import SimulateRequest
from app.services.intelligence_service import (
    get_contributor_customers,
    get_customer_360_profile,
    get_customer_explanations,
    get_customer_intelligence_detail,
    get_customer_recommendations,
    get_feature_schema,
    get_intelligence_overview,
    get_priority_queue,
    list_intelligence_customers,
    refresh_missing_and_stale_predictions,
    simulate_customer_churn,
)

router = APIRouter(prefix="/intelligence", tags=["AI Churn Intelligence"])


@router.get("/overview")
def intelligence_overview(_: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Return business-level churn intelligence KPIs, 4-tier distribution, and top contributors."""
    return {"status": "ok", "data": get_intelligence_overview()}


@router.get("/priority-queue")
def intelligence_priority_queue(
    limit: int = Query(10, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return paginated priority queue ranked by churn risk, MRR, retention history, and SHAP drivers."""
    res = get_priority_queue(limit=limit, offset=offset)
    return {"status": "ok", "data": res["items"], "meta": res["meta"]}


@router.get("/contributors/customers")
def intelligence_contributor_customers(
    contributor: str = Query(..., min_length=3, max_length=120),
    limit: int = Query(10, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return eligible cohort customers matching a selected churn contributor condition."""
    res = get_contributor_customers(contributor=contributor, limit=limit, offset=offset)
    return {"status": "ok", "data": res, "meta": res["meta"]}


@router.get("/customers")
def intelligence_customers(
    search: Optional[str] = Query(None, max_length=100),
    risk_category: Optional[str] = Query("all", max_length=20),
    sort_by: str = Query("churn_probability", max_length=40),
    sort_dir: str = Query("desc", max_length=10),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return paginated, filtered, sorted customer-level churn intelligence."""
    res = list_intelligence_customers(
        search=search,
        risk_category=risk_category,
        sort_by=sort_by,
        sort_dir=sort_dir,
        limit=limit,
        offset=offset,
    )
    return {"status": "ok", "data": res["items"], "meta": res["meta"]}


@router.get("/customers/{customer_id}")
def intelligence_customer_detail(
    customer_id: str,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return full AI Churn Intelligence profile for a single customer."""
    return {"status": "ok", "data": get_customer_intelligence_detail(customer_id)}


@router.get("/customers/{customer_id}/explanations")
def intelligence_customer_explanations(
    customer_id: str,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return SHAP feature explanations for a single customer."""
    return {"status": "ok", "data": get_customer_explanations(customer_id)}


@router.get("/customers/{customer_id}/recommendations")
def intelligence_customer_recommendations(
    customer_id: str,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return personalized deterministic retention recommendations for a single customer."""
    return {"status": "ok", "data": get_customer_recommendations(customer_id)}


@router.get("/customers/{customer_id}/360")
def intelligence_customer_360(
    customer_id: str,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return unified read-only Customer 360 profile."""
    return {"status": "ok", "data": get_customer_360_profile(customer_id)}


@router.post("/refresh-predictions")
def intelligence_refresh_predictions(
    batch_size: int = Query(50, ge=1, le=200),
    max_customers: Optional[int] = Query(None, ge=1, le=1000),
    dry_run: bool = Query(False),
    _: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    """Admin-only idempotent batch refresh for missing and stale SHAP prediction records."""
    res = refresh_missing_and_stale_predictions(
        batch_size=batch_size,
        max_customers=max_customers,
        dry_run=dry_run,
    )
    return {"status": "ok", "data": res}


@router.get("/feature-schema")
def intelligence_feature_schema(
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return metadata for all 19 editable model features."""
    return {"status": "ok", "data": get_feature_schema()}


@router.post("/customers/{customer_id}/simulate")
def intelligence_simulate_customer(
    customer_id: str,
    payload: SimulateRequest,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Run an in-memory, non-mutating what-if churn simulation for an existing customer."""
    res = simulate_customer_churn(
        customer_id=customer_id,
        feature_overrides=payload.feature_overrides,
        include_shap=payload.include_shap,
    )
    return {"status": "ok", "data": res}
