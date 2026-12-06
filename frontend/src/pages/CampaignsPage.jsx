import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  DollarSign,
  Eye,
  Info,
  PauseCircle,
  Play,
  Plus,
  ShieldAlert,
  Target,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CHART_AXIS_PROPS,
  CHART_COLORS,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_STYLE,
} from '../utils/chartTheme';
import { extractErrorMessage, loyaltyApi } from '../services/api';

const CAMPAIGN_STATUS_COLORS = {
  Draft: { bg: 'rgba(255, 255, 255, 0.06)', color: 'var(--text-secondary)', border: 'var(--border-default)' },
  Planned: { bg: 'rgba(92, 156, 230, 0.13)', color: '#8DBAF0', border: 'rgba(92, 156, 230, 0.3)' },
  Active: { bg: 'var(--risk-low-bg)', color: '#7AC4AA', border: 'var(--risk-low-border)' },
  Paused: { bg: 'var(--risk-medium-bg)', color: '#E3BD80', border: 'var(--risk-medium-border)' },
  Completed: { bg: 'var(--accent-primary-muted)', color: 'var(--accent-primary)', border: 'var(--border-accent)' },
  Cancelled: { bg: 'var(--risk-high-bg)', color: '#E4A2A2', border: 'var(--risk-high-border)' },
};

function CampaignStatusBadge({ status }) {
  const s = CAMPAIGN_STATUS_COLORS[status] || CAMPAIGN_STATUS_COLORS.Draft;
  return (
    <span className="badge" style={{ background: s.bg, color: s.color, borderColor: s.border }}>
      {status}
    </span>
  );
}

const DEFAULT_FILTERS = {
  risk_categories: ['Critical', 'High'],
  contract: '',
  internet_service: '',
  payment_method: '',
  min_monthly_charges: '',
  min_tenure: '',
  retention_status: '',
};

export default function CampaignsPage({ initialStrategyCode = '', onOpenCustomer360 }) {
  const [overview, setOverview] = useState(null);
  const [comparison, setComparison] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Create / Edit Form
  const [showBuilder, setShowBuilder] = useState(Boolean(initialStrategyCode));
  const [editingId, setEditingId] = useState(null);
  const [campName, setCampName] = useState('');
  const [campObjective, setCampObjective] = useState('');
  const [campStrategy, setCampStrategy] = useState(initialStrategyCode || 'RET-CONTRACT-MIGRATE');
  const [campBudget, setCampBudget] = useState('');
  const [campStart, setCampStart] = useState('');
  const [campEnd, setCampEnd] = useState('');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Selected Campaign Detail & Members
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [members, setMembers] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Outcome Edit Modal / Inline
  const [outcomeTarget, setOutcomeTarget] = useState(null);
  const [outcomeStatus, setOutcomeStatus] = useState('Contacted');
  const [outcomeCost, setOutcomeCost] = useState('');
  const [outcomeNotes, setOutcomeNotes] = useState('');

  useEffect(() => {
    if (initialStrategyCode) {
      setShowBuilder(true);
      setCampStrategy(initialStrategyCode);
    }
  }, [initialStrategyCode]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, cmpRes, listRes] = await Promise.all([
        loyaltyApi.getCampaignsOverview(),
        loyaltyApi.getCampaignsComparison(),
        loyaltyApi.getCampaigns({ status: statusFilter, search: search.trim() || undefined, limit: 50 }),
      ]);
      setOverview(ovRes);
      setComparison(cmpRes || []);
      const rows = listRes.data || [];
      setCampaigns(rows);
      if (rows.length > 0 && !selectedId) {
        setSelectedId(rows[0].id);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, selectedId]);

  const loadDetail = useCallback(async (cid) => {
    if (!cid) return;
    setDetailLoading(true);
    try {
      const [dRes, aRes, mRes] = await Promise.all([
        loyaltyApi.getCampaignDetail(cid),
        loyaltyApi.getCampaignAnalytics(cid),
        loyaltyApi.getCampaignMembers(cid, { limit: 25 }),
      ]);
      setDetail(dRes);
      setAnalytics(aRes);
      setMembers(mRes.data || []);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadAll, 150);
    return () => clearTimeout(timer);
  }, [loadAll]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  const cleanFilterPayload = () => ({
    risk_categories: filters.risk_categories,
    contract: filters.contract || null,
    internet_service: filters.internet_service || null,
    payment_method: filters.payment_method || null,
    min_monthly_charges: filters.min_monthly_charges !== '' ? Number(filters.min_monthly_charges) : null,
    min_tenure: filters.min_tenure !== '' ? Number(filters.min_tenure) : null,
    retention_status: filters.retention_status || null,
  });

  const handlePreviewAudience = async () => {
    setPreviewLoading(true);
    setError('');
    try {
      const res = await loyaltyApi.previewCampaignAudience(cleanFilterPayload(), { limit: 10 });
      setPreview(res);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSaveCampaign = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setBanner('');
    try {
      const payload = {
        campaign_name: campName.trim(),
        objective: campObjective.trim(),
        target_risk_categories: filters.risk_categories,
        strategy_code: campStrategy.trim(),
        planned_budget: campBudget !== '' ? Number(campBudget) : null,
        start_date: campStart || null,
        end_date: campEnd || null,
        audience_filters: cleanFilterPayload(),
      };
      const saved = editingId
        ? await loyaltyApi.updateCampaign(editingId, payload)
        : await loyaltyApi.createCampaign({ ...payload, status: 'Draft' });

      setBanner(`${editingId ? 'Updated' : 'Created'} campaign "${saved.campaign_name}" (#${saved.id}).`);
      setShowBuilder(false);
      setEditingId(null);
      setCampName('');
      setCampObjective('');
      setSelectedId(saved.id);
      await loadAll();
      await loadDetail(saved.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (cid) => {
    if (!window.confirm('Activate this campaign and freeze the current matching audience snapshot? No emails will be sent automatically.')) {
      return;
    }
    setError('');
    setBanner('');
    try {
      const res = await loyaltyApi.activateCampaign(cid);
      setBanner(`Activated "${res.campaign_name}" with ${res.target_customer_count} snapshot members.`);
      await loadAll();
      await loadDetail(cid);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleStatusTransition = async (cid, nextStatus) => {
    if (!window.confirm(`Change campaign status to ${nextStatus}?`)) return;
    setError('');
    setBanner('');
    try {
      const res = await loyaltyApi.updateCampaignStatus(cid, { status: nextStatus });
      setBanner(`Campaign #${res.id} is now ${res.status}.`);
      await loadAll();
      await loadDetail(cid);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleRecordOutcome = async (e) => {
    e.preventDefault();
    if (!outcomeTarget || !detail) return;
    setError('');
    setBanner('');
    try {
      await loyaltyApi.updateCampaignMemberOutcome(detail.id, outcomeTarget.customer_id, {
        membership_status: outcomeStatus,
        intervention_cost: outcomeCost !== '' ? Number(outcomeCost) : null,
        notes: outcomeNotes.trim(),
      });
      setBanner(`Recorded outcome "${outcomeStatus}" for ${outcomeTarget.customer_name}.`);
      setOutcomeTarget(null);
      setOutcomeCost('');
      setOutcomeNotes('');
      await loadAll();
      await loadDetail(detail.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const kpis = overview?.kpis;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Retention Campaign Intelligence &amp; ROI</h1>
          <p className="page-subtitle">
            Plan audience-targeted retention campaigns, freeze immutable cohort snapshots, and track actual vs. estimated ROI.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            setEditingId(null);
            setShowBuilder((prev) => !prev);
          }}
        >
          <Plus size={15} />
          {showBuilder ? 'Close Builder' : 'New Campaign'}
        </button>
      </div>

      <div className="notice-banner">
        <Info size={16} style={{ flexShrink: 0 }} />
        <span>
          <strong>Manual Outreach Policy:</strong> Campaigns snapshot eligible customers for external human execution. LOYALTYIQ never sends automated emails/SMS or infers retention from churn score changes alone.
        </span>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {banner && (
        <div className="success-banner">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            {banner}
          </span>
        </div>
      )}

      {/* 1. Overview KPIs */}
      {kpis && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label"><Target size={14} color="var(--accent-primary)" /><span>Total / Active Campaigns</span></div>
            <div className="kpi-value">{kpis.total_campaigns} <span style={{ fontSize: '1rem', color: 'var(--risk-low)' }}>({kpis.active_campaigns} active)</span></div>
            <div className="kpi-sub">{kpis.campaigns_with_measurable_roi} with measurable ROI</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label"><Users size={14} color="var(--accent-secondary)" /><span>Targeted / Confirmed Retained</span></div>
            <div className="kpi-value">{kpis.total_targeted_customers} <span style={{ fontSize: '1rem', color: 'var(--risk-low)' }}>/ {kpis.confirmed_retained_customers}</span></div>
            <div className="kpi-sub">Confirmed retained requires manual outcome</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label"><DollarSign size={14} color="var(--risk-medium)" /><span>Actual Expenditure (Recorded)</span></div>
            <div className="kpi-value">${Number(kpis.total_actual_expenditure || 0).toLocaleString()}</div>
            <div className="kpi-sub">Planned budget: ${Number(kpis.total_planned_budget || 0).toLocaleString()}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label"><ShieldAlert size={14} color="#f43f5e" /><span>Est. Revenue at Risk</span></div>
            <div className="kpi-value" style={{ color: '#fda4af' }}>${Number(kpis.estimated_revenue_at_risk || 0).toLocaleString()}</div>
            <div className="kpi-sub">Model-based monthly exposure</div>
          </div>
        </div>
      )}

      {/* 2. Campaign Creation & Audience Builder */}
      {showBuilder && (
        <form className="panel" onSubmit={handleSaveCampaign} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel-header">
            <div className="panel-title">{editingId ? 'Edit Campaign' : 'Create Retention Campaign & Audience'}</div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Campaign Name</label>
              <input className="input" required minLength={3} value={campName} onChange={(e) => setCampName(e.target.value)} placeholder="Q4 Critical Fiber Retention" />
            </div>
            <div className="field">
              <label>Strategy Code</label>
              <input className="input mono" required value={campStrategy} onChange={(e) => setCampStrategy(e.target.value)} />
            </div>
            <div className="field">
              <label>Planned Budget ($)</label>
              <input className="input mono" type="number" min={0} step="0.01" value={campBudget} onChange={(e) => setCampBudget(e.target.value)} placeholder="2500" />
            </div>
            <div className="field">
              <label>Objective</label>
              <input className="input" value={campObjective} onChange={(e) => setCampObjective(e.target.value)} placeholder="Convert month-to-month high-risk cohort" />
            </div>
            <div className="field">
              <label>Contract Filter</label>
              <select className="select" value={filters.contract} onChange={(e) => setFilters((f) => ({ ...f, contract: e.target.value }))}>
                <option value="">Any Contract</option>
                <option value="Month-to-month">Month-to-month</option>
                <option value="One year">One year</option>
                <option value="Two year">Two year</option>
              </select>
            </div>
            <div className="field">
              <label>Internet Service Filter</label>
              <select className="select" value={filters.internet_service} onChange={(e) => setFilters((f) => ({ ...f, internet_service: e.target.value }))}>
                <option value="">Any Internet</option>
                <option value="Fiber optic">Fiber optic</option>
                <option value="DSL">DSL</option>
                <option value="No">No</option>
              </select>
            </div>
            <div className="field">
              <label>Min Monthly Charges ($)</label>
              <input className="input mono" type="number" min={0} value={filters.min_monthly_charges} onChange={(e) => setFilters((f) => ({ ...f, min_monthly_charges: e.target.value }))} />
            </div>
            <div className="field">
              <label>Start / End Dates</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input" type="date" value={campStart} onChange={(e) => setCampStart(e.target.value)} />
                <input className="input" type="date" value={campEnd} onChange={(e) => setCampEnd(e.target.value)} />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Target Risk Tiers:</span>
            {['Critical', 'High', 'Medium', 'Low'].map((tier) => {
              const active = filters.risk_categories.includes(tier);
              return (
                <button
                  key={tier}
                  type="button"
                  className={`tab-btn ${active ? 'active' : ''}`}
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      risk_categories: active
                        ? f.risk_categories.filter((t) => t !== tier)
                        : [...f.risk_categories, tier],
                    }))
                  }
                >
                  {tier}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePreviewAudience} disabled={previewLoading}>
              <Eye size={14} />
              {previewLoading ? 'Calculating Audience...' : 'Preview Live Audience'}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Draft Campaign'}
            </button>
          </div>

          {preview && (
            <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-accent)' }}>
              <div style={{ fontWeight: 600, fontSize: '0.86rem', marginBottom: 6 }}>
                Live Audience Estimate: {preview.matching_customer_count} matching customers · Avg Prob {preview.average_churn_probability_pct}% · Total MRR ${preview.total_monthly_recurring_revenue.toLocaleString()} · Est. MRR at Risk ${preview.estimated_monthly_revenue_at_risk.toLocaleString()}
              </div>
            </div>
          )}
        </form>
      )}

      {/* 3. Charts: Cost vs Budget & Outcomes */}
      {overview && (overview.cost_vs_budget?.length > 0 || overview.outcome_distribution?.some((x) => x.value > 0)) && (
        <div className="grid-2">
          <div className="panel">
            <div className="panel-header"><div className="panel-title">Planned Budget vs. Actual Cost ($)</div></div>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.cost_vs_budget}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="name" {...CHART_AXIS_PROPS} />
                  <YAxis {...CHART_AXIS_PROPS} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend />
                  <Bar dataKey="planned_budget" name="Planned Budget" fill={CHART_COLORS.secondary} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="actual_cost" name="Actual Cost" fill={CHART_COLORS.accent} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header"><div className="panel-title">Campaign Member Outcomes</div></div>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.outcome_distribution}>
                  <CartesianGrid {...CHART_GRID_PROPS} />
                  <XAxis dataKey="name" {...CHART_AXIS_PROPS} />
                  <YAxis {...CHART_AXIS_PROPS} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar dataKey="value" name="Customers" fill={CHART_COLORS.low} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* 4. Campaign Comparison & List */}
      <div className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div className="tabs-row">
            {['all', 'Draft', 'Planned', 'Active', 'Paused', 'Completed', 'Cancelled'].map((s) => (
              <button key={s} className={`tab-btn ${statusFilter === s ? 'active' : ''}`} onClick={() => setStatusFilter(s)}>
                {s === 'all' ? 'All' : s}
              </button>
            ))}
          </div>
          <input className="input" style={{ width: 240 }} placeholder="Search campaigns..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>Loading campaigns...</div>
        ) : campaigns.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
            No campaigns found. Click &ldquo;New Campaign&rdquo; to build an audience and launch a retention campaign.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Targeted</th>
                  <th>Contact / Resp / Retained</th>
                  <th>Actual Cost</th>
                  <th>Est. ROI</th>
                  <th>Lifecycle Controls</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const cmp = comparison.find((x) => x.campaign_id === c.id);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      style={{ cursor: 'pointer', background: selectedId === c.id ? 'var(--accent-primary-muted)' : undefined }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.campaign_name}</div>
                        <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-primary)' }}>{c.strategy_code}</div>
                      </td>
                      <td><CampaignStatusBadge status={c.status} /></td>
                      <td className="mono">{cmp?.targeted_customers ?? c.target_customer_count}</td>
                      <td style={{ fontSize: '0.8rem' }}>
                        {cmp?.contact_rate_pct !== null && cmp?.contact_rate_pct !== undefined ? `${cmp.contact_rate_pct}%` : '—'} /{' '}
                        {cmp?.response_rate_pct !== null && cmp?.response_rate_pct !== undefined ? `${cmp.response_rate_pct}%` : '—'} /{' '}
                        {cmp?.observed_retention_rate_pct !== null && cmp?.observed_retention_rate_pct !== undefined ? `${cmp.observed_retention_rate_pct}%` : '—'}
                      </td>
                      <td className="mono">
                        {cmp?.actual_cost !== null && cmp?.actual_cost !== undefined ? `$${cmp.actual_cost.toFixed(2)}` : '—'}
                      </td>
                      <td className="mono">
                        {cmp?.roi_calculable ? `${cmp.estimated_roi_pct}%` : 'Unavailable'}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {(c.status === 'Draft' || c.status === 'Planned') && (
                            <button className="btn btn-primary btn-sm" onClick={() => handleActivate(c.id)}>
                              <Play size={12} /> Activate
                            </button>
                          )}
                          {c.status === 'Active' && (
                            <>
                              <button className="btn btn-secondary btn-sm" onClick={() => handleStatusTransition(c.id, 'Paused')}>
                                <PauseCircle size={12} /> Pause
                              </button>
                              <button className="btn btn-approve btn-sm" onClick={() => handleStatusTransition(c.id, 'Completed')}>
                                Complete
                              </button>
                            </>
                          )}
                          {c.status === 'Paused' && (
                            <button className="btn btn-primary btn-sm" onClick={() => handleStatusTransition(c.id, 'Active')}>
                              Resume
                            </button>
                          )}
                          {c.status !== 'Completed' && c.status !== 'Cancelled' && (
                            <button className="btn btn-reject btn-sm" onClick={() => handleStatusTransition(c.id, 'Cancelled')}>
                              <XCircle size={12} /> Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Campaign Detail, Financial ROI Breakdown & Member Outcome Tracking */}
      {detail && analytics && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Activity size={17} color="var(--accent-primary)" />
                {detail.campaign_name} — Financial &amp; Outcome Tracking
              </div>
              <div className="panel-subtitle">
                {detail.objective || detail.description || `Strategy: ${detail.strategy_code}`}
              </div>
            </div>
            <CampaignStatusBadge status={detail.status} />
          </div>

          {detailLoading ? (
            <div style={{ padding: 20, color: 'var(--text-secondary)' }}>Loading campaign analytics...</div>
          ) : (
            <>
              <div className="grid-3">
                <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.74rem', color: 'var(--risk-low)', fontWeight: 700 }}>ACTUAL (RECORDED)</div>
                  <div style={{ fontSize: '0.84rem', marginTop: 6 }}>
                    Effective Cost: <strong>{analytics.financials.actual.effective_total_cost !== null ? `$${analytics.financials.actual.effective_total_cost.toFixed(2)}` : 'Unavailable'}</strong>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Contacted: {analytics.performance.contacted} · Retained: {analytics.performance.confirmed_retained} · Pending: {analytics.performance.pending_outcomes}
                  </div>
                </div>

                <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.74rem', color: '#93c5fd', fontWeight: 700 }}>ESTIMATED (MODEL EXPOSURE)</div>
                  <div style={{ fontSize: '0.84rem', marginTop: 6 }}>
                    Targeted MRR: <strong>${analytics.financials.estimated.targeted_mrr.toLocaleString()}</strong>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Est. MRR at Risk: ${analytics.financials.estimated.estimated_monthly_revenue_at_risk.toLocaleString()}
                  </div>
                </div>

                <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-input)', border: '1px solid var(--border-accent)' }}>
                  <div style={{ fontSize: '0.74rem', color: '#c4b5fd', fontWeight: 700 }}>ATTRIBUTED &amp; ROI</div>
                  <div style={{ fontSize: '0.84rem', marginTop: 6 }}>
                    Retained Associated MRR: <strong>${analytics.financials.attributed.retained_associated_mrr.toLocaleString()}</strong>
                  </div>
                  <div style={{ fontSize: '0.84rem', marginTop: 2 }}>
                    Estimated ROI: <strong>{analytics.financials.roi.calculable ? `${analytics.financials.roi.estimated_roi_pct}%` : 'Unavailable'}</strong>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4 }}>
                    Formula: {analytics.financials.roi.formula}
                  </div>
                </div>
              </div>

              {analytics.financials.roi.missing_data_warnings?.length > 0 && (
                <div className="notice-banner">
                  <Info size={16} style={{ flexShrink: 0 }} />
                  <span>{analytics.financials.roi.missing_data_warnings.join(' ')}</span>
                </div>
              )}

              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 10 }}>
                  Audience Snapshot Members ({members.length})
                </div>
                {members.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    Activate this Draft/Planned campaign to freeze an immutable audience snapshot.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Customer</th>
                          <th>Snapshot Prob / Risk</th>
                          <th>Snapshot MRR</th>
                          <th>Outcome Status</th>
                          <th>Intervention Cost</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.customer_id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{m.customer_name}</div>
                              <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{m.customer_id}</div>
                            </td>
                            <td className="mono">{m.snapshot_churn_probability_pct}% ({m.snapshot_risk_category})</td>
                            <td className="mono">{m.snapshot_monthly_charges !== null ? `$${m.snapshot_monthly_charges.toFixed(2)}` : '—'}</td>
                            <td><span className="badge badge-medium">{m.membership_status}</span></td>
                            <td className="mono">{m.intervention_cost !== null ? `$${Number(m.intervention_cost).toFixed(2)}` : '—'}</td>
                            <td>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={detail.status === 'Cancelled'}
                                  onClick={() => {
                                    setOutcomeTarget(m);
                                    setOutcomeStatus(m.membership_status);
                                    setOutcomeCost(m.intervention_cost ?? '');
                                    setOutcomeNotes(m.notes || '');
                                  }}
                                >
                                  Record Outcome
                                </button>
                                {onOpenCustomer360 && (
                                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenCustomer360(m.customer_id)}>
                                    360°
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Outcome Recording Modal */}
      {outcomeTarget && (
        <div className="modal-backdrop" onClick={() => setOutcomeTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="panel-title">Record Outcome — {outcomeTarget.customer_name}</div>
            </div>
            <form onSubmit={handleRecordOutcome} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label>Membership Outcome Status</label>
                <select className="select" value={outcomeStatus} onChange={(e) => setOutcomeStatus(e.target.value)}>
                  {['Targeted', 'Contacted', 'Responded', 'Retained', 'Not Retained', 'Excluded'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Actual Intervention Cost ($)</label>
                <input className="input mono" type="number" min={0} step="0.01" value={outcomeCost} onChange={(e) => setOutcomeCost(e.target.value)} placeholder="Optional actual cost" />
              </div>
              <div className="field">
                <label>Operator Notes</label>
                <textarea className="input" rows={3} value={outcomeNotes} onChange={(e) => setOutcomeNotes(e.target.value)} placeholder="Record manual outreach or outcome notes..." />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setOutcomeTarget(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Outcome</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
