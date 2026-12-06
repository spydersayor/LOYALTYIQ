import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Sparkles,
  X,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import { RiskBadge, StatusBadge } from './RiskBadge';
import ShapChart from './ShapChart';

export default function CustomerDetailModal({
  customerId,
  onClose,
  onAnalysisCompleted,
  onSavedRecommendation,
}) {
  const [detail, setDetail] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setAnalysis(null);
    setMessage('');

    loyaltyApi
      .getCustomerDetail(customerId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [customerId]);

  const handleAnalyze = async (saveRec = false) => {
    setAnalyzing(true);
    setError('');
    setMessage('');
    try {
      const res = await loyaltyApi.analyzeExistingCustomer(customerId, saveRec);
      setAnalysis(res);
      const refreshed = await loyaltyApi.getCustomerDetail(customerId);
      setDetail(refreshed);
      onAnalysisCompleted?.(res);
      if (saveRec && res.saved_action_id) {
        setMessage(`Recommendation queued in Retention Center (#${res.saved_action_id}) for human approval.`);
        onSavedRecommendation?.();
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleQueuePrimary = async () => {
    if (!analysis || !detail) return;
    setSaving(true);
    setError('');
    try {
      const primary = analysis.primary_recommendation;
      const saved = await loyaltyApi.createRetentionAction({
        customer_id: detail.customer.customer_id,
        customer_name: detail.customer.customer_name,
        prediction_id: analysis.prediction_id,
        churn_probability: analysis.churn_probability,
        risk_level: analysis.risk_level,
        prediction_drivers: analysis.top_positive_contributors.map(
          (c) => `${c.label}: ${c.customer_value}`,
        ),
        recommended_action: primary.title,
        strategy_code: primary.strategy_code,
        rationale: primary.summary,
        estimated_monthly_revenue: detail.customer.monthly_charges,
      });
      setMessage(`Saved Action #${saved.id} to Retention Center (Pending human approval).`);
      const refreshed = await loyaltyApi.getCustomerDetail(customerId);
      setDetail(refreshed);
      onSavedRecommendation?.();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const c = detail?.customer;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <div>
            <div className="panel-title">
              {c ? `${c.customer_name} (${c.customer_id})` : `Customer ${customerId}`}
            </div>
            <div className="panel-subtitle">
              Profile telemetry, live SHAP risk breakdown, and prediction history
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        {loading && <div style={{ color: 'var(--text-secondary)', padding: 16 }}>Loading customer profile...</div>}
        {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}
        {message && (
          <div className="success-banner" style={{ marginBottom: 14 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={16} />
              {message}
            </span>
          </div>
        )}

        {c && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                padding: 14,
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <RiskBadge riskLevel={c.risk_level} probabilityPct={c.churn_probability_pct} />
                <span className="badge badge-neutral">{c.prediction_label}</span>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                  Tenure: <strong>{c.tenure} mo</strong> · Monthly: <strong>${Number(c.monthly_charges).toFixed(2)}</strong>
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => handleAnalyze(false)}
                  disabled={analyzing}
                >
                  <Sparkles size={14} />
                  {analyzing ? 'Analyzing...' : 'Run Live SHAP Analysis'}
                </button>
                {analysis && !analysis.saved_action_id && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={handleQueuePrimary}
                    disabled={saving}
                  >
                    <BookmarkPlus size={14} />
                    {saving ? 'Saving...' : 'Queue Retention Action'}
                  </button>
                )}
              </div>
            </div>

            <div className="grid-3">
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                <div>Contract: <strong style={{ color: 'var(--text-primary)' }}>{c.contract}</strong></div>
                <div>Payment: <strong style={{ color: 'var(--text-primary)' }}>{c.payment_method}</strong></div>
                <div>Paperless: <strong style={{ color: 'var(--text-primary)' }}>{c.paperless_billing}</strong></div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                <div>Internet: <strong style={{ color: 'var(--text-primary)' }}>{c.internet_service}</strong></div>
                <div>Online Security: <strong style={{ color: 'var(--text-primary)' }}>{c.online_security}</strong></div>
                <div>Tech Support: <strong style={{ color: 'var(--text-primary)' }}>{c.tech_support}</strong></div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                <div>Partner / Dependents: <strong style={{ color: 'var(--text-primary)' }}>{c.partner} / {c.dependents}</strong></div>
                <div>Senior Citizen: <strong style={{ color: 'var(--text-primary)' }}>{c.senior_citizen ? 'Yes' : 'No'}</strong></div>
                <div>Total Charges: <strong style={{ color: 'var(--text-primary)' }}>${Number(c.total_charges).toFixed(2)}</strong></div>
              </div>
            </div>

            {analysis && (
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 6 }}>
                  Live SHAP Feature Contributions
                </div>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 10 }}>
                  {analysis.explanation_summary}
                </p>
                <ShapChart contributions={analysis.shap_contributions} maxItems={8} height={270} />
                <div
                  style={{
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 6,
                    background: 'var(--accent-primary-muted)',
                    border: '1px solid var(--border-accent)',
                    fontSize: '0.8rem',
                  }}
                >
                  <strong>Recommended Strategy ({analysis.primary_recommendation.strategy_code}):</strong>{' '}
                  {analysis.primary_recommendation.title} — {analysis.primary_recommendation.summary}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 8 }}>
                  {analysis.explanation_disclaimer}
                </div>
              </div>
            )}

            <div>
              <div className="panel-title" style={{ fontSize: '0.9rem', marginBottom: 10 }}>
                <Activity size={15} />
                Prediction History ({detail.prediction_history.length})
              </div>
              {detail.prediction_history.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No saved prediction events yet. Click “Run Live SHAP Analysis” above to generate and record one.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detail.prediction_history.map((h) => (
                    <div
                      key={h.id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ fontSize: '0.81rem' }}>
                        <RiskBadge riskLevel={h.risk_level} probabilityPct={h.churn_probability_pct} />
                        <span style={{ marginLeft: 8, color: 'var(--text-secondary)' }}>
                          {h.top_drivers?.join(' · ')}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Clock size={12} />
                        {new Date(h.created_at).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detail.retention_history.length > 0 && (
              <div>
                <div className="panel-title" style={{ fontSize: '0.9rem', marginBottom: 8 }}>
                  Retention Actions ({detail.retention_history.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detail.retention_history.map((a) => (
                    <div
                      key={a.id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ fontSize: '0.82rem' }}>
                        <strong>{a.recommended_action}</strong>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          Code: {a.strategy_code}
                          {a.reviewer_name ? ` · Reviewed by ${a.reviewer_name}` : ''}
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

