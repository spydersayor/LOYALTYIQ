"""Pydantic schemas for LOYALTYIQ API requests and responses."""

from __future__ import annotations

import math
from typing import Any, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, TypeAdapter, ValidationError, field_validator, model_validator

_EMAIL_ADAPTER = TypeAdapter(EmailStr)


def normalize_and_validate_email(value: str) -> str:
    cleaned = value.strip().lower()
    try:
        validated = _EMAIL_ADAPTER.validate_python(cleaned)
    except ValidationError as exc:
        raise ValueError("Please enter a valid email address.") from exc
    return str(validated).lower()


class CustomerFeatures(BaseModel):
    gender: Literal["Male", "Female"] = "Female"
    senior_citizen: int = Field(0, ge=0, le=1)
    partner: Literal["Yes", "No"] = "No"
    dependents: Literal["Yes", "No"] = "No"
    tenure: int = Field(..., ge=0, le=120, description="Months with company")
    phone_service: Literal["Yes", "No"] = "Yes"
    multiple_lines: Literal["Yes", "No", "No phone service"] = "No"
    internet_service: Literal["Fiber optic", "DSL", "No"] = "Fiber optic"
    online_security: Literal["Yes", "No", "No internet service"] = "No"
    online_backup: Literal["Yes", "No", "No internet service"] = "No"
    device_protection: Literal["Yes", "No", "No internet service"] = "No"
    tech_support: Literal["Yes", "No", "No internet service"] = "No"
    streaming_tv: Literal["Yes", "No", "No internet service"] = "No"
    streaming_movies: Literal["Yes", "No", "No internet service"] = "No"
    contract: Literal["Month-to-month", "One year", "Two year"] = "Month-to-month"
    paperless_billing: Literal["Yes", "No"] = "Yes"
    payment_method: Literal[
        "Electronic check",
        "Mailed check",
        "Bank transfer (automatic)",
        "Credit card (automatic)",
    ] = "Electronic check"
    monthly_charges: float = Field(..., gt=0, le=500.0)
    total_charges: float = Field(..., ge=0, le=50000.0)

    @model_validator(mode="after")
    def normalize_dependent_service_fields(self) -> "CustomerFeatures":
        if self.phone_service == "No":
            self.multiple_lines = "No phone service"
        elif self.multiple_lines == "No phone service":
            self.multiple_lines = "No"

        internet_addons = (
            "online_security",
            "online_backup",
            "device_protection",
            "tech_support",
            "streaming_tv",
            "streaming_movies",
        )
        if self.internet_service == "No":
            for field in internet_addons:
                setattr(self, field, "No internet service")
        else:
            for field in internet_addons:
                if getattr(self, field) == "No internet service":
                    setattr(self, field, "No")
        return self


class AnalyzeRequest(CustomerFeatures):
    customer_id: Optional[str] = Field(None, max_length=64)
    customer_name: Optional[str] = Field(None, max_length=120)
    save_prediction: bool = True
    save_recommendation: bool = False


class ShapFeatureContribution(BaseModel):
    feature: str
    label: str
    customer_value: str
    shap_value: float
    abs_shap_value: float
    direction: Literal["positive", "negative", "neutral"]
    impact_pct: float
    business_explanation: str


class RetentionRecommendation(BaseModel):
    strategy_code: str
    title: str
    priority: Literal["Urgent", "High", "Standard", "Monitor"]
    summary: str
    suggested_steps: list[str]
    target_drivers: list[str]
    estimated_impact: str
    requires_human_approval: bool = True


class AnalyzeResponse(BaseModel):
    prediction_id: Optional[int] = None
    customer_id: Optional[str] = None
    customer_name: Optional[str] = None
    churn_probability: float
    churn_probability_pct: float
    risk_level: Literal["High", "Medium", "Low"]
    prediction_label: Literal["Likely to Churn", "Likely to Retain"]
    monthly_charges: float
    monthly_revenue_at_risk: float
    annual_revenue_at_risk: float
    base_value: float
    shap_contributions: list[ShapFeatureContribution]
    top_positive_contributors: list[ShapFeatureContribution]
    top_negative_contributors: list[ShapFeatureContribution]
    explanation_summary: str
    explanation_disclaimer: str
    recommendations: list[RetentionRecommendation]
    primary_recommendation: RetentionRecommendation
    saved_action_id: Optional[int] = None
    analyzed_at: str


class RetentionActionCreate(BaseModel):
    customer_id: str = Field(..., min_length=2, max_length=64)
    customer_name: str = Field(..., min_length=1, max_length=120)
    churn_probability: float = Field(..., ge=0.0, le=1.0)
    risk_level: Literal["High", "Medium", "Low", "Critical"]
    prediction_drivers: list[str] = Field(default_factory=list)
    recommended_action: str = Field(..., min_length=3, max_length=500)
    strategy_code: str = Field("RET-CUSTOM", max_length=64)
    rationale: Optional[str] = Field(None, max_length=1000)
    supporting_signal: Optional[str] = Field(None, max_length=500)
    recommendation_reason: Optional[str] = Field(None, max_length=500)
    estimated_monthly_revenue: float = Field(0.0, ge=0.0)
    prediction_id: Optional[int] = None


class RetentionDecisionRequest(BaseModel):
    decision: Literal["approved", "rejected", "completed"]
    reviewer_name: Optional[str] = Field(None, max_length=120)
    reviewer_role: Optional[str] = Field(None, max_length=100)
    reviewer_notes: Optional[str] = Field("", max_length=500)

    @model_validator(mode="after")
    def require_rejection_reason(self) -> "RetentionDecisionRequest":
        if self.decision == "rejected" and not (self.reviewer_notes or "").strip():
            raise ValueError("A rejection reason is required when rejecting a retention action.")
        return self


class RetentionAssignRequest(BaseModel):
    reviewer_user_id: int = Field(..., ge=1)


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters long.")
        if not any(ch.isalpha() for ch in v) or not any(ch.isdigit() for ch in v):
            raise ValueError("Password must contain at least one letter and one number.")
        return v

    @model_validator(mode="after")
    def passwords_match(self) -> "RegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("Password and Confirm Password do not match.")
        return self


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    reset_code: str = Field(..., min_length=4, max_length=32)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        if len(v) < 8 or not any(c.isalpha() for c in v) or not any(c.isdigit() for c in v):
            raise ValueError("Password must be at least 8 characters and include a letter and a number.")
        return v

    @model_validator(mode="after")
    def passwords_match(self) -> "ResetPasswordRequest":
        if self.new_password != self.confirm_password:
            raise ValueError("New Password and Confirm Password do not match.")
        return self


class UserRoleUpdateRequest(BaseModel):
    role: Literal["Admin", "Authorized Reviewer"]


class VerifyOtpRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    otp_code: str = Field(..., min_length=6, max_length=6)
    purpose: Literal["register", "login"] = "login"
    remember_me: bool = False

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)

    @field_validator("otp_code")
    @classmethod
    def validate_otp(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned.isdigit() or len(cleaned) != 6:
            raise ValueError("Verification code must be a 6-digit number.")
        return cleaned


class ResendOtpRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    purpose: Literal["register", "login"] = "login"

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return normalize_and_validate_email(v)


class ApiResponse(BaseModel):
    status: str = "ok"
    data: Any
    meta: Optional[dict[str, Any]] = None


SIMULATABLE_FEATURE_TYPES: dict[str, dict[str, Any]] = {
    "senior_citizen": {"type": "boolean", "min": 0, "max": 1, "step": 1},
    "tenure": {"type": "integer", "min": 0, "max": 120, "step": 1},
    "monthly_charges": {"type": "number", "min": 0.01, "max": 500.0, "step": 0.5},
    "total_charges": {"type": "number", "min": 0.0, "max": 50000.0, "step": 10.0},
    "gender": {"type": "categorical", "options": ["Male", "Female"]},
    "partner": {"type": "categorical", "options": ["Yes", "No"]},
    "dependents": {"type": "categorical", "options": ["Yes", "No"]},
    "phone_service": {"type": "categorical", "options": ["Yes", "No"]},
    "multiple_lines": {"type": "categorical", "options": ["Yes", "No", "No phone service"]},
    "internet_service": {"type": "categorical", "options": ["Fiber optic", "DSL", "No"]},
    "online_security": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "online_backup": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "device_protection": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "tech_support": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "streaming_tv": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "streaming_movies": {"type": "categorical", "options": ["Yes", "No", "No internet service"]},
    "contract": {"type": "categorical", "options": ["Month-to-month", "One year", "Two year"]},
    "paperless_billing": {"type": "categorical", "options": ["Yes", "No"]},
    "payment_method": {
        "type": "categorical",
        "options": [
            "Electronic check",
            "Mailed check",
            "Bank transfer (automatic)",
            "Credit card (automatic)",
        ],
    },
}


class SimulateRequest(BaseModel):
    feature_overrides: dict[str, Any] = Field(..., min_length=1, max_length=19)
    include_shap: bool = True

    @field_validator("feature_overrides")
    @classmethod
    def validate_feature_overrides(cls, v: dict[str, Any]) -> dict[str, Any]:
        if not v:
            raise ValueError("At least one feature override must be provided.")
        if len(v) > len(SIMULATABLE_FEATURE_TYPES):
            raise ValueError(f"Too many overrides; at most {len(SIMULATABLE_FEATURE_TYPES)} features are supported.")

        cleaned: dict[str, Any] = {}
        for key, val in v.items():
            if key not in SIMULATABLE_FEATURE_TYPES:
                raise ValueError(f"Unknown or non-editable feature: '{key}'.")
            spec = SIMULATABLE_FEATURE_TYPES[key]
            ftype = spec["type"]

            if ftype in ("integer", "boolean"):
                if isinstance(val, bool):
                    num = int(val)
                elif isinstance(val, (int, float)) and not isinstance(val, bool):
                    if isinstance(val, float) and (not math.isfinite(val) or not val.is_integer()):
                        raise ValueError(f"Feature '{key}' must be a finite integer.")
                    num = int(val)
                else:
                    raise ValueError(f"Feature '{key}' must be an integer.")
                if num < spec["min"] or num > spec["max"]:
                    raise ValueError(f"Feature '{key}' must be between {spec['min']} and {spec['max']}.")
                cleaned[key] = num
            elif ftype == "number":
                if isinstance(val, bool) or not isinstance(val, (int, float)):
                    raise ValueError(f"Feature '{key}' must be a finite number.")
                fval = float(val)
                if not math.isfinite(fval):
                    raise ValueError(f"Feature '{key}' must be a finite number.")
                if fval < spec["min"] or fval > spec["max"]:
                    raise ValueError(f"Feature '{key}' must be between {spec['min']} and {spec['max']}.")
                cleaned[key] = round(fval, 2)
            elif ftype == "categorical":
                if not isinstance(val, str) or val not in spec["options"]:
                    raise ValueError(
                        f"Invalid value for '{key}'. Allowed values: {', '.join(spec['options'])}."
                    )
                cleaned[key] = val

        return cleaned


class CopilotHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class CopilotChatRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=800)
    conversation_history: list[CopilotHistoryTurn] = Field(default_factory=list, max_length=10)
    active_customer_id: Optional[str] = Field(None, max_length=64)
    active_customer_name: Optional[str] = Field(None, max_length=120)
    active_risk_category: Optional[str] = Field(None, max_length=32)

    @field_validator("question")
    @classmethod
    def clean_question(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Please enter a valid business question.")
        return cleaned


CAMPAIGN_STATUS_LITERAL = Literal["Draft", "Planned", "Active", "Paused", "Completed", "Cancelled"]
CAMPAIGN_MEMBER_STATUS_LITERAL = Literal[
    "Targeted",
    "Contacted",
    "Responded",
    "Retained",
    "Not Retained",
    "Excluded",
]


class AudienceFilterCriteria(BaseModel):
    risk_categories: list[Literal["Critical", "High", "Medium", "Low"]] = Field(default_factory=list)
    min_probability: Optional[float] = Field(None, ge=0.0, le=1.0)
    max_probability: Optional[float] = Field(None, ge=0.0, le=1.0)
    min_monthly_charges: Optional[float] = Field(None, ge=0.0, le=500.0)
    max_monthly_charges: Optional[float] = Field(None, ge=0.0, le=500.0)
    min_tenure: Optional[int] = Field(None, ge=0, le=120)
    max_tenure: Optional[int] = Field(None, ge=0, le=120)
    contract: Optional[Literal["Month-to-month", "One year", "Two year"]] = None
    internet_service: Optional[Literal["Fiber optic", "DSL", "No"]] = None
    payment_method: Optional[
        Literal[
            "Electronic check",
            "Mailed check",
            "Bank transfer (automatic)",
            "Credit card (automatic)",
        ]
    ] = None
    retention_status: Optional[Literal["none", "pending", "approved", "rejected", "completed"]] = None


class CampaignCreateRequest(BaseModel):
    campaign_name: str = Field(..., min_length=3, max_length=140)
    description: Optional[str] = Field("", max_length=1000)
    objective: Optional[str] = Field("", max_length=300)
    target_risk_categories: list[Literal["Critical", "High", "Medium", "Low"]] = Field(default_factory=lambda: ["Critical", "High"])
    target_segment: Optional[str] = Field("", max_length=160)
    strategy_code: str = Field("RET-CONTRACT-MIGRATE", min_length=2, max_length=64)
    planned_budget: Optional[float] = Field(None, ge=0.0, le=10_000_000.0)
    actual_cost: Optional[float] = Field(None, ge=0.0, le=10_000_000.0)
    status: Literal["Draft", "Planned"] = "Draft"
    audience_filters: AudienceFilterCriteria = Field(default_factory=AudienceFilterCriteria)
    start_date: Optional[str] = Field(None, max_length=40)
    end_date: Optional[str] = Field(None, max_length=40)


class CampaignUpdateRequest(BaseModel):
    campaign_name: Optional[str] = Field(None, min_length=3, max_length=140)
    description: Optional[str] = Field(None, max_length=1000)
    objective: Optional[str] = Field(None, max_length=300)
    target_risk_categories: Optional[list[Literal["Critical", "High", "Medium", "Low"]]] = None
    target_segment: Optional[str] = Field(None, max_length=160)
    strategy_code: Optional[str] = Field(None, min_length=2, max_length=64)
    planned_budget: Optional[float] = Field(None, ge=0.0, le=10_000_000.0)
    actual_cost: Optional[float] = Field(None, ge=0.0, le=10_000_000.0)
    audience_filters: Optional[AudienceFilterCriteria] = None
    start_date: Optional[str] = Field(None, max_length=40)
    end_date: Optional[str] = Field(None, max_length=40)


class CampaignStatusUpdateRequest(BaseModel):
    status: CAMPAIGN_STATUS_LITERAL
    actual_cost: Optional[float] = Field(None, ge=0.0, le=10_000_000.0)
    notes: Optional[str] = Field("", max_length=500)


class CampaignMemberOutcomeRequest(BaseModel):
    membership_status: CAMPAIGN_MEMBER_STATUS_LITERAL
    intervention_cost: Optional[float] = Field(None, ge=0.0, le=100_000.0)
    notes: Optional[str] = Field("", max_length=500)
