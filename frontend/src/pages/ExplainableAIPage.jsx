import React, { useEffect, useState } from 'react';
import { BrainCircuit, Info, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import { RiskBadge } from '../components/RiskBadge';
import ShapChart from '../components/ShapChart';
import {
  CHART_AXIS_PROPS,
  CHART_COLORS,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_STYLE,
} from '../utils/chartTheme';

export default function ExplainableAIPage({ activeAnalysis, recentPredictions = [], modelInfo }) {
  const [selectedId, setSelectedId] = useState(activeAnalysis?.prediction_id || recentPredictions[0]?.id || null);
  const [predictions, setPredictions] = useState(recentPredictions);
  const [error, setError] = useState('');

  useEffect(() => {
    setPredictions(recentPredictions);
  }, [recentPredictions]);

  useEffect(() => {
    if (activeAnalysis?.prediction_id) {
      setSelectedId(activeAnalysis.prediction_id);
    } else if (!selectedId && predictions.length > 0) {
      setSelectedId(predictions[0].id);
    }
  }, [activeAnalysis, predictions]);

  useEffect(() => {
    if (predictions.length === 0) {
      loyaltyApi
        .getRecentPredictions(12)
        .then((res) => {
          setPredictions(res);
          if (res.length > 0 && !selectedId) setSelectedId(res[0].id);
        })
        .catch((err) => setError(extractErrorMessage(err)));
    }
  }, []);

  const current =
    (activeAnalysis && activeAnalysis.prediction_id === selectedId ? activeAnalysis : null) ||
    predictions.find((p) => p.id === selectedId) ||
    activeAnalysis ||
    predictions[0];

  const globalImportance = modelInfo?.metrics?.global_feature_importance || [];
  const contributions = current?.shap_contributions || [];
  const positives = contributions.filter((c) => c.shap_value > 0.005).slice(0, 5);
  const negatives = contributions.filter((c) => c.shap_value < -0.005).slice(0, 5);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Explainable AI (SHAP) Studio</h1>
          <p className="page-subtitle">
            Inspect global model feature importance and individual customer SHAP contributions in business-friendly language.
          </p>
        </div>

        {predictions.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Analyzed Record:</span>
            <select
              className="select"
              value={current?.id || current?.prediction_id || ''}
              onChange={(e) => setSelectedId(Number(e.target.value))}
            >
              {predictions.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.id} · {p.customer_name || 'Customer'} ({p.churn_probability_pct}% {p.risk_level})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="notice-banner">
        <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Interpreting SHAP Responsibly:</strong> Positive red bars indicate features statistically associated with higher predicted churn risk for this customer; green bars indicate features associated with lower predicted risk. SHAP contributions reflect model associations rather than proven causal factors.
        </span>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <BrainCircuit size={16} color="var(--accent-primary)" />
                Customer-Specific SHAP Contributions
              </div>
              <div className="panel-subtitle">
                {current
                  ? `${current.customer_name || 'Analyzed Customer'} · ${current.prediction_label}`
                  : 'Run an analysis to inspect SHAP drivers'}
              </div>
            </div>
            {current && (
              <RiskBadge riskLevel={current.risk_level} probabilityPct={current.churn_probability_pct} />
            )}
          </div>

          <ShapChart contributions={contributions} maxItems={12} height={380} />
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Global Model Feature Importance (Mean |SHAP|)</div>
              <div className="panel-subtitle">
                Overall feature impact across the {modelInfo?.metrics?.dataset_rows || 3500}-customer cohort
              </div>
            </div>
          </div>

          <div style={{ width: '100%', height: 380 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={globalImportance.slice(0, 12)}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 10, bottom: 6 }}
              >
                <CartesianGrid {...CHART_GRID_PROPS} horizontal={false} />
                <XAxis type="number" {...CHART_AXIS_PROPS} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={150}
                  {...CHART_AXIS_PROPS}
                  tick={{ fill: CHART_COLORS.tickPrimary, fontSize: 11.5 }}
                />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="mean_abs_shap" name="Mean |SHAP|" fill={CHART_COLORS.accent} radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {current && (
        <div className="grid-2">
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title" style={{ color: 'var(--risk-high)' }}>
                <TrendingUp size={16} />
                Upward Risk Contributors (Plain-English View)
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {positives.map((item) => (
                <div
                  key={item.feature}
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    background: 'var(--risk-high-bg)',
                    border: '1px solid var(--risk-high-border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: '0.85rem' }}>
                    <span>{item.label}: {item.customer_value}</span>
                    <span className="mono" style={{ color: 'var(--risk-high)' }}>+{item.shap_value.toFixed(3)}</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    {item.business_explanation}
                  </div>
                </div>
              ))}
              {positives.length === 0 && (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  No meaningful positive risk contributors for this record.
                </div>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title" style={{ color: 'var(--risk-low)' }}>
                <TrendingDown size={16} />
                Protective Retention Contributors (Plain-English View)
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {negatives.map((item) => (
                <div
                  key={item.feature}
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    background: 'var(--risk-low-bg)',
                    border: '1px solid var(--risk-low-border)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: '0.85rem' }}>
                    <span>{item.label}: {item.customer_value}</span>
                    <span className="mono" style={{ color: 'var(--risk-low)' }}>{item.shap_value.toFixed(3)}</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    {item.business_explanation}
                  </div>
                </div>
              ))}
              {negatives.length === 0 && (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                  No strong stabilizing contributors for this record.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

