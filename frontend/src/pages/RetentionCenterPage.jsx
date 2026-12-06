import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Lightbulb,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';

const PAGE_SIZE = 15;

export default function RetentionCenterPage({
  reviewerName,
  reviewerRole,
  onOpenCustomer360,
  onOpenCampaigns,
  onDataChanged,
}) {
  const [actions, setActions] = useState([]);
  const [totalActions, setTotalActions] = useState(0);
  const [strategyOptions, setStrategyOptions] = useState([]);
  const [reviewers, setReviewers] = useState([]);
  const [summary, setSummary] = useState(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [strategyFilter, setStrategyFilter] = useState('all');
  const [reviewerFilter, setReviewerFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState(null);

  const [timelineData, setTimelineData] = useState(null);
  const [timelineLoading, setTimelineLoading] = useState(false);

  const [previewCustomerId, setPreviewCustomerId] = useState('');
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [decisionModal, setDecisionModal] = useState(null); // { action, decision }
  const [decisionNotes, setDecisionNotes] = useState('');
  const [modalError, setModalError] = useState('');
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [actionsRes, summaryRes, reviewersRes] = await Promise.all([
        loyaltyApi.getRetentionActions({
          status: statusFilter,
          risk_category: riskFilter,
          strategy_code: strategyFilter,
          assigned_reviewer: reviewerFilter,
          search: search.trim() || undefined,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
        loyaltyApi.getRetentionSummary(),
        loyaltyApi.getRetentionReviewers().catch(() => []),
      ]);
      setActions(actionsRes.data || []);
      setTotalActions(actionsRes.meta?.total ?? (actionsRes.data || []).length);
      setStrategyOptions(actionsRes.meta?.strategy_options || []);
      setSummary(summaryRes);
      if (Array.isArray(reviewersRes)) setReviewers(reviewersRes);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, riskFilter, strategyFilter, reviewerFilter, search, page]);

  useEffect(() => {
    const timer = setTimeout(loadData, 150);
    return () => clearTimeout(timer);
  }, [loadData]);

  const openTimeline = async (customerId) => {
    setTimelineLoading(true);
    setError('');
    try {
      const data = await loyaltyApi.getRetentionCustomerTimeline(customerId);
      setTimelineData(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setTimelineLoading(false);
    }
  };

  const handlePreviewRecommendation = async (e) => {
    e.preventDefault();
    const cid = previewCustomerId.trim();
    if (!cid) return;
    setPreviewLoading(true);
    setError('');
    setPreviewData(null);
    try {
      const data = await loyaltyApi.previewRetentionRecommendation(cid);
      setPreviewData(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmQueueRecommendation = async (rec) => {
    if (!previewData) return;
    setSubmittingId(`preview-${rec.strategy_code}`);
    setError('');
    setBanner('');
    try {
      const created = await loyaltyApi.createRetentionAction({
        customer_id: previewData.customer_id,
        customer_name: previewData.customer_name,
        churn_probability: previewData.churn_probability,
        risk_level: previewData.risk_category,
        prediction_drivers: previewData.top_drivers || [],
        recommended_action: rec.title,
        strategy_code: rec.strategy_code,
        rationale: rec.summary,
        supporting_signal: rec.supporting_signal,
        recommendation_reason: rec.reason,
        estimated_monthly_revenue: previewData.estimated_monthly_revenue || 0,
      });
      setBanner(`Queued action #${created.id} (${created.strategy_code}) for ${created.customer_name}.`);
      setPreviewData((prev) =>
        prev
          ? {
              ...prev,
              recommendations: prev.recommendations.map((r) =>
                r.strategy_code === rec.strategy_code ? { ...r, already_active: true } : r,
              ),
            }
          : prev,
      );
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmittingId(null);
    }
  };

  const handleAssignReviewer = async (actionId, reviewerUserId) => {
    if (!reviewerUserId) return;
    setSubmittingId(actionId);
    setError('');
    setBanner('');
    try {
      const updated = await loyaltyApi.assignRetentionAction(actionId, Number(reviewerUserId));
      setBanner(`Assigned action #${updated.id} to ${updated.assigned_reviewer_name}.`);
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmittingId(null);
    }
  };

  const submitDecision = async (e) => {
    e.preventDefault();
    if (!decisionModal) return;
    const { action, decision } = decisionModal;
    if (decision === 'rejected' && !decisionNotes.trim()) {
      setModalError('A rejection reason is required.');
      return;
    }
    setModalError('');
    setSubmittingId(action.id);
    setError('');
    setBanner('');
    try {
      const updated = await loyaltyApi.decideRetentionAction(action.id, {
        decision,
        reviewer_name: reviewerName,
        reviewer_role: reviewerRole,
        reviewer_notes: decisionNotes.trim(),
      });
      setDecisionModal(null);
      setDecisionNotes('');
      setBanner(
        `Action #${updated.id} for ${updated.customer_name} marked as ${updated.status.toUpperCase()} by ${updated.reviewer_name}.`,
      );
      if (timelineData?.customer?.customer_id === updated.customer_id) {
        await openTimeline(updated.customer_id);
      }
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setModalError(extractErrorMessage(err));
    } finally {
      setSubmittingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalActions / PAGE_SIZE));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Retention Command Center</h1>
          <p className="page-subtitle">
            Human-in-the-loop governance connecting AI Churn Intelligence, recommendation previews, reviewer assignment, and audit trails.
          </p>
        </div>
        <div className="badge badge-low" style={{ padding: '7px 12px' }}>
          <UserCheck size={14} />
          Reviewer: {reviewerName || 'Authorized Reviewer'}
        </div>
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

      {/* Command Center KPIs */}
      {summary && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">Total / Pending Review</div>
            <div className="kpi-value">
              {summary.total_actions} <span style={{ fontSize: '1rem', color: 'var(--risk-medium)' }}>({summary.pending_actions} pending)</span>
            </div>
            <div className="kpi-foot">${Number(summary.pending_mrr_at_risk || 0).toLocaleString()} MRR awaiting review</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Approved / Completed</div>
            <div className="kpi-value" style={{ color: 'var(--risk-low)' }}>
              {summary.approved_actions} <span style={{ fontSize: '1rem', color: '#67e8f9' }}>/ {summary.completed_actions ?? 0}</span>
            </div>
            <div className="kpi-foot">${Number(summary.approved_mrr_protected || 0).toLocaleString()} MRR under active/completed retention</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Rejected Actions</div>
            <div className="kpi-value" style={{ color: 'var(--risk-high)' }}>{summary.rejected_actions}</div>
            <div className="kpi-foot">Approval rate: {summary.approval_rate_pct}%</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <AlertOctagon size={14} color="#f43f5e" />
              <span>Awaiting Action (Critical / High)</span>
            </div>
            <div className="kpi-value" style={{ color: '#fda4af' }}>
              {summary.critical_awaiting_action ?? 0}{' '}
              <span style={{ fontSize: '1rem', color: 'var(--risk-high)' }}>/ {summary.high_awaiting_action ?? 0}</span>
            </div>
            <div className="kpi-foot">Scored customers with no active retention action</div>
          </div>
        </div>
      )}

      {/* AI Recommendation Preview & Explicit Confirmation */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Sparkles size={16} color="var(--accent-primary)" />
              AI Recommendation Preview (Human Confirmation Required)
            </div>
            <div className="panel-subtitle">
              Inspect deterministic AI recommendations for any customer ID before explicitly queuing an action.
            </div>
          </div>
        </div>
        <form onSubmit={handlePreviewRecommendation} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ maxWidth: 260 }}
            placeholder="Enter Customer ID (e.g. CUST-1003)"
            value={previewCustomerId}
            onChange={(e) => setPreviewCustomerId(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary btn-sm" disabled={previewLoading || !previewCustomerId.trim()}>
            <Lightbulb size={14} />
            {previewLoading ? 'Generating Preview...' : 'Preview Recommendation'}
          </button>
        </form>

        {previewData && (
          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <strong>{previewData.customer_name}</strong> ({previewData.customer_id}) · {previewData.churn_probability_pct}% ({previewData.risk_category} Risk)
            </div>
            <div className="grid-2">
              {previewData.recommendations.map((rec) => (
                <div
                  key={rec.strategy_code}
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-accent)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-primary)' }}>{rec.strategy_code}</span>
                    <span className="badge badge-medium">{rec.priority}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{rec.title}</div>
                  {rec.supporting_signal && (
                    <div style={{ fontSize: '0.76rem', color: '#c4b5fd' }}>Signal: {rec.supporting_signal}</div>
                  )}
                  {rec.reason && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Reason: {rec.reason}</div>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ alignSelf: 'flex-start', marginTop: 6 }}
                    disabled={rec.already_active || submittingId === `preview-${rec.strategy_code}`}
                    onClick={() => handleConfirmQueueRecommendation(rec)}
                  >
                    <PlusCircle size={14} />
                    {rec.already_active
                      ? 'Already Active in Queue'
                      : submittingId === `preview-${rec.strategy_code}`
                        ? 'Queuing...'
                        : 'Confirm & Queue Action'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Intelligent Action Queue */}
      <div className="panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div className="tabs-row">
            {[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'approved', label: 'Approved' },
              { id: 'completed', label: 'Completed' },
              { id: 'rejected', label: 'Rejected' },
            ].map((tab) => (
              <button
                key={tab.id}
                className={`tab-btn ${statusFilter === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(0);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="select"
              aria-label="Filter by risk category"
              value={riskFilter}
              onChange={(e) => {
                setRiskFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Risk Tiers</option>
              <option value="Critical">Critical Risk</option>
              <option value="High">High Risk</option>
              <option value="Medium">Medium Risk</option>
              <option value="Low">Low Risk</option>
            </select>

            <select
              className="select"
              aria-label="Filter by strategy"
              value={strategyFilter}
              onChange={(e) => {
                setStrategyFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Strategies</option>
              {strategyOptions.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>

            <select
              className="select"
              aria-label="Filter by assigned reviewer"
              value={reviewerFilter}
              onChange={(e) => {
                setReviewerFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All Reviewers</option>
              <option value="unassigned">Unassigned</option>
              {reviewers.map((rev) => (
                <option key={rev.id} value={rev.full_name}>
                  {rev.full_name}
                </option>
              ))}
            </select>

            <input
              className="input"
              style={{ width: 220 }}
              placeholder="Search customer or action..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Churn Risk</th>
                <th>Recommended Action &amp; Signal</th>
                <th>Assigned Reviewer</th>
                <th>Timestamps</th>
                <th>Status</th>
                <th>Controls</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 26 }}>
                    Loading retention actions...
                  </td>
                </tr>
              ) : actions.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 26 }}>
                    No retention actions match the active filters.
                  </td>
                </tr>
              ) : (
                actions.map((action) => (
                  <tr key={action.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{action.customer_name}</div>
                      <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {action.customer_id}
                      </div>
                    </td>
                    <td>
                      <RiskBadge riskLevel={action.risk_category || action.risk_level} probabilityPct={action.churn_probability_pct} />
                    </td>
                    <td style={{ maxWidth: 270 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>{action.recommended_action}</div>
                      <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--accent-primary)' }}>
                        {action.strategy_code}
                      </div>
                      {(action.supporting_signal || action.recommendation_reason) && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {action.supporting_signal || action.recommendation_reason}
                        </div>
                      )}
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ fontSize: '0.76rem', padding: '5px 8px' }}
                        value={action.assigned_reviewer_id || ''}
                        disabled={submittingId === action.id}
                        onChange={(e) => handleAssignReviewer(action.id, e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {reviewers.map((rev) => (
                          <option key={rev.id} value={rev.id}>
                            {rev.full_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      <div>Created: {new Date(action.created_at).toLocaleDateString()}</div>
                      <div>Updated: {new Date(action.updated_at || action.created_at).toLocaleDateString()}</div>
                    </td>
                    <td>
                      <StatusBadge status={action.status} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {action.status === 'pending' && (
                          <>
                            <button
                              className="btn btn-approve btn-sm"
                              disabled={submittingId === action.id}
                              onClick={() => {
                                setDecisionNotes('');
                                setModalError('');
                                setDecisionModal({ action, decision: 'approved' });
                              }}
                            >
                              <CheckCircle2 size={13} />
                              Approve
                            </button>
                            <button
                              className="btn btn-reject btn-sm"
                              disabled={submittingId === action.id}
                              onClick={() => {
                                setDecisionNotes('');
                                setModalError('');
                                setDecisionModal({ action, decision: 'rejected' });
                              }}
                            >
                              <XCircle size={13} />
                              Reject
                            </button>
                          </>
                        )}
                        {action.status === 'approved' && (
                          <>
                            <button
                              className="btn btn-primary btn-sm"
                              disabled={submittingId === action.id}
                              onClick={() => {
                                setDecisionNotes('');
                                setModalError('');
                                setDecisionModal({ action, decision: 'completed' });
                              }}
                            >
                              <CheckCheck size={13} />
                              Complete
                            </button>
                            {onOpenCampaigns && (
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => onOpenCampaigns(action)}
                                title="Plan campaign from approved retention strategy"
                              >
                                Campaign
                              </button>
                            )}
                          </>
                        )}
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => openTimeline(action.customer_id)}
                        >
                          <Eye size={13} />
                          Timeline
                        </button>
                        {onOpenCustomer360 && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => onOpenCustomer360(action.customer_id)}
                          >
                            360°
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 14,
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            Showing {totalActions === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalActions)} of {totalActions} actions
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={14} />
              Previous
            </button>
            <span>
              Page {page + 1} of {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Decision Confirmation Modal */}
      {decisionModal && (
        <div className="modal-backdrop" onClick={() => setDecisionModal(null)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="panel-title">
                  <ShieldCheck size={18} color="var(--accent-primary)" />
                  Confirm Action {decisionModal.decision.toUpperCase()}
                </div>
                <div className="panel-subtitle">
                  {decisionModal.action.customer_name} ({decisionModal.action.customer_id}) · {decisionModal.action.recommended_action}
                </div>
              </div>
              <button className="icon-button" onClick={() => setDecisionModal(null)}>
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="error-banner" style={{ marginBottom: 12 }}>
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={submitDecision} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label>
                  {decisionModal.decision === 'rejected' ? 'Rejection Reason (Required)' : 'Reviewer Notes (Optional)'}
                </label>
                <textarea
                  className="input"
                  rows={3}
                  required={decisionModal.decision === 'rejected'}
                  placeholder={
                    decisionModal.decision === 'rejected'
                      ? 'Provide the required reason for rejecting this recommendation...'
                      : 'Optional notes for the audit log...'
                  }
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setDecisionModal(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`btn ${decisionModal.decision === 'rejected' ? 'btn-reject' : 'btn-primary'}`}
                  disabled={submittingId === decisionModal.action.id}
                >
                  {submittingId === decisionModal.action.id
                    ? 'Saving...'
                    : `Confirm ${decisionModal.decision.toUpperCase()}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Retention Timeline Modal */}
      {(timelineLoading || timelineData) && (
        <div className="modal-backdrop" onClick={() => setTimelineData(null)}>
          <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="panel-title">
                  <Clock size={18} color="var(--accent-secondary)" />
                  Customer Retention Timeline
                </div>
                {timelineData && (
                  <div className="panel-subtitle">
                    {timelineData.customer.customer_name} ({timelineData.customer.customer_id}) · {timelineData.churn_probability_pct}% ({timelineData.risk_category} Risk)
                  </div>
                )}
              </div>
              <button className="icon-button" onClick={() => setTimelineData(null)}>
                <X size={16} />
              </button>
            </div>

            {timelineLoading ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
                Loading customer timeline...
              </div>
            ) : timelineData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="notice-banner">
                  <span>{timelineData.explanation_summary}</span>
                </div>

                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: 8 }}>
                    Retention Actions ({timelineData.actions.length})
                  </div>
                  {timelineData.actions.length === 0 ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      No retention actions recorded for this customer.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {timelineData.actions.map((a) => (
                        <div
                          key={a.id}
                          style={{
                            padding: 10,
                            borderRadius: 8,
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: '0.8rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600 }}>{a.recommended_action}</div>
                            <div style={{ color: 'var(--text-muted)' }}>
                              {a.strategy_code} · Reviewer: {a.reviewer_name || a.assigned_reviewer_name || 'Unassigned'}
                            </div>
                          </div>
                          <StatusBadge status={a.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: 8 }}>
                    Audit History ({timelineData.audit_history.length})
                  </div>
                  {timelineData.audit_history.length === 0 ? (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      No audit events recorded.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
                      {timelineData.audit_history.map((log) => (
                        <div
                          key={log.id}
                          style={{
                            padding: '8px 12px',
                            borderRadius: 8,
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: '0.78rem',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                            <span>
                              {log.event_type.toUpperCase()} ({log.previous_status || 'new'} &rarr; {log.new_status})
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>
                              {new Date(log.created_at).toLocaleString()}
                            </span>
                          </div>
                          <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                            {log.actor_name} ({log.actor_role}) — {log.notes}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
