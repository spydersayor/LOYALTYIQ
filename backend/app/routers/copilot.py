"""Read-only AI Retention Copilot API endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.auth import require_reviewer
from app.schemas import CopilotChatRequest
from app.services.copilot_service import SUGGESTED_QUESTIONS, answer_copilot_question

router = APIRouter(prefix="/copilot", tags=["AI Retention Copilot"])


@router.get("/suggestions")
def copilot_suggestions(_: dict[str, Any] = Depends(require_reviewer)) -> dict[str, Any]:
    """Return suggested business intelligence questions for the Copilot."""
    return {"status": "ok", "data": SUGGESTED_QUESTIONS}


@router.post("/chat")
def copilot_chat(
    payload: CopilotChatRequest,
    _: dict[str, Any] = Depends(require_reviewer),
) -> dict[str, Any]:
    """Answer a natural-language business question using strictly read-only grounded tools."""
    history = [{"role": t.role, "content": t.content} for t in payload.conversation_history]
    res = answer_copilot_question(
        question=payload.question,
        conversation_history=history,
        active_customer_id=payload.active_customer_id,
        active_risk_category=payload.active_risk_category,
    )
    return {"status": "ok", "data": res}
