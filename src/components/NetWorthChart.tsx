import { useMemo } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SimStep } from '../engine/types';
import { buildPhaseBands, collectMilestonePins, evenTicks } from '../lib/chartData';
import { CHART_COLORS, PHASE_LEGEND, phaseColor } from '../lib/chartTheme';
import { formatAge, formatCompactMoney, formatCurrency } from '../lib/format';

interface NetWorthChartProps {
  steps: SimStep[];
  currency: string;
}

interface NetWorthPoint {
  index: number;
  year: number;
  age: number;
  phase: string;
  liquidNetWorth: number;
  totalNetWorth: number;
  totalDebt: number;
}

interface NetWorthTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: NetWorthPoint }>;
  currency: string;
}

function NetWorthTooltip({ active, payload, currency }: NetWorthTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">
        {point.year} · age {formatAge(point.age)}
        <span className="chart-tooltip-phase">{point.phase}</span>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.liquid }} />
        Liquid net worth
        <strong>{formatCurrency(point.liquidNetWorth, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.total }} />
        Total net worth
        <strong>{formatCurrency(point.totalNetWorth, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.debt }} />
        Total debt
        <strong>{formatCurrency(point.totalDebt, currency)}</strong>
      </div>
    </div>
  );
}

export function NetWorthChart({ steps, currency }: NetWorthChartProps) {
  const data = useMemo<NetWorthPoint[]>(
    () =>
      steps.map((step, index) => ({
        index,
        year: step.year,
        age: step.age,
        phase: step.phase,
        liquidNetWorth: step.liquidNetWorth,
        totalNetWorth: step.totalNetWorth,
        totalDebt: step.totalDebt,
      })),
    [steps],
  );
  const bands = useMemo(() => buildPhaseBands(steps), [steps]);
  const pins = useMemo(() => collectMilestonePins(steps), [steps]);
  const ticks = useMemo(() => evenTicks(data.length, 7), [data.length]);
  const phasesPresent = useMemo(() => {
    const present = new Set(steps.map((step) => step.phase));
    return [...new Set([...PHASE_LEGEND.map((item) => item.phase), ...present])].filter((phase) =>
      present.has(phase),
    );
  }, [steps]);
  const maxIndex = Math.max(0, data.length - 1);

  if (data.length === 0) return null;

  return (
    <section className="chart-card" aria-label="Net worth trajectory chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Net worth trajectory</h2>
          <p className="chart-subtitle">
            Liquid net worth vs. total net worth vs. total debt, with phase shading and milestone pins
          </p>
        </div>
        <div className="phase-chips" aria-label="Phase legend">
          {phasesPresent.map((phase) => {
            const legend = PHASE_LEGEND.find((item) => item.phase === phase);
            return (
              <span className="phase-chip" key={phase}>
                <span className="phase-dot" style={{ background: phaseColor(phase) }} />
                {legend?.label ?? phase}
              </span>
            );
          })}
        </div>
      </div>

      <div className="chart-body">
        <ResponsiveContainer width="100%" height={330}>
          <ComposedChart data={data} margin={{ top: 14, right: 14, left: 4, bottom: 4 }}>
            <CartesianGrid stroke={CHART_COLORS.grid} strokeOpacity={0.55} vertical={false} />
            {bands.map((band) => (
              <ReferenceArea
                key={`${band.phase}-${band.start}`}
                x1={band.start}
                x2={Math.min(maxIndex, band.end + (band.end === maxIndex ? 0 : 0.5))}
                fill={phaseColor(band.phase)}
                fillOpacity={0.09}
                stroke="none"
                ifOverflow="hidden"
              />
            ))}
            {pins.map((pin) => (
              <ReferenceLine
                key={`${pin.label}-${pin.index}`}
                x={pin.index}
                stroke={pin.color ?? CHART_COLORS.accent}
                strokeDasharray="3 3"
                strokeWidth={1.3}
                label={{
                  value: pin.label,
                  angle: -90,
                  position: 'insideTopLeft',
                  fill: pin.color ?? CHART_COLORS.accent,
                  fontSize: 10,
                  offset: 8,
                }}
              />
            ))}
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
              minTickGap={12}
            />
            <YAxis
              tickFormatter={(value: number) => formatCompactMoney(value, currency)}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={68}
            />
            <Tooltip
              content={<NetWorthTooltip currency={currency} />}
              cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3', strokeOpacity: 0.6 }}
            />
            <Legend
              verticalAlign="top"
              align="right"
              height={26}
              iconType="plainline"
              wrapperStyle={{ fontSize: 11, color: 'var(--muted)', paddingBottom: 4 }}
            />
            <Line
              type="monotone"
              dataKey="totalDebt"
              name="Total debt"
              stroke={CHART_COLORS.debt}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="liquidNetWorth"
              name="Liquid net worth"
              stroke={CHART_COLORS.liquid}
              strokeWidth={2.5}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="totalNetWorth"
              name="Total net worth"
              stroke={CHART_COLORS.total}
              strokeWidth={2.2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-footnote">
        Real {currency} · {steps.length} steps · shaded bands show the active phase, dashed pins show
        milestones
      </div>
    </section>
  );
}
