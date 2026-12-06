import React from 'react';
import {
  Info,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RiskBadge, StatusBadge } from '../components/RiskBadge';
import {
  CHART_AXIS_PROPS,
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_GRID_PROPS,
  CHART_LEGEND_STYLE,
  CHART_MARGIN,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
  CHART_Y_AXIS_PROPS,
} from '../utils/chartTheme';

export default function OverviewPage({
  overview,
  recentPredictions = [],
  recentActivities = [],
  loading,
  onNavigate,
  onInspectPrediction,
}) {
  const kpis = overview?.kpis || {};
  const churnDist = overview?.churn_distribution || [];
  const riskDist = overview?.risk_distribution || [];
  const monthlyTrend = overview?.monthly_churn_trend || [];
  const retentionPerf = overview?.retention_performance || [];

  const primaryKpis = [
    {
      label: 'Total Customers',
      value: kpis.total_customers ?? '—',
      foot: 'Scored in SQLite directory',
    },
    {
      label: 'High-Risk Customers',
      value: kpis.high_risk_customers ?? '—',
      foot: `MRR exposure $${Number(kpis.high_risk_mrr || 0).toLocaleString()}`,
      tone: 'var(--risk-high)',
    },
    {
      label: 'Avg Churn Probability',
      value: kpis.avg_churn_probability_pct !== undefined ? `${kpis.avg_churn_probability_pct}%` : '—',
      foot: `XGBoost ROC-AUC ${overview?.model_metrics?.roc_auc ?? '—'}`,
    },
    {
      label: 'Pending Retention Queue',
      value: kpis.pending_actions ?? '—',
      foot: `${kpis.approved_actions ?? 0} approved · ${kpis.retention_actions ?? 0} total`,
      tone: kpis.pending_actions > 0 ? 'var(--risk-medium)' : undefined,
    },
  ];

  const secondaryMetrics = [
    { label: 'Medium Risk (35–64.9%)', value: kpis.medium_risk_customers ?? '—' },
    { label: 'Low Risk (<35%)', value: kpis.low_risk_customers ?? '—' },
    { label: 'Total Retention Actions', value: kpis.retention_actions ?? '—' },
    { label: 'Approved Actions', value: kpis.approved_actions ?? '—' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Executive Retention Overview</h1>
          <p className="page-subtitle">
            Live XGBoost churn scoring, SHAP explainability telemetry, and human-approved retention operations.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => onNavigate('retention')}>
            <ShieldCheck size={15} />
            Review Queue ({kpis.pending_actions ?? 0})
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate('predictions')}>
            <Sparkles size={15} />
            Run AI Prediction
          </button>
        </div>
      </div>

      {loading && !overview ? (
        <div className="panel" style={{ color: 'var(--text-secondary)' }}>Loading live dashboard metrics...</div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="kpi-grid">
              {primaryKpis.map((card) => (
                <div className="kpi-card" key={card.label}>
                  <span className="kpi-label">{card.label}</span>
                  <div className="kpi-value" style={card.tone ? { color: card.tone } : undefined}>
                    {card.value}
                  </div>
                  <div className="kpi-foot">{card.foot}</div>
                </div>
              ))}
            </div>

            <div className="metric-strip">
              {secondaryMetrics.map((m) => (
                <div className="metric-strip-item" key={m.label}>
                  <span className="metric-strip-label">{m.label}</span>
                  <span className="metric-strip-val">{m.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2-wide">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Monthly Churn &amp; Retention Trend</div>
                  <div className="panel-subtitle">6-month cohort trajectory vs retention completion</div>
                </div>
                <span className="badge badge-sample">
                  <Info size={12} />
                  Sample Historical Baseline
                </span>
              </div>
              <div style={{ width: '100%', height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyTrend} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="month_label" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      formatter={(val, name) => [`${Number(val).toFixed(1)}%`, name]}
                    />
                    <Legend wrapperStyle={CHART_LEGEND_STYLE} iconType="plainline" />
                    <Line
                      type="monotone"
                      dataKey="churn_rate_pct"
                      name="Churn Rate"
                      stroke={CHART_COLORS.high}
                      strokeWidth={2}
                      dot={{ r: 3, fill: CHART_COLORS.high, strokeWidth: 0 }}
                      activeDot={{ r: 4.5 }}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="retention_success_pct"
                      name="Retention Save"
                      stroke={CHART_COLORS.secondary}
                      strokeWidth={2}
                      dot={{ r: 3, fill: CHART_COLORS.secondary, strokeWidth: 0 }}
                      activeDot={{ r: 4.5 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Churn Probability Distribution</div>
                  <div className="panel-subtitle">Live distribution across all scored accounts</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={churnDist} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="range" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} allowDecimals={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                    />
                    <Bar
                      dataKey="customers"
                      name="Customers"
                      radius={[3, 3, 0, 0]}
                      barSize={28}
                      fill={CHART_COLORS.accent}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Customer Risk Distribution</div>
                  <div className="panel-subtitle">Segmentation by High / Medium / Low risk thresholds</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 230, display: 'flex', alignItems: 'center' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={riskDist}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={86}
                      paddingAngle={3}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {riskDist.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 20, flexWrap: 'wrap', marginTop: 4 }}>
                {riskDist.map((r) => (
                  <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.8rem' }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: r.color }} />
                    <span style={{ color: 'var(--text-secondary)' }}>{r.name}</span>
                    <span className="tabular" style={{ fontWeight: 600 }}>{r.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Retention Action Governance</div>
                  <div className="panel-subtitle">Live status breakdown across human-reviewed recommendations</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 258 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={retentionPerf} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="status" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} allowDecimals={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                    />
                    <Bar dataKey="count" name="Actions" radius={[3, 3, 0, 0]} barSize={36} isAnimationActive={false}>
                      {retentionPerf.map((entry) => (
                        <Cell key={entry.status} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Recent AI Predictions</div>
                  <div className="panel-subtitle">Latest model &amp; SHAP evaluations persisted in database</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('xai')}>
                  Explainable AI
                </button>
              </div>
              <div className="list-rows">
                {recentPredictions.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    className="list-row list-row-clickable"
                    onClick={() => onInspectPrediction?.(p)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: '0.85rem' }}>
                        {p.customer_name || 'Ad-Hoc Analysis'}{' '}
                        {p.customer_id && (
                          <span className="mono" style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {p.customer_id}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary)',
                          marginTop: 2,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {p.top_drivers?.slice(0, 2).join(' · ') || p.prediction_label}
                      </div>
                    </div>
                    <RiskBadge riskLevel={p.risk_level} probabilityPct={p.churn_probability_pct} />
                  </div>
                ))}
                {recentPredictions.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.83rem', padding: '12px 0' }}>
                    No predictions recorded yet.
                  </div>
                )}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Recent Retention Activities</div>
                  <div className="panel-subtitle">Audited queue creation &amp; reviewer decisions</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('retention')}>
                  Retention Center
                </button>
              </div>
              <div className="list-rows">
                {recentActivities.slice(0, 6).map((act) => (
                  <div key={act.id} className="list-row">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: '0.85rem' }}>
                        {act.customer_name}{' '}
                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                          {act.customer_id}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary)',
                          marginTop: 2,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {act.actor_name} · {act.notes}
                      </div>
                    </div>
                    <StatusBadge status={act.new_status} />
                  </div>
                ))}
                {recentActivities.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.83rem', padding: '12px 0' }}>
                    No retention activities yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
