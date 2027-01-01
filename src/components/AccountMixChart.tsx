import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AccountSummaryMeta, SimStep } from '../engine/types';
import { evenTicks } from '../lib/chartData';
import { CHART_COLORS } from '../lib/chartTheme';
import { formatAge, formatCompactMoney, formatCurrency } from '../lib/format';
import { scaleMoney, type DisplayBasis } from '../lib/money';

interface AccountMixChartProps {
  steps: SimStep[];
  accountMeta?: Record<string, AccountSummaryMeta>;
  currency: string;
  basis: DisplayBasis;
  selectedStepIndex?: number | null;
  onSelectStep?: (index: number) => void;
}

type MixMode = 'bucket' | 'account';

interface MixSeries {
  key: string;
  label: string;
  color: string;
}

const BUCKET_SERIES: MixSeries[] = [
  { key: 'cash', label: 'Cash / Chequing', color: 'var(--c7)' },
  { key: 'tax_free', label: 'Tax-Free (TFSA / Roth)', color: 'var(--c2)' },
  { key: 'tax_deferred', label: 'Tax-Deferred (RRSP / LIRA)', color: 'var(--c3)' },
  { key: 'taxable', label: 'Taxable Investments', color: 'var(--c1)' },
  { key: 'illiquid', label: 'Illiquid Assets (Real Estate)', color: 'var(--c4)' },
];

const ACCOUNT_PALETTE = [
  'var(--c2)',
  'var(--c1)',
  'var(--c3)',
  'var(--c6)',
  'var(--c4)',
  'var(--c7)',
  'var(--c5)',
];

function humanizeId(id: string): string {
  const upper = id.toUpperCase();
  if (['TFSA', 'RRSP', 'FHSA', 'LIRA', 'RESP', 'IRA', '401K'].includes(upper)) return upper;
  const spaced = id.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : id;
}

interface MixDatum {
  index: number;
  year: number;
  age: number;
  totalAssets: number;
  totalDebt: number;
  [key: string]: number;
}

function MixTooltip({
  active,
  payload,
  series,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ payload: MixDatum }>;
  series: MixSeries[];
  currency: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const rows = series
    .map((item) => ({ ...item, value: point[item.key] ?? 0 }))
    .filter((row) => Math.abs(row.value) > 0.5)
    .reverse();

  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">
        {point.year} · age {formatAge(point.age)}
      </div>
      {rows.map((row) => (
        <div className="chart-tooltip-row" key={row.key}>
          <span className="tooltip-key" style={{ background: row.color }} />
          {row.label}
          <strong>{formatCurrency(row.value, currency)}</strong>
        </div>
      ))}
      <div className="chart-tooltip-total">
        <span>Total assets</span>
        <strong>{formatCurrency(point.totalAssets, currency)}</strong>
      </div>
      {point.totalDebt > 0.5 ? (
        <div className="chart-tooltip-row">
          <span className="tooltip-key" style={{ background: CHART_COLORS.debt }} />
          Total debt
          <strong>-{formatCurrency(point.totalDebt, currency)}</strong>
        </div>
      ) : null}
    </div>
  );
}

export function AccountMixChart({
  steps,
  accountMeta,
  currency,
  basis,
  selectedStepIndex,
  onSelectStep,
}: AccountMixChartProps) {
  const [mode, setMode] = useState<MixMode>('bucket');

  const { data, series } = useMemo(() => {
    const accountIds = new Set<string>();
    const assetIds = new Set<string>();
    for (const step of steps) {
      for (const id of Object.keys(step.balances)) accountIds.add(id);
      for (const id of Object.keys(step.assets)) assetIds.add(id);
    }

    if (mode === 'bucket') {
      const points: MixDatum[] = steps.map((step, index) => {
        let cash = 0;
        let tax_free = 0;
        let tax_deferred = 0;
        let taxable = 0;
        for (const [id, rawVal] of Object.entries(step.balances)) {
          const val = Math.max(0, scaleMoney(rawVal, step, basis));
          const meta = accountMeta?.[id];
          if (meta?.cashEquivalent || /cash|cheq|check/i.test(id)) {
            cash += val;
          } else if (meta?.taxTreatment === 'tax_free' || /tfsa|roth|fhsa/i.test(id)) {
            tax_free += val;
          } else if (meta?.taxTreatment === 'tax_deferred' || /rrsp|lira|401k|ira/i.test(id)) {
            tax_deferred += val;
          } else {
            taxable += val;
          }
        }
        let illiquid = 0;
        for (const rawVal of Object.values(step.assets)) {
          illiquid += Math.max(0, scaleMoney(rawVal, step, basis));
        }
        return {
          index,
          year: step.year,
          age: step.age,
          totalAssets: scaleMoney(step.totalAssets, step, basis),
          totalDebt: scaleMoney(step.totalDebt, step, basis),
          cash,
          tax_free,
          tax_deferred,
          taxable,
          illiquid,
        };
      });
      const activeSeries = BUCKET_SERIES.filter((item) =>
        points.some((p) => (p[item.key] ?? 0) > 1),
      );
      return { data: points, series: activeSeries };
    }

    const accountList = Array.from(accountIds);
    const assetList = Array.from(assetIds);
    const dynamicSeries: MixSeries[] = [
      ...accountList.map((id, i) => ({
        key: `acc:${id}`,
        label: humanizeId(id),
        color: ACCOUNT_PALETTE[i % ACCOUNT_PALETTE.length],
      })),
      ...assetList.map((id, i) => ({
        key: `ast:${id}`,
        label: `${humanizeId(id)} (asset)`,
        color: ACCOUNT_PALETTE[(accountList.length + i) % ACCOUNT_PALETTE.length],
      })),
    ];

    const points: MixDatum[] = steps.map((step, index) => {
      const datum: MixDatum = {
        index,
        year: step.year,
        age: step.age,
        totalAssets: scaleMoney(step.totalAssets, step, basis),
        totalDebt: scaleMoney(step.totalDebt, step, basis),
      };
      for (const id of accountList) {
        datum[`acc:${id}`] = Math.max(0, scaleMoney(step.balances[id] ?? 0, step, basis));
      }
      for (const id of assetList) {
        datum[`ast:${id}`] = Math.max(0, scaleMoney(step.assets[id] ?? 0, step, basis));
      }
      return datum;
    });

    const activeSeries = dynamicSeries.filter((item) =>
      points.some((p) => (p[item.key] ?? 0) > 1),
    );
    return { data: points, series: activeSeries };
  }, [steps, accountMeta, basis, mode]);

  const ticks = useMemo(() => evenTicks(data.length, 7), [data.length]);
  const maxIndex = Math.max(0, data.length - 1);

  if (data.length === 0) return null;

  return (
    <section className="chart-card" aria-label="Account and tax-bucket composition chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Asset &amp; tax-bucket composition</h2>
          <p className="chart-subtitle">
            Stacked assets across accounts and illiquid holdings · click any year to inspect
          </p>
        </div>
        <div className="segmented" role="group" aria-label="Composition grouping">
          <button
            type="button"
            className={mode === 'bucket' ? 'segmented-btn active' : 'segmented-btn'}
            onClick={() => setMode('bucket')}
          >
            By tax bucket
          </button>
          <button
            type="button"
            className={mode === 'account' ? 'segmented-btn active' : 'segmented-btn'}
            onClick={() => setMode('account')}
          >
            By account
          </button>
        </div>
      </div>

      <div className="fan-legend" aria-label="Composition legend">
        {series.map((item) => (
          <span className="fan-legend-item" key={item.key}>
            <span className="cf-swatch" style={{ background: item.color }} aria-hidden="true" />
            {item.label}
          </span>
        ))}
      </div>

      <div className="chart-body chart-body-clickable">
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart
            data={data}
            syncId="fuego-timeline"
            margin={{ top: 12, right: 16, left: 6, bottom: 4 }}
            onClick={(state) => {
              if (onSelectStep && typeof state?.activeTooltipIndex === 'number') {
                onSelectStep(state.activeTooltipIndex);
              }
            }}
          >
            <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="index"
              type="number"
              domain={[0, maxIndex]}
              ticks={ticks}
              tickFormatter={(idx: number) => {
                const p = data[idx];
                return p ? `${p.year} (${Math.round(p.age)})` : '';
              }}
              stroke={CHART_COLORS.muted}
              tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: CHART_COLORS.grid }}
            />
            <YAxis
              tickFormatter={(v: number) => formatCompactMoney(v, currency)}
              stroke={CHART_COLORS.muted}
              tick={{ fill: CHART_COLORS.muted, fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={66}
            />
            <Tooltip content={<MixTooltip series={series} currency={currency} />} />

            {selectedStepIndex !== null &&
            selectedStepIndex !== undefined &&
            selectedStepIndex >= 0 &&
            selectedStepIndex < data.length ? (
              <ReferenceLine
                x={selectedStepIndex}
                stroke={CHART_COLORS.accent}
                strokeWidth={1.6}
                strokeDasharray="3 3"
              />
            ) : null}

            {series.map((item) => (
              <Area
                key={item.key}
                type="monotone"
                dataKey={item.key}
                name={item.label}
                stackId="mix"
                stroke={item.color}
                fill={item.color}
                fillOpacity={0.62}
                strokeWidth={1.4}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="chart-footnote">
        {basis === 'nominal' ? 'Future nominal' : 'Real'} {currency} · excludes liabilities (see
        Net Worth for debt overlay)
      </div>
    </section>
  );
}
