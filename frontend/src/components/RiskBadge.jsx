import React from 'react';

export function RiskBadge({ riskLevel, probabilityPct }) {
  const level = (riskLevel || 'Low').toLowerCase();
  const cls =
    level === 'critical'
      ? 'badge-critical'
      : level === 'high'
        ? 'badge-high'
        : level === 'medium'
          ? 'badge-medium'
          : 'badge-low';

  return (
    <span className={`badge ${cls}`}>
      <span>{riskLevel || 'Low'}</span>
      {probabilityPct !== undefined && probabilityPct !== null && (
        <span style={{ opacity: 0.9 }}>· {Number(probabilityPct).toFixed(1)}%</span>
      )}
    </span>
  );
}

export function StatusBadge({ status }) {
  const s = (status || 'pending').toLowerCase();
  const cls =
    s === 'approved' || s === 'completed' || s === 'active'
      ? 'badge-low'
      : s === 'rejected' || s === 'cancelled'
        ? 'badge-high'
        : s === 'pending' || s === 'paused'
          ? 'badge-medium'
          : 'badge-neutral';

  const label = s.charAt(0).toUpperCase() + s.slice(1);
  return <span className={`badge ${cls}`}>{label}</span>;
}
