import React, { useState } from 'react';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';

const TAB_LABELS = {
  overview: 'Overview',
  intelligence: 'Churn Intelligence',
  simulator: 'What-If Simulator',
  copilot: 'Retention Copilot',
  campaigns: 'Campaigns & ROI',
  customer360: 'Customer 360',
  customers: 'Customers',
  predictions: 'AI Churn Prediction',
  xai: 'Explainable AI',
  retention: 'Retention Center',
  analytics: 'Analytics',
  settings: 'Settings',
};

export default function Header({
  activeTab = 'overview',
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  systemHealth,
  pendingActionsCount,
  recentActivities = [],
  user,
  onToggleMobileMenu,
  onNavigateRetention,
  onNavigateSettings,
  onLogout,
}) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const isOnline = Boolean(systemHealth?.model_loaded && systemHealth?.database_connected);

  const displayName = user?.full_name || 'Authenticated User';
  const displayRole = user?.role || 'Authorized Reviewer';

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          className="mobile-menu-btn"
          onClick={onToggleMobileMenu}
          aria-label="Open menu"
        >
          <Menu size={18} />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--text-muted)' }}>Workspace</span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
            {TAB_LABELS[activeTab] || 'Overview'}
          </span>
        </div>

        <form
          className="topbar-search"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.();
          }}
        >
          <Search size={14} color="var(--text-muted)" />
          <input
            type="text"
            placeholder="Search customer ID, name, contract, or payment..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </form>
      </div>

      <div className="topbar-right">
        <div className="status-pill" title="FastAPI ML & SQLite status">
          <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
          <span>{isOnline ? 'ML Engine Online' : 'Backend Offline'}</span>
        </div>

        <div style={{ position: 'relative' }}>
          <button
            className="icon-button"
            onClick={() => {
              setNotifOpen((prev) => !prev);
              setProfileOpen(false);
            }}
            aria-label="Notifications"
          >
            <Bell size={17} />
            {pendingActionsCount > 0 && <span className="notif-count">{pendingActionsCount}</span>}
          </button>

          {notifOpen && (
            <div className="popover-menu">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                  Retention Review Queue ({pendingActionsCount} pending)
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setNotifOpen(false);
                    onNavigateRetention?.();
                  }}
                >
                  Open Queue
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                {recentActivities.slice(0, 5).map((act) => (
                  <div
                    key={act.id}
                    style={{
                      padding: 9,
                      borderRadius: 8,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.78rem',
                    }}
                  >
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {act.customer_name} ({act.customer_id})
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                      {act.event_type.toUpperCase()} · {act.actor_name}
                    </div>
                  </div>
                ))}
                {recentActivities.length === 0 && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    No recent retention events.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="profile-chip"
            style={{ cursor: 'pointer' }}
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotifOpen(false);
            }}
            aria-label="User profile menu"
          >
            <div className="profile-avatar">{initials || 'LQ'}</div>
            <div style={{ textAlign: 'left' }}>
              <div className="profile-name">{displayName}</div>
              <div className="profile-role" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={11} color="#10b981" />
                {displayRole}
              </div>
            </div>
            <ChevronDown size={14} color="#94a3b8" />
          </button>

          {profileOpen && (
            <div className="popover-menu" style={{ width: 270 }}>
              <div style={{ paddingBottom: 10, borderBottom: '1px solid var(--border-subtle)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{displayName}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                  {user?.email}
                </div>
                <div style={{ marginTop: 6 }}>
                  <span className={`badge ${displayRole === 'Admin' ? 'badge-medium' : 'badge-low'}`}>
                    {displayRole}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ justifyContent: 'flex-start' }}
                  onClick={() => {
                    setProfileOpen(false);
                    onNavigateSettings?.();
                  }}
                >
                  <Settings size={14} />
                  Profile &amp; Settings
                </button>
                <button
                  className="btn btn-reject btn-sm"
                  style={{ justifyContent: 'flex-start' }}
                  onClick={() => {
                    setProfileOpen(false);
                    onLogout?.();
                  }}
                >
                  <LogOut size={14} />
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
