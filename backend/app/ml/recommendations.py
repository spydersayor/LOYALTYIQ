"""Personalized, human-reviewed retention strategy recommendations."""

from __future__ import annotations

from typing import Any


def generate_recommendations(
    features: dict[str, Any],
    churn_probability: float,
    risk_level: str,
    top_positive_contributors: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Generate actionable, deterministic retention recommendations grounded in observed customer signals."""
    driver_features = {c["feature"] for c in top_positive_contributors if isinstance(c, dict)}
    driver_labels = [
        f"{c['label']}: {c['customer_value']}"
        for c in top_positive_contributors[:3]
        if isinstance(c, dict)
    ]
    recs: list[dict[str, Any]] = []

    contract = str(features.get("contract") or "").strip()
    payment = str(features.get("payment_method") or "").strip()
    internet = str(features.get("internet_service") or "").strip()
    online_sec = str(features.get("online_security") or "").strip()
    tech_sup = str(features.get("tech_support") or "").strip()

    raw_tenure = features.get("tenure")
    raw_monthly = features.get("monthly_charges")
    tenure = int(raw_tenure) if raw_tenure is not None else None
    monthly = float(raw_monthly) if raw_monthly is not None else None

    elevated_risk = risk_level in ("Critical", "High", "Medium")
    high_or_crit = risk_level in ("Critical", "High")

    #Insufficient core data check -> explicit generic fallback
    if not contract and not internet and not payment and tenure is None:
        return [
            {
                "strategy_code": "RET-GENERIC-FALLBACK",
                "title": "Standard Account Review (Generic Fallback)",
                "priority": "Standard",
                "supporting_signal": "Insufficient customer feature data available for personalized targeting.",
                "reason": "Core contract, service, and tenure attributes are missing; returning a generic review task without inventing personalization.",
                "summary": (
                    "Insufficient customer attributes were available to personalize retention outreach. "
                    "Route to an Authorized Reviewer to inspect account records before taking action."
                ),
                "suggested_steps": [
                    "Verify missing customer contract, tenure, and billing attributes.",
                    "Confirm account status before queuing any retention outreach.",
                ],
                "target_drivers": driver_labels or [f"Predicted Risk: {risk_level}"],
                "estimated_impact": "Ensures safe human review when feature data is incomplete",
                "requires_human_approval": True,
            }
        ]

    if tenure is not None and tenure <= 6 and high_or_crit:
        mrr_text = f"${monthly:.2f}/mo" if monthly is not None else "unavailable MRR"
        signal = f"Tenure: {tenure} months · Monthly Charges: {mrr_text} · Predicted Risk: {risk_level}"
        recs.append(
            {
                "strategy_code": "RET-EARLY-TENURE-ONBOARDING",
                "title": "Early-Tenure Account Check-In & Onboarding Review",
                "priority": "Urgent",
                "supporting_signal": signal,
                "reason": (
                    f"Customer is in the first {tenure} months of tenure with {risk_level.lower()} predicted churn risk "
                    f"({round(churn_probability * 100, 1)}%)."
                ),
                "summary": (
                    f"Early-tenure account ({tenure} months, {mrr_text}) shows {risk_level.lower()} churn likelihood. "
                    "Recommend human Customer Success outreach to verify onboarding and service satisfaction."
                ),
                "suggested_steps": [
                    "Review initial service activation and any open support tickets.",
                    "Confirm billing and plan expectations with the customer.",
                    "Await Retention Center reviewer approval before outreach.",
                ],
                "target_drivers": driver_labels or [f"Tenure: {tenure} months"],
                "estimated_impact": "Targets early-lifecycle churn risk",
                "requires_human_approval": True,
            }
        )

    if contract == "Month-to-month" and (elevated_risk or "contract" in driver_features):
        signal = f"Contract Type: Month-to-month · Predicted Probability: {round(churn_probability * 100, 1)}%"
        recs.append(
            {
                "strategy_code": "RET-CONTRACT-MIGRATE",
                "title": "Evaluate Annual Contract Upgrade Options",
                "priority": "Urgent" if high_or_crit else "High",
                "supporting_signal": signal,
                "reason": "Month-to-month contract status combined with elevated predicted churn probability.",
                "summary": (
                    "Customer is on a month-to-month agreement with elevated predicted churn likelihood. "
                    "Recommend Authorized Reviewer evaluation of eligible multi-month or annual plan options."
                ),
                "suggested_steps": [
                    "Account specialist reviews recent billing and usage history.",
                    "Identify eligible 1-year or 2-year contract options for reviewer approval.",
                    "Await human reviewer approval before scheduling customer outreach.",
                ],
                "target_drivers": driver_labels or ["Contract Type: Month-to-month"],
                "estimated_impact": "Reduces flexible-term contract churn exposure",
                "requires_human_approval": True,
            }
        )

    if internet == "Fiber optic" and (online_sec == "No" or tech_sup == "No"):
        missing_addons = [
            name
            for name, val in (("Online Security", online_sec), ("Tech Support", tech_sup))
            if val == "No"
        ]
        signal = f"Internet Service: Fiber optic · Missing Add-ons: {', '.join(missing_addons)}"
        recs.append(
            {
                "strategy_code": "RET-VALUE-BUNDLE",
                "title": "Review Security & Tech Support Coverage Gaps",
                "priority": "High" if high_or_crit else "Standard",
                "supporting_signal": signal,
                "reason": f"Fiber optic subscriber currently has {', '.join(missing_addons)} set to No.",
                "summary": (
                    f"Fiber optic subscriber lacks {' and '.join(missing_addons)}. "
                    "Recommend reviewing eligible support and security add-on options with the customer."
                ),
                "suggested_steps": [
                    "Verify eligible security and tech-support add-on options for this account.",
                    "Prepare a service coverage summary for Retention Center review.",
                ],
                "target_drivers": [
                    f"Internet Service: {internet}",
                    f"Online Security: {online_sec}",
                    f"Tech Support: {tech_sup}",
                ],
                "estimated_impact": "Addresses service-support coverage gaps",
                "requires_human_approval": True,
            }
        )

    if payment == "Electronic check" and elevated_risk:
        signal = f"Payment Method: Electronic check · Predicted Risk: {risk_level}"
        recs.append(
            {
                "strategy_code": "RET-AUTOPAY-ENROLL",
                "title": "Billing Friction Check & Auto-Pay Migration Review",
                "priority": "High" if high_or_crit else "Standard",
                "supporting_signal": signal,
                "reason": "Electronic check payment method is active alongside elevated predicted churn risk.",
                "summary": (
                    "Customer pays via Electronic check with elevated churn likelihood. "
                    "Recommend reviewing billing history and presenting automatic payment options upon approval."
                ),
                "suggested_steps": [
                    "Check account for past failed payments or invoice friction.",
                    "Prepare automatic payment enrollment guidance for reviewer approval.",
                ],
                "target_drivers": ["Payment Method: Electronic check"],
                "estimated_impact": "Reduces payment-method friction",
                "requires_human_approval": True,
            }
        )

    if monthly is not None and monthly >= 85.0 and high_or_crit:
        tenure_text = f"{tenure} mo" if tenure is not None else "unknown tenure"
        signal = f"Monthly Charges: ${monthly:.2f}/mo · Tenure: {tenure_text}"
        recs.append(
            {
                "strategy_code": "RET-HIGH-MRR-PROTECT",
                "title": "High-MRR Plan-Fit & Retention Review",
                "priority": "Urgent" if risk_level == "Critical" else "High",
                "supporting_signal": signal,
                "reason": f"High monthly spend (${monthly:.2f}/mo) paired with {risk_level.lower()} churn probability.",
                "summary": (
                    f"Account carries ${monthly:.2f}/mo in recurring charges with {risk_level.lower()} churn risk. "
                    "Prioritize human review of plan utilization and service fit."
                ),
                "suggested_steps": [
                    "Audit active add-ons against customer utilization.",
                    "Prepare a plan-fit review for Retention Center sign-off.",
                ],
                "target_drivers": [f"Monthly Charges: ${monthly:.2f}"],
                "estimated_impact": "Protects high-MRR at-risk revenue",
                "requires_human_approval": True,
            }
        )

    if not recs:
        recs.append(
            {
                "strategy_code": "RET-GENERIC-FALLBACK",
                "title": "Periodic Account Health Check (Generic Fallback)",
                "priority": "Monitor" if risk_level == "Low" else "Standard",
                "supporting_signal": f"Predicted Risk: {risk_level} ({round(churn_probability * 100, 1)}%)",
                "reason": "No high-risk contract, payment, add-on, or early-tenure trigger matched; using standard fallback.",
                "summary": (
                    "Customer does not match specific high-risk intervention triggers. "
                    "Queue a standard periodic account health check for human reviewer sign-off."
                ),
                "suggested_steps": [
                    "Confirm zero open support tickets.",
                    "Log periodic account check-in if approved by reviewer.",
                ],
                "target_drivers": driver_labels or [f"Risk Level: {risk_level}"],
                "estimated_impact": "Maintains routine account oversight without over-intervening",
                "requires_human_approval": True,
            }
        )

    return recs
