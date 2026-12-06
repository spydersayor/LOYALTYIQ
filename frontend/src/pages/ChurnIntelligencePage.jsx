import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Flame,
  Info,
  Lightbulb,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import ShapChart from '../components/ShapChart';
import { StatusBadge } from '../components/RiskBadge';

const RISK_CATEGORIES = ['all', 'Critical', 'High', 'Medium', 'Low'];
const PAGE_SIZE = 15;
const PRIORITY_PAGE_SIZE = 8;

function IntelligenceRiskBadge({ category, probabilityPct }) {
  const norm = (category || 'Low').toLowerCase();
  let style = {
    background: 'var(--risk-low-bg)',
    color: '#34d399',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  };
  let Icon = CheckCircle2;
  let rangeDesc = 'Predicted churn probability below 25%';

  if (norm === 'critical') {
    style = {
      background: 'rgba(244, 63, 94, 0.16)',
      color: '#fda4af',
      borderColor: 'rgba(244, 63, 94, 0.45)',
    };
    Icon = AlertOctagon;
    rangeDesc = 'Predicted churn probability 75% or above';
  } else if (norm === 'high') {
    style = {
      background: 'var(--risk-high-bg)',
      color: '#E4A2A2',
      borderColor: 'rgba(239, 68, 68, 0.38)',
    };
    Icon = ShieldAlert;
    rangeDesc = 'Predicted churn probability 50% to below 75%';
  } else if (norm === 'medium') {
    style = {
      background: 'var(--risk-medium-bg)',
      color: '#E3BD80',
      borderColor: 'rgba(245, 158, 11, 0.35)',
    };
    Icon = AlertTriangle;
    rangeDesc = 'Predicted churn probability 25% to below 50%';
  }

  return (
    <span className="badge" style={style} title={rangeDesc} aria-label={`${category} Risk (${rangeDesc})`}>
      <Icon size={13} />
      <span>{category} Risk</span>
      {probabilityPct !== undefined && probabilityPct !== null && (
        <span style={{ opacity: 0.9 }}>· {Number(probabilityPct).toFixed(1)}%</span>
      )}
    </span>
  );
}

function TableSkeleton({ rows = 5 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 0' }} aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-line" style={{ height: 34, borderRadius: 8 }} />
      ))}
    </div>
  );
}

export default function ChurnIntelligencePage({ onOpenRetentionCenter, onOpenCustomer360 }) {
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  const [priorityRows, setPriorityRows] = useState([]);
  const [priorityTotal, setPriorityTotal] = useState(0);
  const [priorityPage, setPriorityPage] = useState(0);
  const [priorityLoading, setPriorityLoading] = useState(true);
  const [priorityError, setPriorityError] = useState('');

  const [selectedContributor, setSelectedContributor] = useState(null);
  const [contributorData, setContributorData] = useState(null);
  const [contributorLoading, setContributorLoading] = useState(false);
  const [contributorError, setContributorError] = useState('');

  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState('churn_probability');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(0);
  const [tableLoading, setTableLoading] = useState(true);
  const [tableError, setTableError] = useState('');

  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError('');
    try {
      const data = await loyaltyApi.getIntelligenceOverview();
      setOverview(data);
    } catch (err) {
      setOverviewError(extractErrorMessage(err));
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadPriorityQueue = useCallback(async () => {
    setPriorityLoading(true);
    setPriorityError('');
    try {
      const res = await loyaltyApi.getIntelligencePriorityQueue({
        limit: PRIORITY_PAGE_SIZE,
        offset: priorityPage * PRIORITY_PAGE_SIZE,
      });
      setPriorityRows(res.data || []);
      setPriorityTotal(res.meta?.total ?? 0);
    } catch (err) {
      setPriorityError(extractErrorMessage(err));
    } finally {
      setPriorityLoading(false);
    }
  }, [priorityPage]);

  const loadContributorCohort = useCallback(async (contributor) => {
    if (!contributor) return;
    setSelectedContributor(contributor);
    setContributorLoading(true);
    setContributorError('');
    try {
      const data = await loyaltyApi.getIntelligenceContributorCustomers({
        contributor,
        limit: 8,
        offset: 0,
      });
      setContributorData(data);
    } catch (err) {
      setContributorError(extractErrorMessage(err));
      setContributorData(null);
    } finally {
      setContributorLoading(false);
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    setTableLoading(true);
    setTableError('');
    try {
      const res = await loyaltyApi.getIntelligenceCustomers({
        search: search.trim() || undefined,
        risk_category: riskFilter,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      const rows = res.data || [];
      setCustomers(rows);
      setTotal(res.meta?.total ?? 0);
      if (rows.length > 0 && !selectedCustomerId) {
        setSelectedCustomerId(rows[0].customer_id);
      }
    } catch (err) {
      setTableError(extractErrorMessage(err));
    } finally {
      setTableLoading(false);
    }
  }, [search, riskFilter, sortBy, sortDir, page, selectedCustomerId]);

  const loadCustomerDetail = useCallback(async (customerId) => {
    if (!customerId) return;
    setDetailLoading(true);
    setDetailError('');
    try {
      const data = await loyaltyApi.getIntelligenceCustomerDetail(customerId);
      setDetail(data);
    } catch (err) {
      setDetailError(extractErrorMessage(err));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadPriorityQueue();
  }, [loadPriorityQueue]);

  useEffect(() => {
    const timer = setTimeout(loadCustomers, 180);
    return () => clearTimeout(timer);
  }, [loadCustomers]);

  useEffect(() => {
    if (selectedCustomerId) {
      loadCustomerDetail(selectedCustomerId);
    }
  }, [selectedCustomerId, loadCustomerDetail]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const priorityTotalPages = Math.max(1, Math.ceil(priorityTotal / PRIORITY_PAGE_SIZE));
  const riskDist = (overview?.risk_distribution || []).filter((item) => item.value > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Churn Intelligence Engine</h1>
          <p className="page-subtitle">
            Customer-level predicted churn probability, priority retention queue, interactive SHAP drivers, and personalized actions.
          </p>
        </div>
        {onOpenRetentionCenter && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenRetentionCenter}>
            <ShieldCheck size={15} />
            Open Retention Center
          </button>
        )}
      </div>

      {overviewError && (
        <div className="error-banner">
          <span>{overviewError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadOverview}>
            Retry
          </button>
        </div>
      )}

      {/* 1. Business-Level Intelligence Overview */}
      <div className="kpi-grid">
        <div className="kpi-card" title="Eligible cohort: customers with non-null churn_probability and last_analyzed_at">
          <div className="kpi-label">
            <Users size={15} color="var(--accent-primary)" />
            <span>Total Analyzed Customers</span>
          </div>
          {overviewLoading ? (
            <div className="skeleton-line" style={{ height: 28, width: '45%', margin: '8px 0' }} />
          ) : (
            <div className="kpi-value">{overview?.total_customers_analyzed ?? 0}</div>
          )}
          <div className="kpi-sub">
            Prediction coverage: {overview?.coverage_summary?.prediction_coverage_pct ?? 0}%
          </div>
        </div>

        <div className="kpi-card" title="Mean predicted churn probability across eligible cohort (not model confidence)">
          <div className="kpi-label">
            <Activity size={15} color="var(--accent-secondary)" />
            <span>Avg Predicted Churn Probability</span>
          </div>
          {overviewLoading ? (
            <div className="skeleton-line" style={{ height: 28, width: '45%', margin: '8px 0' }} />
          ) : (
            <div className="kpi-value">{overview?.average_churn_probability_pct ?? 0}%</div>
          )}
          <div className="kpi-sub">Predicted probability (not confidence)</div>
        </div>

        <div className="kpi-card" title="Customers with predicted churn probability between 50% and 75%">
          <div className="kpi-label">
            <ShieldAlert size={15} color="var(--risk-high)" />
            <span>High-Risk Customers (50–75%)</span>
          </div>
          {overviewLoading ? (
            <div className="skeleton-line" style={{ height: 28, width: '38%', margin: '8px 0' }} />
          ) : (
            <div className="kpi-value" style={{ color: 'var(--risk-high)' }}>
              {overview?.high_risk_customers ?? 0}
            </div>
          )}
          <div className="kpi-sub">Elevated churn likelihood</div>
        </div>

        <div className="kpi-card" title="Customers with predicted churn probability of 75% or above">
          <div className="kpi-label">
            <AlertOctagon size={15} color="var(--risk-critical)" />
            <span>Critical-Risk Customers (&ge;75%)</span>
          </div>
          {overviewLoading ? (
            <div className="skeleton-line" style={{ height: 28, width: '38%', margin: '8px 0' }} />
          ) : (
            <div className="kpi-value" style={{ color: 'var(--risk-critical)' }}>
              {overview?.critical_risk_customers ?? 0}
            </div>
          )}
          <div className="kpi-sub">
            Elevated MRR: ${Number(overview?.elevated_risk_mrr ?? 0).toLocaleString()}
          </div>
        </div>
      </div>

      {/* Coverage Summary: Prediction Coverage vs Explanation Coverage */}
      {!overviewLoading && overview?.coverage_summary && (
        <div className="notice-banner" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Info size={16} style={{ flexShrink: 0 }} />
            <span>
              <strong>Prediction Coverage:</strong>{' '}
              {overview.coverage_summary.total_eligible_customers} eligible ({overview.coverage_summary.prediction_coverage_pct}%)
              {' · '}
              <strong>Fresh SHAP Explanation Coverage:</strong>{' '}
              {overview.coverage_summary.fresh_shap_explanations} / {overview.coverage_summary.total_eligible_customers} (
              {overview.coverage_summary.explanation_coverage_pct}%)
            </span>
          </span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            {overview.coverage_summary.stale_prediction_count} stale · {overview.coverage_summary.missing_prediction_count} uncached (select any customer to compute live SHAP)
          </span>
        </div>
      )}

      {/* 2. Intelligent Priority Queue */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Flame size={17} color="#f43f5e" />
              Intelligent Priority Queue
            </div>
            <div className="panel-subtitle">
              Multi-factor priority ranking (risk tier, predicted probability, MRR, review status, and fresh SHAP availability) — not strictly sorted by probability alone.
            </div>
          </div>
        </div>

        {priorityError && (
          <div className="error-banner" style={{ marginBottom: 14 }}>
            <span>{priorityError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadPriorityQueue}>
              Retry
            </button>
          </div>
        )}

        {priorityLoading ? (
          <TableSkeleton rows={5} />
        ) : priorityRows.length === 0 ? (
          <div style={{ padding: '28px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            No prioritized customers available in the eligible cohort.
          </div>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th className="num">Priority</th>
                    <th>Rationale</th>
                    <th className="num">Churn Prob.</th>
                    <th>Risk</th>
                    <th className="num">MRR</th>
                    <th>Top Risk Driver</th>
                    <th>Recommended Action</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {priorityRows.map((row) => (
                    <tr
                      key={row.customer_id}
                      onClick={() => setSelectedCustomerId(row.customer_id)}
                      title={`Priority score ${row.priority_score} — ${row.priority_rationale}`}
                      style={{
                        cursor: 'pointer',
                        background:
                          row.customer_id === selectedCustomerId ? 'var(--accent-primary-muted)' : undefined,
                      }}
                    >
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{row.customer_name}</div>
                        <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {row.customer_id}
                        </div>
                      </td>
                      <td className="num mono" style={{ fontWeight: 600, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                        {Number(row.priority_score).toFixed(1)}
                      </td>
                      <td
                        style={{
                          maxWidth: 190,
                          fontSize: '0.76rem',
                          color: 'var(--text-muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {row.priority_rationale}
                      </td>
                      <td className="num mono" style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                        {row.churn_probability_pct.toFixed(1)}%
                      </td>
                      <td>
                        <IntelligenceRiskBadge category={row.risk_category} />
                      </td>
                      <td className="num mono" style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                        {row.monthly_charges !== null && row.monthly_charges !== undefined
                          ? `$${Number(row.monthly_charges).toFixed(2)}`
                          : '—'}
                      </td>
                      <td
                        style={{
                          maxWidth: 180,
                          fontSize: '0.79rem',
                          color: 'var(--text-secondary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {row.top_risk_driver || 'No cached SHAP driver'}
                      </td>
                      <td style={{ fontSize: '0.8rem', maxWidth: 230 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            color: 'var(--text-primary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {row.recommended_next_action || '—'}
                        </div>
                        {row.recommendation_signal && (
                          <div
                            style={{
                              fontSize: '0.72rem',
                              color: 'var(--text-muted)',
                              marginTop: 1,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {row.recommendation_signal}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                          {row.retention_status === 'none' ? (
                            <span className="badge badge-neutral">Not Queued</span>
                          ) : (
                            <StatusBadge status={row.retention_status} />
                          )}
                          {onOpenCustomer360 && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenCustomer360(row.customer_id);
                              }}
                            >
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
                Showing {priorityPage * PRIORITY_PAGE_SIZE + 1}–
                {Math.min((priorityPage + 1) * PRIORITY_PAGE_SIZE, priorityTotal)} of {priorityTotal} prioritized accounts
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={priorityPage === 0}
                  onClick={() => setPriorityPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft size={14} />
                  Previous
                </button>
                <span>
                  Page {priorityPage + 1} of {priorityTotalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={priorityPage + 1 >= priorityTotalPages}
                  onClick={() => setPriorityPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 3. Risk Distribution Donut & Interactive Top Common Contributors */}
      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">4-Tier Churn Risk Distribution</div>
              <div className="panel-subtitle">
                Low (&lt;25%) · Medium (25–50%) · High (50–75%) · Critical (&ge;75%)
              </div>
            </div>
          </div>

          {overviewLoading ? (
            <TableSkeleton rows={4} />
          ) : riskDist.length === 0 ? (
            <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              No customer predictions available yet.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16, alignItems: 'center' }}>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={riskDist}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={84}
                      paddingAngle={3}
                    >
                      {riskDist.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-surface-elevated)',
                        border: '1px solid var(--border-default)',
                        borderRadius: '8px',
                        color: 'var(--text-primary)',
                        fontSize: '0.8rem',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(overview?.risk_distribution || []).map((tier) => (
                  <div
                    key={tier.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.84rem',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: tier.color,
                        }}
                      />
                      <span>{tier.name}</span>
                    </span>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {tier.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Filter size={16} color="var(--accent-primary)" />
                Top Common Churn Contributors
              </div>
              <div className="panel-subtitle">
                Click any SHAP contributor to inspect matching cohort customers and their risk distribution.
              </div>
            </div>
          </div>

          {overviewLoading ? (
            <TableSkeleton rows={4} />
          ) : (overview?.top_common_churn_contributors || []).length === 0 ? (
            <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
              No fresh SHAP driver summaries found yet. Select a customer below to inspect live SHAP attributions.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {overview.top_common_churn_contributors.map((item) => {
                const isActive = selectedContributor === item.contributor;
                return (
                  <button
                    key={item.contributor}
                    type="button"
                    className={`contributor-btn ${isActive ? 'active' : ''}`}
                    onClick={() => loadContributorCohort(item.contributor)}
                    title={`Mean SHAP contribution: +${Number(item.mean_shap_value || 0).toFixed(4)}. Click to filter matching customers.`}
                  >
                    <span style={{ fontWeight: 500 }}>{item.contributor}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        SHAP +{Number(item.mean_shap_value || 0).toFixed(3)}
                      </span>
                      <span className="badge badge-high">{item.customer_count} SHAP</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Contributor Drill-Down Panel */}
      {selectedContributor && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Filter size={16} color="var(--accent-primary)" />
                Contributor Cohort: {selectedContributor}
              </div>
              <div className="panel-subtitle">
                {contributorData
                  ? `${contributorData.matched_customers_count} customers in the eligible cohort match this feature condition.`
                  : 'Loading matching customer cohort...'}
              </div>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close contributor cohort"
              onClick={() => {
                setSelectedContributor(null);
                setContributorData(null);
              }}
            >
              <X size={16} />
            </button>
          </div>

          {contributorError && <div className="error-banner">{contributorError}</div>}

          {contributorLoading ? (
            <TableSkeleton rows={4} />
          ) : contributorData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {(contributorData.risk_distribution || []).map((tier) => (
                  <div
                    key={tier.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 12px',
                      borderRadius: 8,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: tier.color }} />
                    <span>{tier.name}:</span>
                    <span className="mono" style={{ fontWeight: 700 }}>{tier.value}</span>
                  </div>
                ))}
              </div>

              {(contributorData.items || []).length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  No customers in the eligible cohort match this condition.
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th>Contract &amp; Tenure</th>
                        <th>Monthly Charges</th>
                        <th>Predicted Prob.</th>
                        <th>Risk Category</th>
                      </tr>
                    </thead>
                    <tbody>
                      {contributorData.items.map((c) => (
                        <tr
                          key={c.customer_id}
                          onClick={() => setSelectedCustomerId(c.customer_id)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>
                            <div style={{ fontWeight: 600 }}>{c.customer_name}</div>
                            <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {c.customer_id}
                            </div>
                          </td>
                          <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {c.contract} · {c.tenure} mo
                          </td>
                          <td className="mono" style={{ fontSize: '0.82rem' }}>
                            {c.monthly_charges !== null ? `$${c.monthly_charges.toFixed(2)}` : '—'}
                          </td>
                          <td className="mono" style={{ fontWeight: 700 }}>
                            {c.churn_probability_pct.toFixed(1)}%
                          </td>
                          <td>
                            <IntelligenceRiskBadge category={c.risk_category} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* 4. Customer Risk Table */}
      <div className="panel">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', flex: 1 }}>
            <div className="topbar-search" style={{ maxWidth: 300 }}>
              <Search size={15} color="#64748b" />
              <input
                type="text"
                placeholder="Search ID, name, contract, service..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <div className="tabs-row">
              {RISK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`tab-btn ${riskFilter === cat ? 'active' : ''}`}
                  onClick={() => {
                    setRiskFilter(cat);
                    setPage(0);
                  }}
                >
                  {cat === 'all' ? 'All Tiers' : cat}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Sort:</span>
            <select
              className="select"
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [field, dir] = e.target.value.split(':');
                setSortBy(field);
                setSortDir(dir);
                setPage(0);
              }}
            >
              <option value="churn_probability:desc">Churn Probability (High &rarr; Low)</option>
              <option value="churn_probability:asc">Churn Probability (Low &rarr; High)</option>
              <option value="monthly_charges:desc">Monthly Charges (High &rarr; Low)</option>
              <option value="tenure:asc">Tenure (Shortest First)</option>
              <option value="customer_name:asc">Customer Name (A &rarr; Z)</option>
            </select>
          </div>
        </div>

        {tableError && (
          <div className="error-banner" style={{ marginBottom: 14 }}>
            <span>{tableError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadCustomers}>
              Retry
            </button>
          </div>
        )}

        {tableLoading ? (
          <TableSkeleton rows={6} />
        ) : customers.length === 0 ? (
          <div style={{ padding: '32px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            No customers match the current search or risk filter.
          </div>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Segment</th>
                    <th>Predicted Probability</th>
                    <th>Risk Category</th>
                    <th>Prediction</th>
                    <th>Scored At</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => {
                    const isSelected = c.customer_id === selectedCustomerId;
                    return (
                      <tr
                        key={c.customer_id}
                        onClick={() => setSelectedCustomerId(c.customer_id)}
                        style={{
                          cursor: 'pointer',
                          background: isSelected ? 'var(--accent-primary-muted)' : undefined,
                        }}
                      >
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.customer_name}</div>
                          <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {c.customer_id}
                          </div>
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          <div>{c.segment.contract} · {c.segment.tenure} mo</div>
                          <div>{c.segment.internet_service} · ${c.segment.monthly_charges}/mo</div>
                        </td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {c.churn_probability_pct.toFixed(1)}%
                        </td>
                        <td>
                          <IntelligenceRiskBadge category={c.risk_category} />
                        </td>
                        <td style={{ fontSize: '0.82rem' }}>{c.prediction_label}</td>
                        <td style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span>{c.prediction_timestamp ? new Date(c.prediction_timestamp).toLocaleDateString() : '—'}</span>
                            {onOpenCustomer360 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenCustomer360(c.customer_id);
                                }}
                              >
                                360°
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
                Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of {total} customers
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
          </>
        )}
      </div>

      {/* 5. Customer Intelligence Detail */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <BrainCircuit size={18} color="var(--accent-primary)" />
              Customer Intelligence Profile
            </div>
            <div className="panel-subtitle">
              {detail
                ? `${detail.customer.customer_name} (${detail.customer.customer_id}) · ${detail.customer.contract} · ${detail.customer.tenure} months tenure`
                : 'Select a customer from the Priority Queue or Customer Risk Table to inspect SHAP drivers and retention recommendations.'}
            </div>
          </div>
          {detail && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <IntelligenceRiskBadge
                category={detail.risk_category}
                probabilityPct={detail.churn_probability_pct}
              />
              {onOpenCustomer360 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onOpenCustomer360(detail.customer.customer_id)}
                >
                  Open Customer 360
                </button>
              )}
            </div>
          )}
        </div>

        {detailError && (
          <div className="error-banner" style={{ marginBottom: 14 }}>
            <span>{detailError}</span>
          </div>
        )}

        {detailLoading ? (
          <TableSkeleton rows={6} />
        ) : !detail ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            No customer selected.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="notice-banner">
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Model Summary:</strong> {detail.explanation_summary}
              </span>
            </div>

            {!detail.shap_available ? (
              <div className="notice-banner">
                <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  <strong>SHAP Explanation Unavailable:</strong> {detail.shap_unavailable_reason}
                </span>
              </div>
            ) : (
              <div className="grid-2">
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 10 }}>
                    SHAP Feature Contributions
                  </div>
                  <ShapChart contributions={detail.shap_contributions} maxItems={10} height={340} />
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>
                    {detail.explanation_disclaimer}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.88rem', marginBottom: 8, color: 'var(--risk-high)' }}>
                      <TrendingUp size={15} />
                      Top 5 Risk-Increasing Contributors
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {detail.top_positive_contributors.length === 0 ? (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          No significant upward risk contributors.
                        </div>
                      ) : (
                        detail.top_positive_contributors.map((c) => (
                          <div
                            key={c.feature}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: 'var(--bg-input)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: '0.8rem',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                              <span>{c.label}: {c.customer_value}</span>
                              <span className="mono" style={{ color: 'var(--risk-high)' }}>+{c.shap_value.toFixed(4)}</span>
                            </div>
                            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{c.business_explanation}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.88rem', marginBottom: 8, color: '#34d399' }}>
                      <TrendingDown size={15} />
                      Top 5 Stabilizing Contributors
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {detail.top_negative_contributors.length === 0 ? (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                          No significant stabilizing contributors.
                        </div>
                      ) : (
                        detail.top_negative_contributors.map((c) => (
                          <div
                            key={c.feature}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: 'var(--bg-input)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: '0.8rem',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                              <span>{c.label}: {c.customer_value}</span>
                              <span className="mono" style={{ color: '#34d399' }}>{c.shap_value.toFixed(4)}</span>
                            </div>
                            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{c.business_explanation}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Personalized Retention Recommendations */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.95rem', marginBottom: 12 }}>
                <Lightbulb size={16} color="var(--accent-primary)" />
                Personalized Retention Recommendations (Human-Reviewed)
              </div>
              <div className="grid-2">
                {(detail.recommendations || []).map((rec) => (
                  <div
                    key={rec.strategy_code}
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-accent)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-primary)' }}>
                        {rec.strategy_code}
                      </span>
                      <span className={`badge ${rec.priority === 'Urgent' || rec.priority === 'High' ? 'badge-high' : 'badge-medium'}`}>
                        {rec.priority} Priority
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{rec.title}</div>
                    {rec.supporting_signal && (
                      <div style={{ fontSize: '0.76rem', color: '#c4b5fd' }}>
                        Signal: {rec.supporting_signal}
                      </div>
                    )}
                    {rec.reason && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Reason: {rec.reason}
                      </div>
                    )}
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {rec.summary}
                    </p>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Target Drivers: {(rec.target_drivers || []).join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Real Historical Predictions & Retention Actions */}
            <div className="grid-2">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.88rem', marginBottom: 8 }}>
                  <Clock size={14} color="var(--accent-secondary)" />
                  Historical Predictions
                </div>
                {(detail.prediction_history || []).length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    No stored historical prediction records for this customer.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detail.prediction_history.slice(0, 5).map((h) => (
                      <div
                        key={h.id}
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: '0.8rem',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span>{h.churn_probability_pct}% ({h.risk_category})</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {new Date(h.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.88rem', marginBottom: 8 }}>
                  <ShieldCheck size={14} color="#34d399" />
                  Previous Retention Actions
                </div>
                {(detail.retention_history || []).length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    No retention actions queued or reviewed for this customer yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detail.retention_history.slice(0, 5).map((a) => (
                      <div
                        key={a.id}
                        style={{
                          padding: '8px 12px',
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
                        <span>{a.recommended_action}</span>
                        <StatusBadge status={a.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
