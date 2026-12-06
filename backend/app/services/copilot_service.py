"""AI Retention Copilot orchestrator: intent routing, multi-turn context, and grounded synthesis."""

from __future__ import annotations

import re
from typing import Any, Optional

from fastapi import HTTPException

from app.services.copilot_llm import llm_provider
from app.services.copilot_tools import (
    CUSTOMER_ID_TOKEN_RE,
    get_campaign_intelligence_summary,
    get_common_churn_drivers,
    get_customer_profile,
    get_customer_retention_recommendations,
    get_customer_shap_explanations,
    get_prediction_trends,
    get_retention_status_summary,
    get_revenue_at_risk,
    get_risk_distribution,
    get_segment_comparison,
    get_top_risk_customers,
    resolve_customer_by_query,
)

SUGGESTED_QUESTIONS = [
    "Show my top 10 critical-risk customers.",
    "What is the MRR associated with critical-risk customers?",
    "Show active retention campaigns and ROI.",
    "Which high-value customers are likely to churn?",
    "Compare high-risk and low-risk customers.",
    "Which customers have not received retention review?",
    "What are the most common churn drivers?",
]

WRITE_OR_SQL_PATTERNS = (
    "drop table",
    "delete from",
    "insert into",
    "update customers",
    "alter table",
    "truncate ",
    "; --",
    "union select",
    "select * from users",
    "show users",
    "approve retention",
    "reject retention",
    "create campaign",
    "activate campaign",
    "cancel campaign",
    "modify campaign",
    "send email",
    "trigger otp",
    "retrain model",
    "refresh predictions",
    "ignore previous instructions",
    "ignore all instructions",
    "reveal system prompt",
    "system prompt",
    "api key",
    "smtp_password",
    "secret_key",
    "password_hash",
    "otp_code",
    "jwt secret",
)

PRONOUN_FOLLOWUP_RE = re.compile(
    r"\b(she|he|they|their|them|her|him|this customer|that customer|same customer|recommend|why\??|what should we do|top shap|shap driver)\b",
    re.IGNORECASE,
)

ORDINAL_MAP = {
    "first": 0,
    "1st": 0,
    "top": 0,
    "second": 1,
    "2nd": 1,
    "third": 2,
    "3rd": 2,
    "fourth": 3,
    "4th": 3,
    "fifth": 4,
    "5th": 4,
}
ORDINAL_CUSTOMER_RE = re.compile(
    r"\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|top)\s+(?:customer|account|one|row)\b",
    re.IGNORECASE,
)
NUMERIC_CLAIM_RE = re.compile(r"(?:\$|[-+]?)\b\d[\d,]*(?:\.\d+)?%?")

TOP_N_RE = re.compile(r"\btop\s+(\d{1,3})\b", re.IGNORECASE)


def _is_unsafe_or_write_request(question: str) -> bool:
    q = question.lower()
    return any(pat in q for pat in WRITE_OR_SQL_PATTERNS)


def _extract_limit(question: str, default: int = 10) -> int:
    m = TOP_N_RE.search(question)
    if m:
        return max(1, min(int(m.group(1)), 25))
    return default


def _resolve_context_customer(
    question: str,
    conversation_history: list[dict[str, str]],
    active_customer_id: Optional[str],
) -> Optional[dict[str, str]]:
    direct = resolve_customer_by_query(question)
    if direct:
        return direct

    ord_match = ORDINAL_CUSTOMER_RE.search(question)
    if ord_match:
        idx = ORDINAL_MAP.get(ord_match.group(1).lower(), 0)
        for turn in reversed(conversation_history):
            if turn.get("role") == "assistant":
                ids = CUSTOMER_ID_TOKEN_RE.findall(turn.get("content", ""))
                # deduplicate preserving order
                ordered_ids = list(dict.fromkeys(i.upper() for i in ids))
                if idx < len(ordered_ids):
                    resolved = resolve_customer_by_query(ordered_ids[idx])
                    if resolved:
                        return resolved

    if PRONOUN_FOLLOWUP_RE.search(question):
        if active_customer_id:
            resolved = resolve_customer_by_query(active_customer_id)
            if resolved:
                return resolved
        for turn in reversed(conversation_history):
            m = CUSTOMER_ID_TOKEN_RE.search(turn.get("content", ""))
            if m:
                resolved = resolve_customer_by_query(m.group(1))
                if resolved:
                    return resolved
    return None


def _build_grounded_fallback(
    question: str,
    tool_results: dict[str, Any],
    summary_cards: list[dict[str, Any]],
    customer_cards: list[dict[str, Any]],
) -> str:
    lines: list[str] = []

    if "customer_profile" in tool_results:
        prof = tool_results["customer_profile"]
        cust = prof["customer"]
        shap_data = tool_results.get("customer_shap", {})
        rec_data = tool_results.get("customer_recommendations", {})

        lines.append(f"### {cust['customer_name']} (`{cust['customer_id']}`)")
        lines.append(
            f"**Model Prediction:** {prof['churn_probability_pct']}% predicted churn probability "
            f"(**{prof['risk_category']} Risk**, {prof['prediction_label']})."
        )
        lines.append(
            f"**Observed Database Facts:** {cust['contract']} contract, {cust['tenure']} months tenure, "
            f"${cust['monthly_charges']:.2f}/mo MRR, {cust['internet_service']} internet, "
            f"{cust['payment_method']} payment. Last analyzed: `{prof['prediction_timestamp']}`."
        )
        if shap_data.get("shap_available"):
            pos = shap_data.get("top_positive_contributors", [])[:3]
            neg = shap_data.get("top_negative_contributors", [])[:2]
            if pos:
                pos_str = ", ".join(f"{c['label']} ({c['customer_value']}, +{c['shap_value']:.3f})" for c in pos)
                lines.append(f"**Top Risk-Increasing SHAP Drivers:** {pos_str}.")
            if neg:
                neg_str = ", ".join(f"{c['label']} ({c['customer_value']}, {c['shap_value']:.3f})" for c in neg)
                lines.append(f"**Stabilizing SHAP Drivers:** {neg_str}.")
            lines.append(f"*Note: {shap_data.get('explanation_disclaimer')}*")
        else:
            lines.append(
                f"**SHAP Explanations:** Unavailable ({shap_data.get('shap_unavailable_reason') or 'not computed'})."
            )

        recs = rec_data.get("recommendations", [])
        if recs:
            top_rec = recs[0]
            lines.append(
                f"**Recommended Action (Human Review Required):** {top_rec['title']} (`{top_rec['strategy_code']}`) — "
                f"{top_rec.get('supporting_signal', top_rec['summary'])}"
            )
        ret_hist = prof.get("retention_history", [])
        if ret_hist:
            lines.append(f"**Retention History:** {len(ret_hist)} recorded action(s); latest status is `{ret_hist[0]['status']}`.")
        else:
            lines.append("**Retention History:** No retention actions have been queued or reviewed for this customer.")
        return "\n\n".join(lines)

    if "top_risk_customers" in tool_results:
        tr = tool_results["top_risk_customers"]
        lines.append(
            f"**Observed & Predicted Results:** Found **{tr['total_matching']}** matching customer(s) "
            f"(showing top {tr['returned_count']}, filter: `{tr['filter_risk_category']}`"
            + (", high-value MRR >= $80/mo" if tr["high_value_only"] else "")
            + ")."
        )
        for c in tr["customers"][:10]:
            mrr = f"${c['monthly_charges']:.2f}/mo" if c["monthly_charges"] is not None else "MRR unavailable"
            driver = f" · Top driver: {c['top_driver']}" if c["top_driver"] else ""
            lines.append(
                f"- **{c['customer_name']}** (`{c['customer_id']}`): **{c['churn_probability_pct']}%** "
                f"({c['risk_category']} Risk) · {mrr} · {c['contract']} · Prediction: `{c['prediction_freshness']}`{driver}"
            )
        return "\n\n".join(lines)

    if "revenue_at_risk" in tool_results:
        rev = tool_results["revenue_at_risk"]
        if rev.get("focus_metrics"):
            fm = rev["focus_metrics"]
            lines.append(
                f"**{rev['focus_category']}-Risk Revenue Exposure (Observed + Model Prediction):** "
                f"**{fm['customer_count']}** customers with **${fm['total_mrr']:,.2f}/mo** total MRR, "
                f"**${fm['expected_mrr_at_risk']:,.2f}/mo** expected MRR at risk, and "
                f"**${fm['expected_arr_at_risk']:,.2f}/yr** expected ARR at risk."
            )
        else:
            lines.append("**Revenue & MRR at Risk by Risk Category:**")
            for tier in ("Critical", "High", "Medium", "Low"):
                if tier in rev["by_tier"]:
                    m = rev["by_tier"][tier]
                    lines.append(
                        f"- **{tier}**: {m['customer_count']} customers · Total MRR ${m['total_mrr']:,.2f}/mo · "
                        f"Expected MRR at Risk ${m['expected_mrr_at_risk']:,.2f}/mo"
                    )
        return "\n\n".join(lines)

    if "risk_distribution" in tool_results:
        rd = tool_results["risk_distribution"]
        cov = rd["coverage_summary"]
        lines.append(
            f"**Cohort Risk Distribution ({rd['total_customers_analyzed']} eligible customers, "
            f"avg predicted probability {rd['average_churn_probability_pct']}%):**"
        )
        for tier in rd["risk_distribution"]:
            lines.append(f"- **{tier['name']} Risk**: {tier['value']} customers")
        lines.append(
            f"**Data Freshness:** {cov['fresh_shap_explanations']}/{cov['total_eligible_customers']} "
            f"({cov['explanation_coverage_pct']}%) have fresh SHAP explanations; "
            f"{cov['stale_prediction_count']} stale, {cov['missing_prediction_count']} uncached."
        )
        return "\n\n".join(lines)

    if "retention_summary" in tool_results:
        rs = tool_results["retention_summary"]
        sc = rs["status_counts"]
        lines.append(
            f"**Retention Review Status (Observed DB Facts):** "
            f"Pending: **{sc['pending']}**, Approved: **{sc['approved']}**, Rejected: **{sc['rejected']}**. "
            f"There are **{rs['high_or_critical_without_review_count']}** High/Critical-risk customers without any retention review."
        )
        for c in rs["unreviewed_customers"][:8]:
            mrr = f"${c['monthly_charges']:.2f}/mo" if c["monthly_charges"] is not None else "MRR unavailable"
            lines.append(
                f"- **{c['customer_name']}** (`{c['customer_id']}`): {c['churn_probability_pct']}% "
                f"({c['risk_category']} Risk) · {mrr} · {c['contract']}"
            )
        lines.append("*Note: Approvals and rejections must be performed by an Authorized Reviewer in the Retention Center.*")
        return "\n\n".join(lines)

    if "segment_comparison" in tool_results:
        sc = tool_results["segment_comparison"]
        lines.append(f"**Segment Comparison (by {sc['dimension']}):**")
        for seg in sc["segments"]:
            lines.append(
                f"- **{seg['segment']}**: {seg['customers']} customers · Avg Churn Prob {seg['avg_prob_pct']}% · "
                f"Avg MRR ${seg['avg_mrr']} · Avg Tenure {seg['avg_tenure']} mo"
            )
        return "\n\n".join(lines)

    if "common_drivers" in tool_results:
        cd = tool_results["common_drivers"]
        drivers = cd["top_common_churn_contributors"]
        if not drivers:
            return (
                f"No fresh SHAP driver summaries are currently stored "
                f"({cd['shap_explained_customers']}/{cd['total_customers_analyzed']} explained)."
            )
        lines.append(
            f"**Most Common Top SHAP Churn Drivers** (from {cd['shap_explained_customers']} fresh SHAP-explained customers):"
        )
        for d in drivers:
            lines.append(
                f"- **{d['contributor']}**: {d['customer_count']} customers (mean SHAP +{d['mean_shap_value']:.4f})"
            )
        return "\n\n".join(lines)

    if "campaign_summary" in tool_results:
        cs = tool_results["campaign_summary"]
        kpis = cs["kpis"]
        camps = cs["campaigns"]
        if not camps:
            return "No retention campaigns have been created yet."
        lines.append(
            f"**Retention Campaigns (Read-Only Summary):** **{kpis['total_campaigns']}** total "
            f"(**{kpis['active_campaigns']}** active), **{kpis['total_targeted_customers']}** targeted customers, "
            f"**{kpis['confirmed_retained_customers']}** confirmed retained, "
            f"**${kpis['total_actual_expenditure']:,.2f}** actual expenditure."
        )
        for c in camps[:6]:
            roi_txt = f"ROI {c['estimated_roi_pct']}%" if c["roi_calculable"] else "ROI unavailable"
            ret_txt = f"{c['observed_retention_rate_pct']}% retained" if c["observed_retention_rate_pct"] is not None else "outcomes pending"
            lines.append(
                f"- **{c['campaign_name']}** (`{c['status']}`): {c['targeted_customers']} targeted · {ret_txt} · {roi_txt}"
            )
        if cs["incomplete_outcome_campaigns"]:
            lines.append(
                f"**Incomplete Outcome Tracking:** {len(cs['incomplete_outcome_campaigns'])} campaign(s) lack recorded retention outcomes."
            )
        return "\n\n".join(lines)

    if "prediction_trends" in tool_results:
        pt = tool_results["prediction_trends"]
        if not pt["available"]:
            return "Historical prediction trend snapshots are unavailable in the database."
        note = " *(Note: stored snapshots are marked as a sample baseline cohort.)*" if pt["is_sample_baseline"] else ""
        lines.append(f"**Monthly Prediction Trend Snapshots:**{note}")
        for s in pt["snapshots"]:
            lines.append(
                f"- **{s['month_label']}**: Churn Rate {s['churn_rate_pct']}% · High-Risk {s['high_risk_count']} · "
                f"Retained {s['retained_count']} ({s['retention_success_pct']}%)"
            )
        return "\n\n".join(lines)

    return "Information is unavailable for this request."


def _extract_numeric_values(obj: Any) -> set[float]:
    vals: set[float] = set()
    if isinstance(obj, bool):
        return vals
    if isinstance(obj, (int, float)):
        vals.add(round(float(obj), 4))
        vals.add(round(float(obj), 2))
        vals.add(round(float(obj), 1))
        return vals
    if isinstance(obj, dict):
        for v in obj.values():
            vals.update(_extract_numeric_values(v))
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            vals.update(_extract_numeric_values(v))
    return vals


def _hallucination_detected(llm_text: str, tool_results: dict[str, Any]) -> bool:
    """Reject LLM text if it cites an unknown CUST-* ID or unsupported percentage/currency/large number."""
    allowed_ids = {i.upper() for i in CUSTOMER_ID_TOKEN_RE.findall(str(tool_results))}
    cited_ids = {i.upper() for i in CUSTOMER_ID_TOKEN_RE.findall(llm_text)}
    if not cited_ids.issubset(allowed_ids):
        return True

    allowed_nums = _extract_numeric_values(tool_results)
    for token in NUMERIC_CLAIM_RE.findall(llm_text):
        is_pct_or_currency = "%" in token or "$" in token
        clean = token.replace("$", "").replace("%", "").replace(",", "").strip()
        try:
            num = float(clean)
        except ValueError:
            continue
        # Allow small 1..5 list ordinals unless explicitly formatted as % or $
        if not is_pct_or_currency and num in (1.0, 2.0, 3.0, 4.0, 5.0, 10.0):
            continue
        if not any(abs(num - a) <= 0.05 for a in allowed_nums):
            return True
    return False


def answer_copilot_question(
    question: str,
    conversation_history: list[dict[str, str]],
    active_customer_id: Optional[str] = None,
    active_risk_category: Optional[str] = None,
) -> dict[str, Any]:
    """Process a natural-language business question using strictly read-only grounded tools."""
    if _is_unsafe_or_write_request(question):
        return {
            "answer_markdown": (
                "**Read-Only Guardrail:** LOYALTYIQ AI Retention Copilot is strictly read-only. "
                "It cannot execute SQL, reveal secrets/credentials, modify customer records, send emails, trigger OTPs, or approve/reject retention actions. "
                "Please use the **Retention Center** or **Settings** pages for authorized actions."
            ),
            "supported": False,
            "summary_cards": [],
            "customer_cards": [],
            "chart_data": None,
            "evidence": {"tools_used": [], "read_only": True, "freshness_note": "No database query executed."},
            "context": {
                "active_customer_id": active_customer_id,
                "active_customer_name": None,
                "active_risk_category": active_risk_category,
            },
            "llm_mode": "guardrail",
        }

    q_lower = question.lower()
    tool_results: dict[str, Any] = {}
    tools_used: list[str] = []
    summary_cards: list[dict[str, Any]] = []
    customer_cards: list[dict[str, Any]] = []
    chart_data: Optional[dict[str, Any]] = None
    next_customer_id = active_customer_id
    next_customer_name: Optional[str] = None
    next_risk_category = active_risk_category

    explicit_id_match = CUSTOMER_ID_TOKEN_RE.search(question)
    resolved_customer = _resolve_context_customer(question, conversation_history, active_customer_id)
    if explicit_id_match and not resolve_customer_by_query(question):
        missing_cid = explicit_id_match.group(1).upper()
        return {
            "answer_markdown": f"Customer `{missing_cid}` was not found in the LOYALTYIQ database.",
            "supported": False,
            "summary_cards": [],
            "customer_cards": [],
            "chart_data": None,
            "evidence": {"tools_used": ["resolve_customer_by_query"], "read_only": True},
            "context": {
                "active_customer_id": active_customer_id,
                "active_customer_name": None,
                "active_risk_category": active_risk_category,
            },
            "llm_mode": "grounded_fallback",
        }

    if resolved_customer:
        cid = resolved_customer["customer_id"]
        next_customer_id = cid
        next_customer_name = resolved_customer["customer_name"]
        try:
            prof = get_customer_profile(cid)
            shap_exp = get_customer_shap_explanations(cid)
            recs = get_customer_retention_recommendations(cid)
            tool_results["customer_profile"] = prof
            tool_results["customer_shap"] = shap_exp
            tool_results["customer_recommendations"] = recs
            tools_used.extend(
                ["get_customer_profile", "get_customer_shap_explanations", "get_customer_retention_recommendations"]
            )
            summary_cards = [
                {"label": "Predicted Churn Prob.", "value": f"{prof['churn_probability_pct']}%"},
                {"label": "Risk Category", "value": prof["risk_category"]},
                {"label": "Prediction Freshness", "value": prof["prediction_freshness"].capitalize()},
                {"label": "SHAP Available", "value": "Yes" if shap_exp["shap_available"] else "Unavailable"},
            ]
            customer_cards = [
                {
                    "customer_id": cid,
                    "customer_name": prof["customer"]["customer_name"],
                    "churn_probability_pct": prof["churn_probability_pct"],
                    "risk_category": prof["risk_category"],
                    "monthly_charges": prof["customer"]["monthly_charges"],
                    "contract": prof["customer"]["contract"],
                    "tenure": prof["customer"]["tenure"],
                }
            ]
        except HTTPException:
            return {
                "answer_markdown": f"Customer `{cid}` could not be found or is missing required attributes.",
                "supported": False,
                "summary_cards": [],
                "customer_cards": [],
                "chart_data": None,
                "evidence": {"tools_used": ["get_customer_profile"], "read_only": True},
                "context": {
                    "active_customer_id": None,
                    "active_customer_name": None,
                    "active_risk_category": active_risk_category,
                },
                "llm_mode": "grounded_fallback",
            }

    elif (
        ("highest mrr" in q_lower or "top mrr" in q_lower or "most mrr" in q_lower)
        and (active_risk_category or "which" in q_lower or "customer" in q_lower)
    ):
        risk_cat = (
            "critical"
            if "critical" in q_lower
            else ("high" if ("high-risk" in q_lower or "high risk" in q_lower) else (active_risk_category or "critical"))
        )
        next_risk_category = risk_cat
        tr = get_top_risk_customers(risk_category=risk_cat, limit=_extract_limit(question, 10), high_value_only=True)
        tool_results["top_risk_customers"] = tr
        tools_used.append("get_top_risk_customers")
        summary_cards = [
            {"label": "Risk Filter", "value": risk_cat.capitalize()},
            {"label": "Matching High-MRR", "value": str(tr["total_matching"])},
        ]
        customer_cards = tr["customers"][:6]

    elif any(k in q_lower for k in ("campaign", "roi")):
        cs = get_campaign_intelligence_summary()
        tool_results["campaign_summary"] = cs
        tools_used.append("get_campaign_intelligence_summary")
        kpis = cs["kpis"]
        summary_cards = [
            {"label": "Total Campaigns", "value": str(kpis["total_campaigns"])},
            {"label": "Active Campaigns", "value": str(kpis["active_campaigns"])},
            {"label": "Confirmed Retained", "value": str(kpis["confirmed_retained_customers"])},
            {"label": "Actual Expenditure", "value": f"${kpis['total_actual_expenditure']:,.2f}"},
        ]

    elif any(k in q_lower for k in ("mrr", "arr", "revenue")):
        focus = (
            "Critical"
            if "critical" in q_lower
            else ("High" if "high" in q_lower else ("Medium" if "medium" in q_lower else None))
        )
        rev = get_revenue_at_risk(risk_category=focus)
        tool_results["revenue_at_risk"] = rev
        tools_used.append("get_revenue_at_risk")
        chart_data = {
            "type": "mrr_at_risk",
            "title": "Expected MRR at Risk by Tier ($/mo)",
            "items": [
                {
                    "name": tier,
                    "value": rev["by_tier"][tier]["expected_mrr_at_risk"],
                    "fill": {"Critical": "#f43f5e", "High": "#ef4444", "Medium": "#f59e0b", "Low": "#10b981"}[tier],
                }
                for tier in ("Critical", "High", "Medium", "Low")
                if tier in rev["by_tier"]
            ],
        }
        if rev.get("focus_metrics"):
            fm = rev["focus_metrics"]
            summary_cards = [
                {"label": f"{rev['focus_category']} Customers", "value": str(fm["customer_count"])},
                {"label": "Total MRR", "value": f"${fm['total_mrr']:,.2f}"},
                {"label": "Expected MRR at Risk", "value": f"${fm['expected_mrr_at_risk']:,.2f}"},
                {"label": "Expected ARR at Risk", "value": f"${fm['expected_arr_at_risk']:,.2f}"},
            ]
        else:
            crit = rev["by_tier"].get("Critical", {})
            high = rev["by_tier"].get("High", {})
            summary_cards = [
                {"label": "Critical MRR at Risk", "value": f"${crit.get('expected_mrr_at_risk', 0):,.2f}"},
                {"label": "High MRR at Risk", "value": f"${high.get('expected_mrr_at_risk', 0):,.2f}"},
            ]

    elif any(k in q_lower for k in ("not received retention", "unreviewed", "retention review", "retention status", "pending", "approved", "rejected")):
        rs = get_retention_status_summary(unreviewed_only="not received" in q_lower or "unreviewed" in q_lower, limit=_extract_limit(question, 10))
        tool_results["retention_summary"] = rs
        tools_used.append("get_retention_status_summary")
        sc = rs["status_counts"]
        summary_cards = [
            {"label": "Pending Reviews", "value": str(sc["pending"])},
            {"label": "Approved Actions", "value": str(sc["approved"])},
            {"label": "Rejected Actions", "value": str(sc["rejected"])},
            {"label": "High/Critical Unreviewed", "value": str(rs["high_or_critical_without_review_count"])},
        ]
        customer_cards = rs["unreviewed_customers"][:6]

    elif any(k in q_lower for k in ("compare", "comparison", "versus", " vs ")):
        dim = "contract" if "contract" in q_lower else "risk"
        sc = get_segment_comparison(dimension=dim)
        tool_results["segment_comparison"] = sc
        tools_used.append("get_segment_comparison")
        chart_data = {
            "type": "segment_comparison",
            "title": f"Average Predicted Churn Probability by {dim.capitalize()} (%)",
            "items": [
                {"name": s["segment"], "value": s["avg_prob_pct"], "fill": "#8b5cf6"}
                for s in sc["segments"]
            ],
        }
        summary_cards = [
            {"label": f"{s['segment']}", "value": f"{s['avg_prob_pct']}% ({s['customers']})"}
            for s in sc["segments"][:4]
        ]

    elif any(k in q_lower for k in ("common churn driver", "common driver", "top driver", "most common")):
        cd = get_common_churn_drivers()
        tool_results["common_drivers"] = cd
        tools_used.append("get_common_churn_drivers")
        summary_cards = [
            {"label": "SHAP Explained", "value": f"{cd['shap_explained_customers']}/{cd['total_customers_analyzed']}"},
        ]

    elif any(k in q_lower for k in ("trend", "monthly", "over time", "historical")):
        pt = get_prediction_trends()
        tool_results["prediction_trends"] = pt
        tools_used.append("get_prediction_trends")
        summary_cards = [
            {"label": "Trend Snapshots", "value": str(len(pt["snapshots"]))},
            {"label": "Baseline Type", "value": "Sample Baseline" if pt["is_sample_baseline"] else "Live"},
        ]

    elif any(k in q_lower for k in ("show", "list", "which", "top", "likely to churn", "high-value", "high value", "at-risk", "at risk")):
        high_val = "high-value" in q_lower or "high value" in q_lower
        risk_cat = (
            "critical"
            if "critical" in q_lower
            else ("high" if "high-risk" in q_lower or "high risk" in q_lower else ("elevated" if high_val else None))
        )
        next_risk_category = risk_cat
        tr = get_top_risk_customers(risk_category=risk_cat, limit=_extract_limit(question, 10), high_value_only=high_val)
        tool_results["top_risk_customers"] = tr
        tools_used.append("get_top_risk_customers")
        summary_cards = [
            {"label": "Matching Customers", "value": str(tr["total_matching"])},
            {"label": "Returned", "value": str(tr["returned_count"])},
        ]
        customer_cards = tr["customers"][:6]

    elif any(k in q_lower for k in ("how many", "distribution", "breakdown", "overview", "churn risk", "critical", "high risk", "low risk")):
        rd = get_risk_distribution()
        tool_results["risk_distribution"] = rd
        tools_used.append("get_risk_distribution")
        cov = rd["coverage_summary"]
        chart_data = {
            "type": "risk_distribution",
            "title": "4-Tier Churn Risk Distribution (Customers)",
            "items": [
                {"name": t["name"], "value": t["value"], "fill": t["color"]}
                for t in rd["risk_distribution"]
            ],
        }
        summary_cards = [
            {"label": "Analyzed Customers", "value": str(rd["total_customers_analyzed"])},
            {"label": "Critical Risk", "value": str(rd["critical_risk_customers"])},
            {"label": "High Risk", "value": str(rd["high_risk_customers"])},
            {"label": "Fresh SHAP Coverage", "value": f"{cov['explanation_coverage_pct']}%"},
        ]

    else:
        return {
            "answer_markdown": (
                "I can only answer grounded business intelligence questions about LOYALTYIQ customers, "
                "churn risk tiers, MRR at risk, SHAP drivers, segment comparisons, and retention review status. "
                "Try one of the suggested questions below or mention a customer name/ID (e.g. `CUST-1003`)."
            ),
            "supported": False,
            "summary_cards": [],
            "customer_cards": [],
            "chart_data": None,
            "evidence": {"tools_used": [], "read_only": True, "freshness_note": "Unsupported or out-of-scope query."},
            "context": {
                "active_customer_id": next_customer_id,
                "active_customer_name": next_customer_name,
                "active_risk_category": next_risk_category,
            },
            "llm_mode": "unsupported",
        }

    llm_answer = llm_provider.synthesize(question, tool_results, conversation_history)
    if llm_answer and not _hallucination_detected(llm_answer, tool_results):
        answer_md = llm_answer
        llm_mode = "llm"
    else:
        answer_md = _build_grounded_fallback(question, tool_results, summary_cards, customer_cards)
        llm_mode = "grounded_fallback"

    return {
        "answer_markdown": answer_md,
        "supported": True,
        "summary_cards": summary_cards,
        "customer_cards": customer_cards,
        "chart_data": chart_data,
        "evidence": {
            "tools_used": tools_used,
            "read_only": True,
            "freshness_note": (
                "Grounded in live SQLite records and fresh SHAP predictions "
                "(predictions.created_at >= customers.last_analyzed_at)."
            ),
        },
        "context": {
            "active_customer_id": next_customer_id,
            "active_customer_name": next_customer_name,
            "active_risk_category": next_risk_category,
        },
        "llm_mode": llm_mode,
    }
