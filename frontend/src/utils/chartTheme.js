/**
 * Centralized Recharts theme constants for LOYALTYIQ.
 * Midnight Corporate palette: Steel Blue (#3986B7), Corporate Teal (#35A6A0),
 * Muted Gold (#D5A85C), and semantic risk tones.
 */

export const CHART_COLORS = {
  accent: '#3986B7',
  accentMuted: 'rgba(57, 134, 183, 0.22)',
  secondary: '#35A6A0',
  secondaryMuted: 'rgba(53, 166, 160, 0.22)',
  highlight: '#D5A85C',
  neutral: '#718698',
  low: '#4CA887',
  medium: '#D5A85C',
  high: '#D97E7E',
  critical: '#D16666',
  grid: 'rgba(167, 183, 197, 0.08)',
  axis: '#718698',
  tick: '#A7B7C5',
  tickPrimary: '#EDF3F7',
};

export const CHART_TOOLTIP_STYLE = {
  background: 'rgba(27, 48, 66, 0.94)',
  backdropFilter: 'blur(12px)',
  border: '1px solid rgba(167, 183, 197, 0.22)',
  borderRadius: 8,
  boxShadow: '0 10px 28px rgba(4, 10, 18, 0.5)',
  color: '#EDF3F7',
  fontSize: '0.76rem',
  padding: '8px 11px',
};

export const CHART_TOOLTIP_LABEL_STYLE = {
  color: '#A7B7C5',
  fontWeight: 600,
  marginBottom: 4,
};

export const CHART_BAR_CURSOR = {
  fill: 'rgba(57, 134, 183, 0.08)',
};

export const CHART_AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tickLine: false,
  tickMargin: 8,
  axisLine: { stroke: 'rgba(167, 183, 197, 0.14)' },
  tick: { fill: CHART_COLORS.tick, fontSize: 11 },
};

export const CHART_Y_AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tickLine: false,
  axisLine: false,
  tickMargin: 6,
  width: 42,
  tick: { fill: CHART_COLORS.tick, fontSize: 11 },
};

export const CHART_GRID_PROPS = {
  strokeDasharray: '3 3',
  vertical: false,
  stroke: CHART_COLORS.grid,
};

export const CHART_LEGEND_STYLE = {
  fontSize: '0.75rem',
  color: CHART_COLORS.tick,
  paddingTop: 8,
};

export const CHART_MARGIN = {
  top: 8,
  right: 12,
  left: 0,
  bottom: 2,
};
