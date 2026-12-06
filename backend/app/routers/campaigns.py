"""Retention Campaign Intelligence & ROI Analytics API endpoints."""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Query

from app.auth import get_current_user, require_reviewer
from app.schemas import (
    AudienceFilterCriteria,
    CampaignCreateRequest,
    CampaignMemberOutcomeRequest,
    CampaignStatusUpdateRequest,
    CampaignUpdateRequest,
)
from app.services.campaign_service import (
    activate_campaign,
    create_campaign,
    get_campaign_analytics,
    get_campaign_audience,
    get_campaign_detail,
    get_campaigns_comparison,
    get_campaigns_overview,
    list_campaign_members,
    list_campaigns,
    preview_campaign_audience,
    update_campaign,
    update_campaign_status,
    update_member_outcome,
)

router = APIRouter(prefix="/campaigns", tags=["Campaign Intelligence & ROI"])


@router.get("")
def get_campaigns(
    status: Optional[str] = Query("all"),
    search: Optional[str] = Query(None, max_length=100),
    start_date: Optional[str] = Query(None, max_length=40),
    end_date: Optional[str] = Query(None, max_length=40),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    res = list_campaigns(
        status_filter=status,
        search=search,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
        offset=offset,
    )
    return {"status": "ok", "data": res["items"], "meta": res["meta"]}


@router.post("", status_code=201)
def create_new_campaign(
    payload: CampaignCreateRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": create_campaign(payload, current_user)}


@router.get("/analytics/overview")
def campaigns_overview(_: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"status": "ok", "data": get_campaigns_overview()}


@router.get("/analytics/comparison")
def campaigns_comparison(_: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"status": "ok", "data": get_campaigns_comparison()}


@router.post("/audience/preview")
def preview_standalone_audience(
    filters: AudienceFilterCriteria,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": preview_campaign_audience(filters, limit=limit, offset=offset)}


@router.get("/{campaign_id}")
def get_single_campaign(
    campaign_id: int,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"status": "ok", "data": get_campaign_detail(campaign_id)}


@router.patch("/{campaign_id}")
def edit_campaign(
    campaign_id: int,
    payload: CampaignUpdateRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": update_campaign(campaign_id, payload, current_user)}


@router.patch("/{campaign_id}/status")
def change_campaign_status(
    campaign_id: int,
    payload: CampaignStatusUpdateRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": update_campaign_status(campaign_id, payload, current_user)}


@router.post("/{campaign_id}/audience/preview")
def preview_existing_campaign_audience(
    campaign_id: int,
    filters: Optional[AudienceFilterCriteria] = None,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    detail = get_campaign_detail(campaign_id)
    effective = filters or AudienceFilterCriteria(**(detail.get("audience_filters") or {}))
    return {"status": "ok", "data": preview_campaign_audience(effective, limit=limit, offset=offset)}


@router.get("/{campaign_id}/audience")
def get_existing_campaign_audience(
    campaign_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"status": "ok", "data": get_campaign_audience(campaign_id, limit=limit, offset=offset)}


@router.post("/{campaign_id}/activate")
def activate_existing_campaign(
    campaign_id: int,
    filters: Optional[AudienceFilterCriteria] = None,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": activate_campaign(campaign_id, current_user, filters_override=filters)}


@router.get("/{campaign_id}/members")
def get_campaign_members(
    campaign_id: int,
    status: Optional[str] = Query("all"),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    res = list_campaign_members(campaign_id, status_filter=status, limit=limit, offset=offset)
    return {"status": "ok", "data": res["items"], "meta": res["meta"]}


@router.patch("/{campaign_id}/members/{customer_id}/outcome")
def record_campaign_member_outcome(
    campaign_id: int,
    customer_id: str,
    payload: CampaignMemberOutcomeRequest,
    current_user: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    return {"status": "ok", "data": update_member_outcome(campaign_id, customer_id, payload, current_user)}


@router.get("/{campaign_id}/analytics")
def get_single_campaign_analytics(
    campaign_id: int,
    _: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"status": "ok", "data": get_campaign_analytics(campaign_id)}
