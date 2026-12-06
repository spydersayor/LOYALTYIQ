import React, { useEffect, useState } from 'react';
import { ArrowUpDown, Eye, Search, Sparkles } from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';
import { RiskBadge } from '../components/RiskBadge';
import CustomerDetailModal from '../components/CustomerDetailModal';

export default function CustomersPage({
  globalSearch = '',
  onAnalyzeInWorkbench,
  onOpenCustomer360,
  onDataChanged,
}) {
  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState(globalSearch);
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState('churn_probability');
  const [sortDir, setSortDir] = useState('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);

  useEffect(() => {
    setSearch(globalSearch);
  }, [globalSearch]);

  const fetchCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await loyaltyApi.getCustomers({
        search: search || undefined,
        risk_level: riskFilter,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit: 100,
      });
      setCustomers(res.data || []);
      setTotal(res.meta?.total ?? 0);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(fetchCustomers, 180);
    return () => clearTimeout(timer);
  }, [search, riskFilter, sortBy, sortDir]);

  const toggleSort = (field) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Customer Risk Directory</h1>
          <p className="page-subtitle">
            Search, filter, sort, and run individual SHAP churn analyses across {total} customer accounts.
          </p>
        </div>
      </div>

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
            <div className="topbar-search" style={{ maxWidth: 320 }}>
              <Search size={15} color="#64748b" />
              <input
                type="text"
                placeholder="Search ID, name, payment, service..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="tabs-row">
              {['all', 'High', 'Medium', 'Low'].map((risk) => (
                <button
                  key={risk}
                  className={`tab-btn ${riskFilter === risk ? 'active' : ''}`}
                  onClick={() => setRiskFilter(risk)}
                >
                  {risk === 'all' ? 'All Risks' : `${risk} Risk`}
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
              }}
            >
              <option value="churn_probability:desc">Churn Probability (High → Low)</option>
              <option value="churn_probability:asc">Churn Probability (Low → High)</option>
              <option value="monthly_charges:desc">Monthly Charges (High → Low)</option>
              <option value="tenure:asc">Tenure (Shortest First)</option>
              <option value="tenure:desc">Tenure (Longest First)</option>
              <option value="customer_name:asc">Customer Name (A → Z)</option>
            </select>
          </div>
        </div>

        {error && <div className="error-banner" style={{ marginBottom: 14 }}>{error}</div>}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('customer_id')}>
                  Customer ID <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('customer_name')}>
                  Customer Name <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('tenure')}>
                  Tenure <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('monthly_charges')}>
                  Monthly Charges <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th>Contract Type</th>
                <th>Payment Method</th>
                <th>Internet Service</th>
                <th style={{ cursor: 'pointer' }} onClick={() => toggleSort('churn_probability')}>
                  Churn Risk <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
                    Loading customers...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
                    No customers match the current filter criteria.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.customer_id}>
                    <td className="mono">{c.customer_id}</td>
                    <td style={{ fontWeight: 600 }}>{c.customer_name}</td>
                    <td>{c.tenure} mo</td>
                    <td className="mono">${Number(c.monthly_charges).toFixed(2)}</td>
                    <td>{c.contract}</td>
                    <td>{c.payment_method}</td>
                    <td>{c.internet_service}</td>
                    <td>
                      <RiskBadge riskLevel={c.risk_level} probabilityPct={c.churn_probability_pct} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {onOpenCustomer360 && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => onOpenCustomer360(c.customer_id)}
                            title="Open unified Customer 360 profile"
                          >
                            360°
                          </button>
                        )}
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedCustomerId(c.customer_id)}
                        >
                          <Eye size={13} />
                          Details
                        </button>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => onAnalyzeInWorkbench?.(c)}
                          title="Open in AI Predictions workbench"
                        >
                          <Sparkles size={13} />
                          Analyze
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedCustomerId && (
        <CustomerDetailModal
          customerId={selectedCustomerId}
          onClose={() => setSelectedCustomerId(null)}
          onAnalysisCompleted={() => {
            fetchCustomers();
            onDataChanged?.();
          }}
          onSavedRecommendation={() => {
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
}

