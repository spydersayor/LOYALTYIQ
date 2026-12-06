import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  BrainCircuit,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Target,
  Users,
  X,
} from 'lucide-react';

const NAV_GROUPS = [
  {
    group: 'Command',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'intelligence', label: 'Churn Intelligence', icon: Activity },
      { id: 'copilot', label: 'Retention Copilot', icon: Bot },
    ],
  },
  {
    group: 'Operations',
    items: [
      { id: 'customers', label: 'Customers', icon: Users },
      { id: 'retention', label: 'Retention Center', icon: ShieldCheck },
      { id: 'campaigns', label: 'Campaigns & ROI', icon: Target },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    group: 'Modeling',
    items: [
      { id: 'simulator', label: 'What-If Simulator', icon: Sliders },
      { id: 'predictions', label: 'AI Churn Prediction', icon: Sparkles },
      { id: 'xai', label: 'Explainable AI', icon: BrainCircuit },
    ],
  },
  {
    group: 'System',
    items: [
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export default function Sidebar({
  activeTab,
  onSelectTab,
  pendingCount = 0,
  mobileOpen = false,
  onCloseMobile,
  onLogout,
}) {
  return (
    <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      <div className="sidebar-brand" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="brand-mark">
            <BrainCircuit size={21} />
          </div>
          <div>
            <div className="brand-title">LOYALTYIQ</div>
            <div className="brand-tagline">Predict. Explain. Retain.</div>
          </div>
        </div>
        {mobileOpen && (
          <button className="icon-button" onClick={onCloseMobile} aria-label="Close navigation">
            <X size={16} />
          </button>
        )}
      </div>

      <nav className="nav-list" style={{ gap: 2 }}>
        {NAV_GROUPS.map((section) => (
          <div key={section.group}>
            <div className="sidebar-group-label">{section.group}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    className={`nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      onSelectTab(item.id);
                      onCloseMobile?.();
                    }}
                  >
                    <span className="nav-item-left">
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'retention' && pendingCount > 0 && (
                      <span className="nav-badge">{pendingCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-footer-title">Human-in-the-Loop Policy</div>
        <div className="sidebar-footer-sub">
          AI recommends actions. Only authorized human reviewers can approve or reject customer outreach.
        </div>
        {onLogout && (
          <button
            className="btn btn-secondary btn-sm"
            style={{ width: '100%', marginTop: 12 }}
            onClick={onLogout}
          >
            <LogOut size={14} />
            Sign Out
          </button>
        )}
      </div>
    </aside>
  );
}
