import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Database,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { extractErrorMessage, loyaltyApi } from '../services/api';

export default function SettingsPage({
  systemHealth,
  modelInfo,
  user,
  onRefreshHealth,
  onLogout,
}) {
  const metrics = modelInfo?.metrics || {};
  const isAdmin = user?.role === 'Admin';
  const [teamUsers, setTeamUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [roleNotice, setRoleNotice] = useState('');
  const [roleError, setRoleError] = useState('');

  const loadTeamUsers = async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    setRoleError('');
    try {
      const users = await loyaltyApi.listUsers();
      setTeamUsers(users);
    } catch (err) {
      setRoleError(extractErrorMessage(err));
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    loadTeamUsers();
  }, [isAdmin]);

  const handleRoleChange = async (userId, nextRole) => {
    setRoleError('');
    setRoleNotice('');
    try {
      const updated = await loyaltyApi.updateUserRole(userId, nextRole);
      setTeamUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      setRoleNotice(`Updated ${updated.full_name} to role "${updated.role}".`);
    } catch (err) {
      setRoleError(extractErrorMessage(err));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings, User Profile &amp; Governance</h1>
          <p className="page-subtitle">
            Review your authenticated profile, manage role access, and inspect XGBoost + SHAP diagnostics.
          </p>
        </div>
        <button className="btn btn-secondary" onClick={onRefreshHealth}>
          <RefreshCw size={15} />
          Verify Backend Health
        </button>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <UserCheck size={17} color="#10b981" />
              Authenticated User Profile
            </div>
            <button className="btn btn-reject btn-sm" onClick={onLogout}>
              <LogOut size={14} />
              Sign Out
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.86rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Full Name</span>
              <strong>{user?.full_name || '—'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Email Address</span>
              <span className="mono" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {user?.email || '—'}
                {user?.is_verified && (
                  <span className="badge badge-low" style={{ fontSize: '0.68rem', padding: '2px 7px' }}>
                    Verified
                  </span>
                )}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Assigned Role</span>
              <span className={`badge ${isAdmin ? 'badge-medium' : 'badge-low'}`}>
                <ShieldCheck size={12} />
                {user?.role || 'Authorized Reviewer'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Last Sign-In</span>
              <span>
                {user?.last_login_at ? new Date(user.last_login_at).toLocaleString() : 'Active session'}
              </span>
            </div>

            <div className="notice-banner" style={{ marginTop: 8 }}>
              All Retention Center approvals and rejections are attributed directly to your authenticated account in the persistent SQLite audit log.
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <Database size={16} color="var(--accent-secondary)" />
              System Health &amp; Runtime Diagnostics
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>FastAPI Service</span>
              <span style={{ color: 'var(--risk-low)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={14} /> {systemHealth?.service || 'LOYALTYIQ'} v{systemHealth?.version || '1.1.0'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Model Pipeline Loaded</span>
              <strong>{systemHealth?.model_loaded ? 'Yes (XGBoost)' : 'Unavailable'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>SHAP TreeExplainer Loaded</span>
              <strong>{systemHealth?.explainer_loaded ? 'Yes' : 'Unavailable'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>SQLite Customers Indexed</span>
              <strong>{systemHealth?.customers_count ?? '—'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Retention Queue Records</span>
              <strong>{systemHealth?.retention_actions_count ?? '—'}</strong>
            </div>
          </div>
        </div>
      </div>

      {isAdmin && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Users size={16} color="var(--accent-primary)" />
                Admin Role &amp; Access Management
              </div>
              <div className="panel-subtitle">
                Manage platform access roles between Admin and Authorized Reviewer
              </div>
            </div>
          </div>

          {roleError && <div className="error-banner" style={{ marginBottom: 12 }}>{roleError}</div>}
          {roleNotice && (
            <div className="success-banner" style={{ marginBottom: 12 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={15} />
                {roleNotice}
              </span>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Full Name</th>
                  <th>Email Address</th>
                  <th>Role</th>
                  <th>Last Login</th>
                </tr>
              </thead>
              <tbody>
                {loadingUsers ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                      Loading team accounts...
                    </td>
                  </tr>
                ) : (
                  teamUsers.map((u) => (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{u.full_name}</td>
                      <td className="mono">{u.email}</td>
                      <td>
                        <select
                          className="select"
                          value={u.role}
                          disabled={u.id === user?.id}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        >
                          <option value="Admin">Admin</option>
                          <option value="Authorized Reviewer">Authorized Reviewer</option>
                        </select>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <Cpu size={16} color="var(--accent-primary)" />
            Trained Model Evaluation Metrics &amp; Risk Thresholds
          </div>
        </div>
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">ROC-AUC</div>
            <div className="kpi-value">{metrics.roc_auc ?? '—'}</div>
            <div className="kpi-foot">Holdout test discrimination</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Accuracy</div>
            <div className="kpi-value">{metrics.accuracy ? `${(metrics.accuracy * 100).toFixed(1)}%` : '—'}</div>
            <div className="kpi-foot">{metrics.test_rows ?? 0} test accounts</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">F1 Score</div>
            <div className="kpi-value">{metrics.f1_score ?? '—'}</div>
            <div className="kpi-foot">Precision {metrics.precision ?? '—'} · Recall {metrics.recall ?? '—'}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Risk Cutoffs</div>
            <div className="kpi-value" style={{ fontSize: '1.25rem' }}>
              ≥{Math.round((metrics.thresholds?.high_risk ?? 0.65) * 100)}% High
            </div>
            <div className="kpi-foot">
              Medium ≥{Math.round((metrics.thresholds?.medium_risk ?? 0.35) * 100)}% · Low &lt;35%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
