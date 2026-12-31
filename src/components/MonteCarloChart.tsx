import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MonteCarloBandPoint, MonteCarloSummary } from '../engine/types';
import { evenTicks } from '../lib/chartData';
import { CHART_COLORS } from '../lib/chartTheme';
import { formatAge, formatCompactMoney, formatCurrency, formatPercent } from '../lib/format';

interface MonteCarloChartProps {
  monteCarlo: MonteCarloSummary;
  currency: string;
}

interface FanDatum extends MonteCarloBandPoint {
  index: number;
  outerBand: number;
  innerBand: number;
}

interface FanTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: FanDatum }>;
  currency: string;
}

function FanTooltip({ active, payload, currency }: FanTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">
        {point.year} · age {formatAge(point.age)}
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.liquid, opacity: 0.35 }} />
        p90
        <strong>{formatCurrency(point.p90, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.liquid, opacity: 0.55 }} />
        p75
        <strong>{formatCurrency(point.p75, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: 'var(--c4)' }} />
        p50 (median)
        <strong>{formatCurrency(point.p50, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.liquid, opacity: 0.55 }} />
        p25
        <strong>{formatCurrency(point.p25, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.liquid, opacity: 0.35 }} />
        p10
        <strong>{formatCurrency(point.p10, currency)}</strong>
      </div>
    </div>
  );
}

export function MonteCarloChart({ monteCarlo, currency }: MonteCarloChartProps) {
  const data = useMemo<FanDatum[]>(
    () =>
      monteCarlo.bands.map((band, index) => ({
        ...band,
        index,
        outerBand: band.p90 - band.p10,
        innerBand: band.p75 - band.p25,
      })),
    [monteCarlo.bands],
  );
  const ticks = useMemo(() => evenTicks(data.length, 7), [data.length]);
  const maxIndex = Math.max(0, data.length - 1);

  if (data.length === 0) return null;

  return (
    <section className="chart-card" aria-label="Monte Carlo fan chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Monte Carlo fan chart</h2>
          <p className="chart-subtitle">
            Liquid net worth across {monteCarlo.runs} seeded runs · seed {monteCarlo.seed} · p10–p90
            bands
          </p>
        </div>
        <div className="fan-stats">
          <span className="fan-stat">
            <span className="fan-stat-label">Success</span>
            <strong>{formatPercent(monteCarlo.successRate, 1)}</strong>
          </span>
          <span className="fan-stat">
            <span className="fan-stat-label">Median ending NW</span>
            <strong>{formatCompactMoney(monteCarlo.endingNetWorthP50, currency)}</strong>
          </span>
        </div>
      </div>

      <div className="fan-legend" aria-label="Fan chart legend">
        <span className="fan-legend-item">
          <span className="fan-swatch fan-swatch-outer" aria-hidden="true" />
          p10–p90
        </span>
        <span className="fan-legend-item">
          <span className="fan-swatch fan-swatch-inner" aria-hidden="true" />
          p25–p75
        </span>
        <span className="fan-legend-item">
          <span className="fan-swatch fan-swatch-median" aria-hidden="true" />
          Median (p50)
        </span>
      </div>

      <div className="chart-body">
        <ResponsiveContainer width="100%" height={310}>
          <ComposedChart data={data} margin={{ top: 12, right: 14, left: 4, bottom: 4 }}>
            <CartesianGrid stroke={CHART_COLORS.grid} strokeOpacity={0.55} vertical={false} />
            <XAxis
              dataKey="index"
              type="number"
              domain={[0, maxIndex]}
              ticks={ticks}
              allowDecimals={false}
              tickFormatter={(value: number) => {
                const point = data[Math.round(value)];
                return point ? String(point.year) : '';
              }}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
            />
            <YAxis
              tickFormatter={(value: number) => formatCompactMoney(value, currency)}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={68}
            />
            <Tooltip
              content={<FanTooltip currency={currency} />}
              cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3', strokeOpacity: 0.6 }}
            />
            <Area
              type="monotone"
              dataKey="p10"
              stackId="outer"
              fill="transparent"
              stroke="none"
              legendType="none"
              tooltipType="none"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="outerBand"
              stackId="outer"
              name="p10–p90"
              fill={CHART_COLORS.liquid}
              fillOpacity={0.16}
              stroke="none"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="p25"
              stackId="inner"
              fill="transparent"
              stroke="none"
              legendType="none"
              tooltipType="none"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="innerBand"
              stackId="inner"
              name="p25–p75"
              fill={CHART_COLORS.liquid}
              fillOpacity={0.24}
              stroke="none"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="p50"
              name="Median (p50)"
              stroke="var(--c4)"
              strokeWidth={2.4}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-footnote">
        Ending net worth range: {formatCompactMoney(monteCarlo.endingNetWorthP10, currency)} (p10) to{' '}
        {formatCompactMoney(monteCarlo.endingNetWorthP90, currency)} (p90)
      </div>
    </section>
  );
}
