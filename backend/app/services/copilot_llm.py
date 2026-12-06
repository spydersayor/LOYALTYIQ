"""Server-side LLM provider abstraction with strict grounding and deterministic fallback."""

from __future__ import annotations

import json
import logging
from typing import Any, Optional

import httpx

from app import config

logger = logging.getLogger("loyaltyiq.copilot.llm")

GROUNDED_SYSTEM_PROMPT = (
    "You are LOYALTYIQ AI Retention Copilot, an enterprise customer retention intelligence assistant. "
    "You MUST answer ONLY using the exact JSON data provided in `tool_results`. "
    "NEVER invent customer names, IDs, probabilities, MRR figures, SHAP values, or historical trends. "
    "If a field is null or missing in `tool_results`, explicitly state that it is unavailable. "
    "Clearly distinguish: (1) Observed Database Facts, (2) Model Predictions, (3) AI Interpretation, and (4) Recommendations (human-reviewed). "
    "Never claim causality from SHAP contributions. Never claim to execute writes, emails, or retention approvals."
)


class LLMProvider:
    """Server-side OpenAI-compatible chat completion client with timeout and safe fallback."""

    def is_configured(self) -> bool:
        return bool(config.LLM_API_KEY and config.LLM_BASE_URL and config.LLM_MODEL)

    def synthesize(
        self,
        question: str,
        tool_results: dict[str, Any],
        conversation_history: list[dict[str, str]],
    ) -> Optional[str]:
        if not self.is_configured():
            return None

        # Minimize external data: send only compact grounded tool results and recent turns
        recent_turns = conversation_history[-4:]
        messages: list[dict[str, str]] = [{"role": "system", "content": GROUNDED_SYSTEM_PROMPT}]
        for turn in recent_turns:
            messages.append({"role": turn["role"], "content": turn["content"][:500]})

        user_payload = (
            f"User Question: {question}\n\n"
            f"Trusted Backend Tool Results (JSON):\n{json.dumps(tool_results, default=str)[:6000]}"
        )
        messages.append({"role": "user", "content": user_payload})

        url = f"{config.LLM_BASE_URL}/chat/completions"
        headers = {
            "Authorization": f"Bearer {config.LLM_API_KEY}",
            "Content-Type": "application/json",
        }
        body = {
            "model": config.LLM_MODEL,
            "messages": messages,
            "temperature": 0.1,
            "max_tokens": 700,
        }

        try:
            with httpx.Client(timeout=config.LLM_TIMEOUT_SECONDS) as client:
                resp = client.post(url, headers=headers, json=body)
            if resp.status_code == 429:
                logger.warning("Copilot LLM rate-limited (429); using grounded fallback.")
                return None
            if resp.status_code >= 400:
                logger.warning("Copilot LLM HTTP %s; using grounded fallback.", resp.status_code)
                return None
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            if isinstance(content, str) and content.strip():
                return content.strip()
            return None
        except httpx.TimeoutException:
            logger.warning("Copilot LLM request timed out after %ss; using grounded fallback.", config.LLM_TIMEOUT_SECONDS)
            return None
        except Exception as exc:
            logger.warning("Copilot LLM unavailable (%s); using grounded fallback.", type(exc).__name__)
            return None


llm_provider = LLMProvider()
