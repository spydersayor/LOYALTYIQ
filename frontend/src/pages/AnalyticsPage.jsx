import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { extractErrorMessage, loyaltyApi } from '../services/api';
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

export default function AnalyticsPage() {
  const [riskFilter, setRiskFilter] = useState('all');
  const [contractFilter, setContractFilter] = useState('all');
  const [internetFilter, setInternetFilter] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loyaltyApi
      .getAnalyticsBreakdown({
        risk_level: riskFilter,
        contract: contractFilter,
        internet_service: internetFilter,
      })
      .then((res) => {
        if (active) setData(res);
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
  }, [riskFilter, contractFilter, internetFilter]);

  const summary = data?.summary || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Cohort & Business Analytics</h1>
          <p className="page-subtitle">
            Interactive segmentation across contract types, payment methods, tenure bands, monthly charges, and retention strategies.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <select className="select" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
            <option value="all">All Risk Tiers</option>
            <option value="High">High Risk</option>
            <option value="Medium">Medium Risk</option>
            <option value="Low">Low Risk</option>
          </select>
          <select className="select" value={contractFilter} onChange={(e) => setContractFilter(e.target.value)}>
            <option value="all">All Contracts</option>
            <option value="Month-to-month">Month-to-month</option>
            <option value="One year">One year</option>
            <option value="Two year">Two year</option>
          </select>
          <select className="select" value={internetFilter} onChange={(e) => setInternetFilter(e.target.value)}>
            <option value="all">All Internet Tiers</option>
            <option value="Fiber optic">Fiber optic</option>
            <option value="DSL">DSL</option>
            <option value="No">No Internet</option>
          </select>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Filtered Customers</div>
          <div className="kpi-value">{summary.matched_customers ?? '—'}</div>
          <div className="kpi-foot">Matching active segment filters</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Segment Avg Churn</div>
          <div className="kpi-value">{summary.avg_churn_pct !== undefined ? `${summary.avg_churn_pct}%` : '—'}</div>
          <div className="kpi-foot">Mean predicted probability</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Avg Monthly Charges</div>
          <div className="kpi-value">
            {summary.avg_monthly_charges !== undefined ? `$${summary.avg_monthly_charges}` : '—'}
          </div>
          <div className="kpi-foot">ARPU across selected cohort</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Avg Tenure</div>
          <div className="kpi-value">
            {summary.avg_tenure_months !== undefined ? `${summary.avg_tenure_months} mo` : '—'}
          </div>
          <div className="kpi-foot">Customer lifecycle length</div>
        </div>
      </div>

      {loading && !data ? (
        <div className="panel">Computing cohort analytics...</div>
      ) : (
        <>
          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Contract-Wise Churn Analysis</div>
                  <div className="panel-subtitle">Average predicted churn % by contract commitment</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.contract_analysis || []} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="segment" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                      formatter={(val) => [`${Number(val).toFixed(1)}%`, 'Avg Churn']}
                    />
                    <Bar dataKey="avg_churn_pct" name="Avg Churn %" fill={CHART_COLORS.accent} radius={[3, 3, 0, 0]} barSize={34} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Payment-Method Churn Analysis</div>
                  <div className="panel-subtitle">Predicted churn propensity across billing channels</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.payment_analysis || []} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis
                      dataKey="segment"
                      {...CHART_AXIS_PROPS}
                      interval={0}
                      tickFormatter={(v) => String(v).replace(' (automatic)', ' (auto)')}
                      tick={{ fill: CHART_COLORS.tick, fontSize: 10.5 }}
                    />
                    <YAxis {...CHART_Y_AXIS_PROPS} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                      formatter={(val) => [`${Number(val).toFixed(1)}%`, 'Avg Churn']}
                    />
                    <Bar dataKey="avg_churn_pct" name="Avg Churn %" fill={CHART_COLORS.secondary} radius={[3, 3, 0, 0]} barSize={30} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Tenure-Based Churn Trajectory</div>
                  <div className="panel-subtitle">Early-lifecycle churn risk vs tenured cohorts</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data?.tenure_analysis || []} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="band" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      formatter={(val) => [`${Number(val).toFixed(1)}%`, 'Avg Churn']}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_churn_pct"
                      name="Avg Churn %"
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
                  <div className="panel-title">Monthly Charges Analysis</div>
                  <div className="panel-subtitle">Churn rate across ARPU pricing tiers</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.monthly_charges_analysis || []} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="tier" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                      formatter={(val) => [`${Number(val).toFixed(1)}%`, 'Avg Churn']}
                    />
                    <Bar dataKey="avg_churn_pct" name="Avg Churn %" fill={CHART_COLORS.medium} radius={[3, 3, 0, 0]} barSize={30} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Customer Segmentation by Internet Service & Risk</div>
                  <div className="panel-subtitle">Stacked risk count per broadband segment</div>
                </div>
              </div>
              <div style={{ width: '100%', height: 230 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.customer_segmentation || []} margin={CHART_MARGIN}>
                    <CartesianGrid {...CHART_GRID_PROPS} />
                    <XAxis dataKey="segment" {...CHART_AXIS_PROPS} />
                    <YAxis {...CHART_Y_AXIS_PROPS} allowDecimals={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      cursor={CHART_BAR_CURSOR}
                    />
                    <Legend wrapperStyle={CHART_LEGEND_STYLE} iconType="square" />
                    <Bar dataKey="High" stackId="a" fill={CHART_COLORS.high} barSize={36} isAnimationActive={false} />
                    <Bar dataKey="Medium" stackId="a" fill={CHART_COLORS.medium} barSize={36} isAnimationActive={false} />
                    <Bar dataKey="Low" stackId="a" fill={CHART_COLORS.low} radius={[3, 3, 0, 0]} barSize={36} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Retention Action Statistics</div>
                  <div className="panel-subtitle">Volume and reviewer outcomes by strategy code</div>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Strategy</th>
                      <th className="num">Total</th>
                      <th className="num">Approved</th>
                      <th className="num">Pending</th>
                      <th className="num">Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.retention_statistics || []).map((row) => (
                      <tr key={row.strategy_code}>
                        <td>
                          <div style={{ fontWeight: 500, fontSize: '0.81rem' }}>{row.recommended_action}</div>
                          <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {row.strategy_code}
                          </div>
                        </td>
                        <td className="num">{row.total}</td>
                        <td className="num" style={{ color: 'var(--risk-low)', fontWeight: 500 }}>{row.approved}</td>
                        <td className="num" style={{ color: 'var(--risk-medium)', fontWeight: 500 }}>{row.pending}</td>
                        <td className="num" style={{ color: 'var(--risk-high)', fontWeight: 500 }}>{row.rejected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

