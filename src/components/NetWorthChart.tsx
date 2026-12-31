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
import type { Milestone, SimStep } from '../engine/types';
import {
  buildPhaseBands,
  collectMilestonePins,
  evenTicks,
  type MilestonePin,
} from '../lib/chartData';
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
  milestones: Milestone[];
}

interface NetWorthTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: NetWorthPoint }>;
  currency: string;
}

interface PositionedMilestonePin extends MilestonePin {
  side: 'left' | 'right';
  topOffset: number;
}

interface MilestonePinLabelProps {
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
  label: string;
  color: string;
  side: 'left' | 'right';
  topOffset: number;
}

const PIN_LABEL_FONT_SIZE = 10;
const PIN_CHAR_PX = 5.6;

/**
 * Assigns left/right side placement and vertical stagger so milestone labels
 * stay inside the plot area and avoid colliding with adjacent pins.
 */
function layoutMilestonePins(pins: MilestonePin[], maxIndex: number): PositionedMilestonePin[] {
  const closeGap = Math.max(2, Math.round(maxIndex * 0.045));
  const positioned: PositionedMilestonePin[] = pins.map((pin) => ({
    ...pin,
    side: maxIndex > 0 && pin.index >= maxIndex * 0.9 ? 'left' : 'right',
    topOffset: 0,
  }));

  for (let i = 1; i < positioned.length; i++) {
    const current = positioned[i];
    const prev = positioned[i - 1];
    if (current.index - prev.index > closeGap) continue;

    // If the previous pin sits to the right of its line and has room on its left,
    // flip it left so the pair opens outward instead of colliding.
    const prevPrev = i >= 2 ? positioned[i - 2] : undefined;
    const prevHasLeftRoom =
      prev.index > maxIndex * 0.06 &&
      (!prevPrev || prev.index - prevPrev.index > closeGap || prevPrev.side === 'left');

    if (prev.side === 'right' && prevHasLeftRoom) {
      prev.side = 'left';
      if (current.index < maxIndex * 0.9) current.side = 'right';
    } else if (prev.side === current.side) {
      // Dense 3+ pin cluster or same-edge pins: stagger downward inside the plot.
      current.topOffset = (prev.topOffset + 96) % 192;
    }
  }

  return positioned;
}

function MilestonePinLabel({ viewBox, label, color, side, topOffset }: MilestonePinLabelProps) {
  const x = viewBox?.x;
  const y = viewBox?.y;
  const height = viewBox?.height ?? 0;
  if (typeof x !== 'number' || typeof y !== 'number' || height <= 24) return null;

  const padTop = 8 + topOffset;
  const availableHeight = Math.max(36, height - padTop - 10);
  const maxChars = Math.max(6, Math.floor(availableHeight / PIN_CHAR_PX));
  const displayLabel =
    label.length > maxChars ? `${label.slice(0, maxChars - 1).trimEnd()}…` : label;

  const lx = side === 'left' ? x - 9 : x + 9;
  const ly = y + padTop;

  return (
    <g>
      <title>{label}</title>
      <circle cx={x} cy={y} r={2.6} fill={color} stroke="var(--surface-2)" strokeWidth={1.2} />
      <text
        x={lx}
        y={ly}
        transform={`rotate(-90, ${lx}, ${ly})`}
        textAnchor="end"
        dominantBaseline="central"
        fill={color}
        fontSize={PIN_LABEL_FONT_SIZE}
        fontWeight={600}
        style={{
          paintOrder: 'stroke',
          stroke: 'var(--surface-2)',
          strokeWidth: 3,
          strokeLinejoin: 'round',
        }}
      >
        {displayLabel}
      </text>
    </g>
  );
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
      {point.milestones.length > 0 && (
        <div className="chart-tooltip-total">
          {point.milestones.map((milestone) => (
            <div className="chart-tooltip-row" key={milestone.label}>
              <span
                className="tooltip-key"
                style={{ background: milestone.color ?? CHART_COLORS.accent }}
              />
              <span>{milestone.label}</span>
            </div>
          ))}
        </div>
      )}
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
        milestones: step.milestones,
      })),
    [steps],
  );
  const maxIndex = Math.max(0, data.length - 1);
  const bands = useMemo(() => buildPhaseBands(steps), [steps]);
  const pins = useMemo(
    () => layoutMilestonePins(collectMilestonePins(steps), maxIndex),
    [steps, maxIndex],
  );
  const ticks = useMemo(() => evenTicks(data.length, 7), [data.length]);
  const phasesPresent = useMemo(() => {
    const present = new Set(steps.map((step) => step.phase));
    return [...new Set([...PHASE_LEGEND.map((item) => item.phase), ...present])].filter((phase) =>
      present.has(phase),
    );
  }, [steps]);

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
            {pins.map((pin) => {
              const color = pin.color ?? CHART_COLORS.accent;
              return (
                <ReferenceLine
                  key={`${pin.label}-${pin.index}`}
                  x={pin.index}
                  stroke={color}
                  strokeDasharray="3 3"
                  strokeWidth={1.3}
                  label={
                    <MilestonePinLabel
                      label={pin.label}
                      color={color}
                      side={pin.side}
                      topOffset={pin.topOffset}
                    />
                  }
                />
              );
            })}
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
