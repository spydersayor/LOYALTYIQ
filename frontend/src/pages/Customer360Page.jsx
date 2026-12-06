import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bot,
  BrainCircuit,
  Clock,
  DollarSign,
  Info,
  Lightbulb,
  ShieldCheck,
  Sliders,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import ShapChart from '../components/ShapChart';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';

export default function Customer360Page({
  customerId,
  onBack,
  onOpenSimulator,
  onOpenRetentionCenter,
  onOpenExplainableAI,
  onAskCopilot,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadProfile = useCallback(async () => {
    if (!customerId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await loyaltyApi.getCustomer360(customerId);
      setData(res);
    } catch (err) {
      setError(extractErrorMessage(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  if (!customerId) {
    return (
      <div className="panel" style={{ padding: 32, textAlign: 'center' }}>
        <p style={{ color: 'var(--text-muted)' }}>No customer ID selected for Customer 360.</p>
        {onBack && (
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={onBack}>
            <ArrowLeft size={14} />
            Back
          </button>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="panel" style={{ padding: 28 }}>
        <div className="skeleton-line" style={{ width: '35%', height: 22, marginBottom: 16 }} />
        <div className="skeleton-line" style={{ width: '80%', marginBottom: 10 }} />
        <div className="skeleton-line" style={{ width: '65%', marginBottom: 10 }} />
        <div className="skeleton-line" style={{ width: '72%' }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel" style={{ padding: 24 }}>
        <div className="error-banner" style={{ marginBottom: 14 }}>
          <span>{error}</span>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {onBack && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
              <ArrowLeft size={14} />
              Back
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={loadProfile}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const ov = data.customer_overview;
  const churn = data.churn_intelligence;
  const rev = data.revenue_intelligence;
  const ret = data.retention_intelligence;
  const timeline = data.activity_timeline || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header & Contextual Actions */}
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {onBack && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
              <ArrowLeft size={14} />
              Back
            </button>
          )}
          <div>
            <h1 className="page-title">
              Customer 360: {ov.customer_name} <span className="mono" style={{ fontSize: '0.85em', color: 'var(--accent-primary)' }}>({ov.customer_id})</span>
            </h1>
            <p className="page-subtitle">
              Unified profile combining subscription attributes, churn intelligence, SHAP explanations, revenue exposure, and retention history.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenSimulator?.(ov.customer_id)}>
            <Sliders size={14} />
            What-If Simulator
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAskCopilot?.(ov.customer_id, ov.customer_name)}>
            <Bot size={14} />
            Ask Copilot
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenExplainableAI?.()}>
            <BrainCircuit size={14} />
            Explainable AI
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenRetentionCenter?.()}>
            <ShieldCheck size={14} />
            Retention Center
          </button>
        </div>
      </div>

      {/* Top KPI Summary Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <Activity size={14} color="var(--accent-primary)" />
            <span>Predicted Churn Probability</span>
          </div>
          <div className="kpi-value">
            {churn.churn_probability_pct !== null ? `${churn.churn_probability_pct}%` : 'Unavailable'}
          </div>
          <div className="kpi-sub">
            {churn.risk_category ? (
              <RiskBadge riskLevel={churn.risk_category} />
            ) : (
              'No risk tier'
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <DollarSign size={14} color="var(--accent-secondary)" />
            <span>Monthly Recurring Revenue</span>
          </div>
          <div className="kpi-value">
            {rev.monthly_recurring_revenue !== null ? `$${rev.monthly_recurring_revenue.toFixed(2)}` : '—'}
          </div>
          <div className="kpi-sub">
            {rev.revenue_contribution_pct !== null
              ? `${rev.revenue_contribution_pct}% of cohort MRR`
              : 'Contribution unavailable'}
          </div>
        </div>

        <div className="kpi-card" title={rev.estimate_disclaimer}>
          <div className="kpi-label">
            <DollarSign size={14} color="#f43f5e" />
            <span>Est. MRR / ARR at Risk</span>
          </div>
          <div className="kpi-value" style={{ color: '#fda4af' }}>
            {rev.estimated_monthly_revenue_at_risk !== null
              ? `$${rev.estimated_monthly_revenue_at_risk.toFixed(2)}`
              : '—'}
          </div>
          <div className="kpi-sub">
            {rev.estimated_annual_revenue_at_risk !== null
              ? `Est. ARR at risk: $${rev.estimated_annual_revenue_at_risk.toLocaleString()}`
              : 'Estimate unavailable'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <Clock size={14} color="#34d399" />
            <span>Prediction Freshness</span>
          </div>
          <div className="kpi-value" style={{ fontSize: '1.3rem', textTransform: 'capitalize' }}>
            {churn.prediction_freshness}
          </div>
          <div className="kpi-sub">
            {churn.last_analyzed_at
              ? `Last analyzed: ${new Date(churn.last_analyzed_at).toLocaleDateString()}`
              : 'Never analyzed'}
          </div>
        </div>
      </div>

      {/* Customer Overview & Subscription Details */}
      <div className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <User size={17} color="var(--accent-primary)" />
            Customer Overview &amp; Subscription Details
          </div>
          <span className="badge" style={{ background: 'var(--bg-input)', color: 'var(--text-muted)' }}>
            {ov.contact_info_note}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, fontSize: '0.84rem' }}>
          {[
            ['Tenure', `${ov.tenure} months`],
            ['Contract Type', ov.contract],
            ['Total Charges', ov.total_charges !== null ? `$${ov.total_charges.toFixed(2)}` : '—'],
            ['Payment Method', ov.payment_method],
            ['Paperless Billing', ov.paperless_billing],
            ['Internet Service', ov.internet_service],
            ['Phone / Multi-Line', `${ov.phone_service} / ${ov.multiple_lines}`],
            ['Online Security / Backup', `${ov.online_security} / ${ov.online_backup}`],
            ['Tech Support / Protection', `${ov.tech_support} / ${ov.device_protection}`],
            ['Streaming TV / Movies', `${ov.streaming_tv} / ${ov.streaming_movies}`],
            ['Partner / Dependents', `${ov.partner} / ${ov.dependents}`],
            ['Senior Citizen', ov.senior_citizen ? 'Yes' : 'No'],
          ].map(([label, val]) => (
            <div
              key={label}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{label}</div>
              <div style={{ fontWeight: 600, marginTop: 2 }}>{val}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Churn Intelligence & SHAP */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <BrainCircuit size={17} color="var(--accent-primary)" />
              Churn Intelligence &amp; SHAP Contributions
            </div>
            <div className="panel-subtitle">
              {churn.explanation_summary || 'Read-only view of stored churn prediction and SHAP attributions.'}
            </div>
          </div>
        </div>

        {!churn.shap_available ? (
          <div className="notice-banner">
            <Info size={16} style={{ flexShrink: 0 }} />
            <span>
              <strong>SHAP Explanation Unavailable:</strong> {churn.shap_unavailable_reason}
            </span>
          </div>
        ) : (
          <div className="grid-2">
            <div>
              <ShapChart contributions={churn.shap_contributions} maxItems={10} height={330} />
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>
                {churn.explanation_disclaimer}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.86rem', color: 'var(--risk-high)', marginBottom: 8 }}>
                  <TrendingUp size={15} />
                  Top Risk-Increasing Contributors
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {churn.top_positive_contributors.map((c) => (
                    <div
                      key={c.feature}
                      style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span>{c.label}: {c.customer_value}</span>
                        <span className="mono" style={{ color: 'var(--risk-high)' }}>+{c.shap_value.toFixed(4)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.86rem', color: '#34d399', marginBottom: 8 }}>
                  <TrendingDown size={15} />
                  Top Stabilizing Contributors
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {churn.top_negative_contributors.map((c) => (
                    <div
                      key={c.feature}
                      style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span>{c.label}: {c.customer_value}</span>
                        <span className="mono" style={{ color: '#34d399' }}>{c.shap_value.toFixed(4)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Retention Intelligence & Chronological Activity Timeline */}
      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <Lightbulb size={17} color="var(--accent-primary)" />
              Retention Intelligence
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                AI Recommendations ({ret.recommendations.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {ret.recommendations.map((rec) => (
                  <div
                    key={rec.strategy_code}
                    style={{ padding: 12, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-accent)', fontSize: '0.8rem' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span className="mono" style={{ color: 'var(--accent-primary)' }}>{rec.strategy_code}</span>
                      <span className="badge badge-medium">{rec.priority}</span>
                    </div>
                    <div style={{ fontWeight: 700 }}>{rec.title}</div>
                    {rec.supporting_signal && (
                      <div style={{ color: '#c4b5fd', marginTop: 4 }}>Signal: {rec.supporting_signal}</div>
                    )}
                    {rec.reason && (
                      <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>Reason: {rec.reason}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                Recorded Retention Actions ({ret.actions.length})
              </div>
              {ret.actions.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No retention actions recorded for this customer.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ret.actions.map((a) => (
                    <div
                      key={a.id}
                      style={{ padding: 10, borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{a.recommended_action}</div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          Reviewer: {a.reviewer_name || a.assigned_reviewer_name || 'Unassigned'}
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                Campaign Participation ({(data.campaign_participation || []).length})
              </div>
              {(data.campaign_participation || []).length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Customer has not been targeted in any retention campaign.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {data.campaign_participation.map((cm) => (
                    <div
                      key={`${cm.campaign_id}-${cm.membership_status}`}
                      style={{ padding: 10, borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{cm.campaign_name}</div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          Campaign: {cm.campaign_status} · Strategy: {cm.strategy_code}
                        </div>
                      </div>
                      <span className="badge badge-medium">{cm.membership_status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <Clock size={17} color="var(--accent-secondary)" />
              Chronological Activity Timeline ({timeline.length})
            </div>
          </div>

          {timeline.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              No historical events recorded for this customer.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 460, overflowY: 'auto' }}>
              {timeline.map((ev, idx) => (
                <div
                  key={`${ev.event_type}-${ev.timestamp}-${idx}`}
                  style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, gap: 8 }}>
                    <span>{ev.title}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                      {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '—'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 3 }}>{ev.detail}</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem', marginTop: 2 }}>Actor: {ev.actor}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
