import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  DollarSign,
  Info,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import { RiskBadge } from '../components/RiskBadge';
import ShapChart from '../components/ShapChart';

const HIDDEN_DEFAULTS = {
  gender: 'Female',
  senior_citizen: 0,
  partner: 'No',
  dependents: 'No',
  online_backup: 'No',
  device_protection: 'No',
  streaming_tv: 'No',
  streaming_movies: 'No',
};

const DEFAULT_FORM = {
  customer_name: '',
  customer_id: '',
  tenure: 4,
  phone_service: 'Yes',
  multiple_lines: 'No',
  internet_service: 'Fiber optic',
  online_security: 'No',
  contract: 'Month-to-month',
  paperless_billing: 'Yes',
  payment_method: 'Electronic check',
  tech_support: 'No',
  monthly_charges: 94.5,
  total_charges: 378.0,
  ...HIDDEN_DEFAULTS,
};

const PRESETS = {
  high: {
    ...DEFAULT_FORM,
    customer_id: '',
    customer_name: 'Maya Thornton (High-Risk Profile)',
    tenure: 2,
    phone_service: 'Yes',
    multiple_lines: 'No',
    internet_service: 'Fiber optic',
    online_security: 'No',
    contract: 'Month-to-month',
    paperless_billing: 'Yes',
    payment_method: 'Electronic check',
    tech_support: 'No',
    monthly_charges: 98.4,
    total_charges: 196.8,
  },
  medium: {
    ...DEFAULT_FORM,
    customer_id: '',
    customer_name: 'Noah Alvarez (Medium-Risk Profile)',
    tenure: 18,
    phone_service: 'Yes',
    multiple_lines: 'No',
    internet_service: 'DSL',
    online_security: 'Yes',
    contract: 'Month-to-month',
    paperless_billing: 'Yes',
    payment_method: 'Mailed check',
    tech_support: 'No',
    monthly_charges: 62.5,
    total_charges: 1125.0,
  },
  low: {
    ...DEFAULT_FORM,
    customer_id: '',
    customer_name: 'Sophia Patel (Low-Risk Profile)',
    tenure: 58,
    phone_service: 'Yes',
    multiple_lines: 'Yes',
    internet_service: 'DSL',
    online_security: 'Yes',
    contract: 'Two year',
    paperless_billing: 'No',
    payment_method: 'Credit card (automatic)',
    tech_support: 'Yes',
    monthly_charges: 59.0,
    total_charges: 3422.0,
  },
};

function syncDependentFeatures(next, prev) {
  if (next.phone_service === 'No') {
    next.multiple_lines = 'No phone service';
  } else if (next.phone_service === 'Yes' && prev?.multiple_lines === 'No phone service') {
    next.multiple_lines = 'No';
  }

  if (next.internet_service === 'No') {
    next.online_security = 'No internet service';
    next.online_backup = 'No internet service';
    next.device_protection = 'No internet service';
    next.tech_support = 'No internet service';
    next.streaming_tv = 'No internet service';
    next.streaming_movies = 'No internet service';
  } else if (prev?.internet_service === 'No') {
    next.online_security = 'No';
    next.online_backup = 'No';
    next.device_protection = 'No';
    next.tech_support = 'No';
    next.streaming_tv = 'No';
    next.streaming_movies = 'No';
  }
  return next;
}

export default function PredictionsPage({
  prefillCustomer,
  latestAnalysis,
  onAnalysisResult,
  onSavedRecommendation,
  onOpenExplainableAI,
  onOpenRetentionCenter,
}) {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [result, setResult] = useState(latestAnalysis || null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (prefillCustomer) {
      const merged = {
        customer_id: prefillCustomer.customer_id || '',
        customer_name: prefillCustomer.customer_name || '',
        tenure: Number(prefillCustomer.tenure ?? 1),
        phone_service: prefillCustomer.phone_service || 'Yes',
        multiple_lines: prefillCustomer.multiple_lines || 'No',
        internet_service: prefillCustomer.internet_service || 'Fiber optic',
        online_security: prefillCustomer.online_security || 'No',
        contract: prefillCustomer.contract || 'Month-to-month',
        paperless_billing: prefillCustomer.paperless_billing || 'Yes',
        payment_method: prefillCustomer.payment_method || 'Electronic check',
        tech_support: prefillCustomer.tech_support || 'No',
        monthly_charges: Number(prefillCustomer.monthly_charges ?? 70),
        total_charges: Number(prefillCustomer.total_charges ?? 70),
        // Preserve hidden model attributes if prefilled from existing customer record
        gender: prefillCustomer.gender || HIDDEN_DEFAULTS.gender,
        senior_citizen: Number(prefillCustomer.senior_citizen ?? HIDDEN_DEFAULTS.senior_citizen),
        partner: prefillCustomer.partner || HIDDEN_DEFAULTS.partner,
        dependents: prefillCustomer.dependents || HIDDEN_DEFAULTS.dependents,
        online_backup: prefillCustomer.online_backup || HIDDEN_DEFAULTS.online_backup,
        device_protection: prefillCustomer.device_protection || HIDDEN_DEFAULTS.device_protection,
        streaming_tv: prefillCustomer.streaming_tv || HIDDEN_DEFAULTS.streaming_tv,
        streaming_movies: prefillCustomer.streaming_movies || HIDDEN_DEFAULTS.streaming_movies,
      };
      setForm(syncDependentFeatures(merged, merged));
    }
  }, [prefillCustomer]);

  const updateField = (key, value) => {
    setForm((prev) => syncDependentFeatures({ ...prev, [key]: value }, prev));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSavedNotice('');
    try {
      const normalized = syncDependentFeatures({ ...form }, form);
      const payload = {
        ...normalized,
        customer_id: normalized.customer_id?.trim() || null,
        customer_name: normalized.customer_name?.trim() || null,
        senior_citizen: Number(normalized.senior_citizen),
        tenure: Number(normalized.tenure),
        monthly_charges: Number(normalized.monthly_charges),
        total_charges: Number(normalized.total_charges),
        save_prediction: true,
        save_recommendation: false,
      };
      const res = await loyaltyApi.analyzeCustomer(payload);
      setResult(res);
      onAnalysisResult?.(res);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveRecommendation = async (rec) => {
    if (!result) return;
    setSavingId(rec.strategy_code);
    setError('');
    setSavedNotice('');
    try {
      const saved = await loyaltyApi.createRetentionAction({
        customer_id: result.customer_id || `PRED-${result.prediction_id || Date.now()}`,
        customer_name: result.customer_name || form.customer_name || 'Analyzed Prospect',
        prediction_id: result.prediction_id,
        churn_probability: result.churn_probability,
        risk_level: result.risk_level,
        prediction_drivers: result.top_positive_contributors.map(
          (c) => `${c.label}: ${c.customer_value}`,
        ),
        recommended_action: rec.title,
        strategy_code: rec.strategy_code,
        rationale: rec.summary,
        estimated_monthly_revenue: Number(form.monthly_charges),
      });
      setSavedNotice(
        `Saved Action #${saved.id} ("${rec.title}") to Retention Center with status Pending Review.`,
      );
      onSavedRecommendation?.();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingId(null);
    }
  };

  const noInternet = form.internet_service === 'No';
  const monthlyAtRisk =
    result?.monthly_revenue_at_risk ??
    (result ? Number((Number(form.monthly_charges) * result.churn_probability).toFixed(2)) : 0);
  const annualAtRisk =
    result?.annual_revenue_at_risk ??
    (result ? Number((Number(form.monthly_charges) * 12 * result.churn_probability).toFixed(2)) : 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Churn Prediction</h1>
          <p className="page-subtitle">
            Score customer churn probability with XGBoost, inspect SHAP feature explanations, quantify revenue at risk, and queue retention strategies.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setForm(PRESETS.high)}>
            Load High-Risk Sample
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setForm(PRESETS.medium)}>
            Load Medium-Risk Sample
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setForm(PRESETS.low)}>
            Load Low-Risk Sample
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setForm(DEFAULT_FORM);
              setSavedNotice('');
              setError('');
            }}
          >
            <RotateCcw size={13} />
            Reset
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {savedNotice && (
        <div className="success-banner">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            {savedNotice}
          </span>
          <button className="btn btn-secondary btn-sm" onClick={onOpenRetentionCenter}>
            Open Retention Center
          </button>
        </div>
      )}

      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">Customer Profile Parameters</div>
            <div className="panel-subtitle">
              Streamlined 13-field intake · Hidden demographic &amp; secondary add-on fields are automatically mapped to valid defaults for the 19-feature XGBoost model
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pred-name">Customer Name</label>
              <input
                id="pred-name"
                className="input"
                type="text"
                placeholder="e.g. Jordan Mercer"
                value={form.customer_name}
                onChange={(e) => updateField('customer_name', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pred-id">Customer ID</label>
              <input
                id="pred-id"
                className="input"
                type="text"
                placeholder="e.g. CUST-1001"
                value={form.customer_id}
                onChange={(e) => updateField('customer_id', e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pred-tenure">Tenure (Months)</label>
              <input
                id="pred-tenure"
                className="input"
                type="number"
                min={0}
                max={120}
                required
                value={form.tenure}
                onChange={(e) => updateField('tenure', Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label htmlFor="pred-phone">Phone Service</label>
              <select
                id="pred-phone"
                className="select"
                value={form.phone_service}
                onChange={(e) => updateField('phone_service', e.target.value)}
              >
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-lines">Multiple Lines</label>
              <select
                id="pred-lines"
                className="select"
                value={form.multiple_lines}
                disabled={form.phone_service === 'No'}
                onChange={(e) => updateField('multiple_lines', e.target.value)}
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
                <option value="No phone service">No phone service</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-internet">Internet Service</label>
              <select
                id="pred-internet"
                className="select"
                value={form.internet_service}
                onChange={(e) => updateField('internet_service', e.target.value)}
              >
                <option value="Fiber optic">Fiber optic</option>
                <option value="DSL">DSL</option>
                <option value="No">No</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="pred-security">Online Security</label>
              <select
                id="pred-security"
                className="select"
                value={form.online_security}
                disabled={noInternet}
                onChange={(e) => updateField('online_security', e.target.value)}
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
                <option value="No internet service">No internet service</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-contract">Contract</label>
              <select
                id="pred-contract"
                className="select"
                value={form.contract}
                onChange={(e) => updateField('contract', e.target.value)}
              >
                <option value="Month-to-month">Month-to-month</option>
                <option value="One year">One year</option>
                <option value="Two year">Two year</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-paperless">Paperless Billing</label>
              <select
                id="pred-paperless"
                className="select"
                value={form.paperless_billing}
                onChange={(e) => updateField('paperless_billing', e.target.value)}
              >
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="pred-payment">Payment Method</label>
              <select
                id="pred-payment"
                className="select"
                value={form.payment_method}
                onChange={(e) => updateField('payment_method', e.target.value)}
              >
                <option value="Electronic check">Electronic check</option>
                <option value="Mailed check">Mailed check</option>
                <option value="Bank transfer (automatic)">Bank transfer (automatic)</option>
                <option value="Credit card (automatic)">Credit card (automatic)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-tech">Tech Support</label>
              <select
                id="pred-tech"
                className="select"
                value={form.tech_support}
                disabled={noInternet}
                onChange={(e) => updateField('tech_support', e.target.value)}
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
                <option value="No internet service">No internet service</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pred-monthly">Monthly Charges ($)</label>
              <input
                id="pred-monthly"
                className="input"
                type="number"
                step="0.01"
                min={1}
                max={500}
                required
                value={form.monthly_charges}
                onChange={(e) => updateField('monthly_charges', Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label htmlFor="pred-total">Total Charges ($)</label>
              <input
                id="pred-total"
                className="input"
                type="number"
                step="0.01"
                min={0}
                max={50000}
                required
                value={form.total_charges}
                onChange={(e) => updateField('total_charges', Number(e.target.value))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn btn-primary" type="submit" disabled={loading}>
              <Sparkles size={16} />
              {loading ? 'Running XGBoost + SHAP...' : 'Predict Churn & Explain'}
            </button>
          </div>
        </form>
      </div>

      {result && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Prediction Result</div>
                <div className="panel-subtitle">
                  {result.customer_name || 'Analyzed Profile'} · Prediction ID #{result.prediction_id}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <RiskBadge riskLevel={result.risk_level} probabilityPct={result.churn_probability_pct} />
                <button className="btn btn-secondary btn-sm" onClick={onOpenExplainableAI}>
                  View Full XAI Breakdown
                </button>
              </div>
            </div>

            <div className="kpi-grid">
              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Churn Probability</div>
                <div style={{ fontSize: '2rem', fontWeight: 800, marginTop: 4 }}>
                  {result.churn_probability_pct}%
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 4 }}>
                  XGBoost prediction score
                </div>
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Risk Classification</div>
                <div style={{ marginTop: 8 }}>
                  <RiskBadge riskLevel={result.risk_level} />
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-primary)', marginTop: 8, fontWeight: 600 }}>
                  {result.prediction_label}
                </div>
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--risk-medium)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <DollarSign size={14} />
                  Revenue at Risk
                </div>
                <div style={{ fontSize: '1.65rem', fontWeight: 800, marginTop: 4 }}>
                  ${Number(annualAtRisk).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}> /yr</span>
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 4 }}>
                  ${Number(monthlyAtRisk).toFixed(2)}/mo expected ({Number(result.monthly_charges ?? form.monthly_charges).toFixed(2)} MRR × {result.churn_probability_pct}%)
                </div>
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--risk-low)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <TrendingDown size={15} />
                  Protective Drivers
                </div>
                <ul style={{ marginTop: 8, paddingLeft: 16, fontSize: '0.78rem', lineHeight: 1.5 }}>
                  {result.top_negative_contributors.slice(0, 3).map((c) => (
                    <li key={c.feature}>
                      <strong>{c.label}</strong> ({c.customer_value})
                    </li>
                  ))}
                  {result.top_negative_contributors.length === 0 && (
                    <li style={{ color: 'var(--text-muted)' }}>No strong stabilizing drivers.</li>
                  )}
                </ul>
              </div>
            </div>

            <div
              style={{
                marginTop: 18,
                padding: 16,
                borderRadius: 12,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--risk-high)', display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                <TrendingUp size={16} />
                Main Reasons for Churn (Model Risk Contributors)
              </div>
              {result.top_positive_contributors.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No strong upward churn risk contributors identified for this customer profile.
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {result.top_positive_contributors.slice(0, 4).map((c) => (
                    <div
                      key={c.feature}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 12,
                        fontSize: '0.82rem',
                        paddingBottom: 6,
                        borderBottom: '1px solid rgba(148,163,184,0.08)',
                      }}
                    >
                      <span>{c.business_explanation}</span>
                      <span className="mono" style={{ color: 'var(--risk-high)', whiteSpace: 'nowrap' }}>
                        +{c.shap_value.toFixed(3)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ marginTop: 18 }}>
              <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}>
                SHAP Feature Contribution Explanation
              </div>
              <p style={{ fontSize: '0.81rem', color: 'var(--text-secondary)', marginBottom: 10 }}>
                {result.explanation_summary}
              </p>
              <ShapChart contributions={result.shap_contributions} maxItems={10} height={310} />
            </div>

            <div className="notice-banner" style={{ marginTop: 12 }}>
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{result.explanation_disclaimer}</span>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  <ShieldAlert size={17} color="var(--accent-primary)" />
                  Personalized Retention Recommendations
                </div>
                <div className="panel-subtitle">
                  Save any recommendation to the Retention Center for authorized human reviewer approval (nothing is auto-sent).
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {result.recommendations.map((rec) => (
                <div
                  key={rec.strategy_code}
                  style={{
                    padding: 16,
                    borderRadius: 12,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 260 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="badge badge-neutral mono">{rec.strategy_code}</span>
                      <span
                        className={`badge ${
                          rec.priority === 'Urgent'
                            ? 'badge-high'
                            : rec.priority === 'High'
                              ? 'badge-medium'
                              : 'badge-low'
                        }`}
                      >
                        {rec.priority} Priority
                      </span>
                      <strong style={{ fontSize: '0.94rem' }}>{rec.title}</strong>
                    </div>
                    <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.5 }}>
                      {rec.summary}
                    </p>
                    <ul style={{ marginTop: 8, paddingLeft: 18, fontSize: '0.79rem', color: 'var(--text-secondary)' }}>
                      {rec.suggested_steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>

                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => handleSaveRecommendation(rec)}
                    disabled={savingId === rec.strategy_code}
                  >
                    <BookmarkPlus size={14} />
                    {savingId === rec.strategy_code ? 'Saving...' : 'Save to Retention Center'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
