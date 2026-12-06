import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CHART_AXIS_PROPS,
  CHART_COLORS,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_STYLE,
} from '../utils/chartTheme';

export default function ShapChart({ contributions = [], maxItems = 8, height = 280 }) {
  const rows = [...contributions]
    .sort((a, b) => Math.abs(b.shap_value) - Math.abs(a.shap_value))
    .slice(0, maxItems)
    .reverse()
    .map((item) => ({
      name: item.label || item.feature,
      shap: Number(item.shap_value?.toFixed ? item.shap_value.toFixed(4) : item.shap_value),
      customer_value: item.customer_value,
      direction: item.direction,
    }));

  if (rows.length === 0) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem', padding: '16px 0' }}>
        No SHAP feature attributions available for this record.
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 6, right: 20, left: 10, bottom: 6 }}>
          <CartesianGrid {...CHART_GRID_PROPS} horizontal={false} />
          <XAxis
            type="number"
            {...CHART_AXIS_PROPS}
            tickFormatter={(v) => (v > 0 ? `+${v}` : `${v}`)}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={142}
            {...CHART_AXIS_PROPS}
            tick={{ fill: CHART_COLORS.tickPrimary, fontSize: 11.5 }}
          />
          <ReferenceLine x={0} stroke="rgba(255, 255, 255, 0.22)" />
          <Tooltip
            contentStyle={CHART_TOOLTIP_STYLE}
            formatter={(value, _name, props) => {
              const num = Number(value);
              const valStr = num >= 0 ? `+${num.toFixed(4)} (increases risk)` : `${num.toFixed(4)} (reduces risk)`;
              return [valStr, `Value: ${props?.payload?.customer_value ?? ''}`];
            }}
          />
          <Bar dataKey="shap" radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {rows.map((entry, idx) => (
              <Cell
                key={`${entry.name}-${idx}`}
                fill={entry.shap >= 0 ? CHART_COLORS.high : CHART_COLORS.low}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
