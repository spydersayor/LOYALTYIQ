import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  Info,
  Play,
  RotateCcw,
  Search,
  Sliders,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { extractErrorMessage, loyaltyApi } from '../services/api';

const INTERNET_ADDONS = [
  'online_security',
  'online_backup',
  'device_protection',
  'tech_support',
  'streaming_tv',
  'streaming_movies',
];

function RiskCategoryPill({ category, pct }) {
  const norm = (category || 'Low').toLowerCase();
  const styles = {
    critical: { bg: 'var(--risk-critical-bg)', color: '#E79B9B', border: 'var(--risk-critical-border)' },
    high: { bg: 'var(--risk-high-bg)', color: '#E4A2A2', border: 'var(--risk-high-border)' },
    medium: { bg: 'var(--risk-medium-bg)', color: '#E3BD80', border: 'var(--risk-medium-border)' },
    low: { bg: 'var(--risk-low-bg)', color: '#7AC4AA', border: 'var(--risk-low-border)' },
  }[norm] || { bg: 'var(--risk-low-bg)', color: '#7AC4AA', border: 'var(--risk-low-border)' };

  return (
    <span
      className="badge"
      style={{ background: styles.bg, color: styles.color, borderColor: styles.border }}
    >
      {category} Risk{pct !== undefined && pct !== null ? ` · ${Number(pct).toFixed(1)}%` : ''}
    </span>
  );
}

function normalizeDependentFeatures(next) {
  const copy = { ...next };
  if (copy.phone_service === 'No') {
    copy.multiple_lines = 'No phone service';
  } else if (copy.multiple_lines === 'No phone service') {
    copy.multiple_lines = 'No';
  }
  if (copy.internet_service === 'No') {
    INTERNET_ADDONS.forEach((f) => {
      copy[f] = 'No internet service';
    });
  } else {
    INTERNET_ADDONS.forEach((f) => {
      if (copy[f] === 'No internet service') {
        copy[f] = 'No';
      }
    });
  }
  return copy;
}

export default function SimulatorPage({ initialCustomerId = null }) {
  const [schema, setSchema] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');

  const [originalDetail, setOriginalDetail] = useState(null);
  const [formValues, setFormValues] = useState(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingCustomer, setLoadingCustomer] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState('');
  const [validationError, setValidationError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    setLoadingInit(true);
    Promise.all([
      loyaltyApi.getIntelligenceFeatureSchema(),
      loyaltyApi.getIntelligenceCustomers({ limit: 50, sort_by: 'churn_probability', sort_dir: 'desc' }),
    ])
      .then(([schemaRes, custRes]) => {
        if (!active) return;
        setSchema(schemaRes || []);
        const rows = custRes.data || [];
        setCustomers(rows);
        if (initialCustomerId) {
          setSelectedId(initialCustomerId);
        } else if (rows.length > 0) {
          setSelectedId(rows[0].customer_id);
        }
      })
      .catch((err) => {
        if (active) setError(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });
    return () => {
      active = false;
    };
  }, [initialCustomerId]);

  useEffect(() => {
    if (initialCustomerId) {
      setSelectedId(initialCustomerId);
    }
  }, [initialCustomerId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loyaltyApi
        .getIntelligenceCustomers({
          search: search.trim() || undefined,
          limit: 50,
          sort_by: 'churn_probability',
          sort_dir: 'desc',
        })
        .then((res) => setCustomers(res.data || []))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);

  const loadSelectedCustomer = useCallback(async (customerId) => {
    if (!customerId) return;
    setLoadingCustomer(true);
    setError('');
    setValidationError('');
    setResult(null);
    try {
      const detail = await loyaltyApi.getIntelligenceCustomerDetail(customerId);
      setOriginalDetail(detail);
      const baseFeatures = {};
      schema.forEach((f) => {
        if (f.type === 'boolean') {
          baseFeatures[f.name] = detail.customer[f.name] ? 1 : 0;
        } else {
          baseFeatures[f.name] = detail.customer[f.name];
        }
      });
      setFormValues(baseFeatures);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoadingCustomer(false);
    }
  }, [schema]);

  useEffect(() => {
    if (selectedId && schema.length > 0) {
      loadSelectedCustomer(selectedId);
    }
  }, [selectedId, schema, loadSelectedCustomer]);

  const originalFeaturesMap = useMemo(() => {
    if (!originalDetail || schema.length === 0) return {};
    const m = {};
    schema.forEach((f) => {
      m[f.name] = f.type === 'boolean' ? (originalDetail.customer[f.name] ? 1 : 0) : originalDetail.customer[f.name];
    });
    return m;
  }, [originalDetail, schema]);

  const featureOverrides = useMemo(() => {
    if (!formValues) return {};
    const diff = {};
    Object.keys(formValues).forEach((k) => {
      if (formValues[k] !== originalFeaturesMap[k]) {
        diff[k] = formValues[k];
      }
    });
    return diff;
  }, [formValues, originalFeaturesMap]);

  const handleFieldChange = (field, rawVal) => {
    setValidationError('');
    setFormValues((prev) => {
      if (!prev) return prev;
      let val = rawVal;
      if (field.type === 'integer' || field.type === 'boolean') {
        val = rawVal === '' ? '' : Number(rawVal);
      } else if (field.type === 'number') {
        val = rawVal === '' ? '' : Number(rawVal);
      }
      const next = { ...prev, [field.name]: val };
      return field.type === 'categorical' ? normalizeDependentFeatures(next) : next;
    });
  };

  const handleReset = () => {
    setFormValues({ ...originalFeaturesMap });
    setValidationError('');
    setResult(null);
  };

  const handleSimulate = async (e) => {
    e.preventDefault();
    if (!selectedId || !formValues) return;

    if (Object.keys(featureOverrides).length === 0) {
      setValidationError('Modify at least one feature before running a simulation.');
      return;
    }

    for (const field of schema) {
      if (field.type === 'integer' || field.type === 'number') {
        const val = Number(formValues[field.name]);
        if (!Number.isFinite(val) || val < field.min || val > field.max) {
          setValidationError(`${field.label} must be between ${field.min} and ${field.max}.`);
          return;
        }
      }
    }

    setSimulating(true);
    setError('');
    setValidationError('');
    try {
      const simRes = await loyaltyApi.simulateCustomerChurn(selectedId, featureOverrides, true);
      setResult(simRes);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSimulating(false);
    }
  };

  const comparisonChartData = result
    ? [
        {
          name: 'Original',
          probability: result.original_probability_pct,
          fill: 'var(--accent-secondary)',
        },
        {
          name: 'Simulated',
          probability: result.simulated_probability_pct,
          fill: result.delta_direction === 'decrease' ? 'var(--risk-low)' : result.delta_direction === 'increase' ? 'var(--risk-high)' : 'var(--accent-primary)',
        },
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">What-If Churn Simulator</h1>
          <p className="page-subtitle">
            Test hypothetical feature changes in memory using the trained XGBoost model and SHAP explainer without modifying customer records.
          </p>
        </div>
      </div>

      <div className="notice-banner">
        <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Simulation Mode (Read-Only):</strong> Hypothetical scenarios run strictly in memory and never alter database records, retention history, or <code>last_analyzed_at</code>.
        </span>
      </div>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
        </div>
      )}

      {/* 1. Customer Selector & Original Risk Summary */}
      <div className="panel">
        <div className="grid-2" style={{ alignItems: 'end' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label htmlFor="sim-customer-search" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              Search &amp; Select Customer
            </label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div className="topbar-search" style={{ flex: 1, minWidth: 180 }}>
                <Search size={15} color="#64748b" />
                <input
                  id="sim-customer-search"
                  type="text"
                  placeholder="Filter by ID or name..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                className="select"
                aria-label="Select customer for simulation"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                style={{ flex: 1.2, minWidth: 220 }}
              >
                {customers.length === 0 && <option value="">No customers found</option>}
                {customers.map((c) => (
                  <option key={c.customer_id} value={c.customer_id}>
                    {c.customer_name} ({c.customer_id}) · {c.churn_probability_pct.toFixed(1)}% {c.risk_category}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              padding: 14,
              borderRadius: 10,
              background: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            {loadingInit || loadingCustomer ? (
              <div className="skeleton-line" style={{ width: '100%', height: 24 }} />
            ) : originalDetail ? (
              <>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                    {originalDetail.customer.customer_name} ({originalDetail.customer.customer_id})
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {originalDetail.customer.contract} · {originalDetail.customer.tenure} mo · ${originalDetail.customer.monthly_charges}/mo
                  </div>
                </div>
                <RiskCategoryPill
                  category={originalDetail.risk_category}
                  pct={originalDetail.churn_probability_pct}
                />
              </>
            ) : (
              <span style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>Select a customer to begin.</span>
            )}
          </div>
        </div>
      </div>

      {/* 2. Dynamic Feature Modification Panel */}
      {formValues && (
        <form className="panel" onSubmit={handleSimulate}>
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Sliders size={17} color="var(--accent-primary)" />
                Hypothetical Feature Overrides ({Object.keys(featureOverrides).length} modified)
              </div>
              <div className="panel-subtitle">
                Adjust any of the 19 model features below. Original values are shown beside each control.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleReset}
                disabled={simulating || Object.keys(featureOverrides).length === 0}
              >
                <RotateCcw size={14} />
                Reset to Original
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={simulating}>
                <Play size={14} />
                {simulating ? 'Simulating...' : 'Run Simulation'}
              </button>
            </div>
          </div>

          {validationError && (
            <div className="error-banner" style={{ marginBottom: 14 }}>
              <span>{validationError}</span>
            </div>
          )}

          <div className="form-grid">
            {schema.map((field) => {
              const origVal = originalFeaturesMap[field.name];
              const curVal = formValues[field.name];
              const isModified = curVal !== origVal;
              const isDisabledDependent =
                (field.name === 'multiple_lines' && formValues.phone_service === 'No') ||
                (INTERNET_ADDONS.includes(field.name) && formValues.internet_service === 'No');

              return (
                <div
                  key={field.name}
                  className="field"
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: isModified ? 'var(--accent-primary-muted)' : 'var(--bg-input)',
                    border: `1px solid ${isModified ? 'var(--border-accent)' : 'var(--border-subtle)'}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <label htmlFor={`sim-field-${field.name}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                      {field.label}
                    </label>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      Orig: {field.type === 'boolean' ? (origVal ? 'Yes' : 'No') : String(origVal)}
                    </span>
                  </div>

                  {field.type === 'boolean' ? (
                    <button
                      id={`sim-field-${field.name}`}
                      type="button"
                      className={`btn btn-sm ${curVal ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => handleFieldChange(field, curVal ? 0 : 1)}
                    >
                      {curVal ? 'Yes (1)' : 'No (0)'}
                    </button>
                  ) : field.type === 'categorical' ? (
                    <select
                      id={`sim-field-${field.name}`}
                      className="select"
                      value={curVal}
                      disabled={isDisabledDependent}
                      onChange={(e) => handleFieldChange(field, e.target.value)}
                    >
                      {field.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <input
                        id={`sim-field-${field.name}`}
                        className="input mono"
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        value={curVal}
                        onChange={(e) => handleFieldChange(field, e.target.value)}
                      />
                      <input
                        type="range"
                        aria-label={`${field.label} slider`}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        value={Number.isFinite(Number(curVal)) ? Number(curVal) : field.min}
                        onChange={(e) => handleFieldChange(field, e.target.value)}
                        style={{ accentColor: 'var(--accent-primary)' }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </form>
      )}

      {/* 3. Simulation Comparison Results */}
      {result && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <BrainCircuit size={18} color="var(--accent-primary)" />
                Simulation Comparison — {result.customer_name} ({result.customer_id})
              </div>
              <div className="panel-subtitle">{result.simulation_disclaimer}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <RiskCategoryPill category={result.original_risk_category} pct={result.original_probability_pct} />
              <ArrowRight size={16} color="#94a3b8" />
              <RiskCategoryPill category={result.simulated_risk_category} pct={result.simulated_probability_pct} />
            </div>
          </div>

          <div className="grid-2" style={{ alignItems: 'center', marginBottom: 20 }}>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparisonChartData} margin={{ top: 10, right: 20, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="name" stroke="var(--text-muted)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                  <YAxis domain={[0, 100]} stroke="var(--text-muted)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--bg-surface-elevated)',
                      border: '1px solid var(--border-default)',
                      borderRadius: '8px',
                      color: 'var(--text-primary)',
                    }}
                    formatter={(val) => [`${Number(val).toFixed(2)}%`, 'Predicted Churn Probability']}
                  />
                  <Bar dataKey="probability" radius={[4, 4, 0, 0]} barSize={56} isAnimationActive={false}>
                    {comparisonChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-accent)',
                }}
              >
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Predicted Churn Probability Change
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: '1.6rem',
                    fontWeight: 800,
                    marginTop: 4,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    color:
                      result.delta_direction === 'decrease'
                        ? 'var(--risk-low)'
                        : result.delta_direction === 'increase'
                          ? 'var(--risk-high)'
                          : 'var(--text-primary)',
                  }}
                >
                  {result.delta_direction === 'decrease' ? (
                    <TrendingDown size={22} />
                  ) : result.delta_direction === 'increase' ? (
                    <TrendingUp size={22} />
                  ) : null}
                  <span>
                    {result.probability_delta_pct > 0 ? '+' : ''}
                    {result.probability_delta_pct.toFixed(2)} percentage points
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                  Risk transition: <strong>{result.risk_transition}</strong> ({result.delta_direction})
                </div>
              </div>

              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: '0.84rem', marginBottom: 8 }}>
                  Changed Features ({result.changed_features.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {result.changed_features.map((cf) => (
                    <div
                      key={cf.feature}
                      style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', gap: 8 }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>{cf.label}</span>
                      <span className="mono">
                        {String(cf.original_value)} &rarr; <strong>{String(cf.simulated_value)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* SHAP Attribution Comparison */}
          {!result.explanation_availability?.simulated_shap_available ? (
            <div className="notice-banner">
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>SHAP Comparison Unavailable:</strong>{' '}
                {result.explanation_availability?.reason || 'SHAP explanations could not be generated.'}
              </span>
            </div>
          ) : (
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 6 }}>
                SHAP Attribution Shift (Model Contributions, Not Percentages)
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 12 }}>
                {result.explanation_availability.disclaimer}
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th>Original &rarr; Simulated</th>
                      <th>Original SHAP</th>
                      <th>Simulated SHAP</th>
                      <th>SHAP Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.shap_comparison.slice(0, 10).map((row) => (
                      <tr key={row.feature}>
                        <td style={{ fontWeight: 600 }}>{row.label}</td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          {row.original_value} &rarr; {row.simulated_value}
                        </td>
                        <td className="mono">
                          {row.original_shap > 0 ? '+' : ''}
                          {row.original_shap.toFixed(4)}
                        </td>
                        <td className="mono">
                          {row.simulated_shap > 0 ? '+' : ''}
                          {row.simulated_shap.toFixed(4)}
                        </td>
                        <td
                          className="mono"
                          style={{
                            fontWeight: 700,
                            color: row.shap_delta < 0 ? 'var(--risk-low)' : row.shap_delta > 0 ? 'var(--risk-high)' : 'var(--text-muted)',
                          }}
                        >
                          {row.shap_delta > 0 ? '+' : ''}
                          {row.shap_delta.toFixed(4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
