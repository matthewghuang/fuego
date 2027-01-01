import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SimStep } from '../engine/types';
import { buildCashFlowSeries, type CashFlowPoint } from '../lib/chartData';
import { CHART_COLORS, expenseBucketColor } from '../lib/chartTheme';
import { formatAge, formatCompactMoney, formatCurrency } from '../lib/format';
import { scaleStepForDisplay, type DisplayBasis } from '../lib/money';

interface CashFlowChartProps {
  steps: SimStep[];
  currency: string;
  basis: DisplayBasis;
  onSelectStep?: (index: number) => void;
}
type CashFlowMode = 'buckets' | 'summary';

interface CashFlowDatum extends CashFlowPoint {
  taxesOut: number;
  debtServiceOut: number;
  totalExpensesOut: number;
  [key: string]: number | CashFlowPoint['expensesByBucket'] | string | undefined;
}

interface CashFlowTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: CashFlowDatum }>;
  currency: string;
  buckets: string[];
  mode: CashFlowMode;
}

function formatBucketLabel(bucket: string): string {
  const spaced = bucket.replace(/[_-]+/g, ' ').trim();
  if (!spaced) return bucket;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function hasNonZero(points: CashFlowPoint[], selector: (point: CashFlowPoint) => number): boolean {
  return points.some((point) => Math.abs(selector(point)) > 0.01);
}

function CashFlowTooltip({ active, payload, currency, buckets, mode }: CashFlowTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  const inflowRows = [
    { label: 'Active income', value: point.activeIncome, color: CHART_COLORS.activeIncome },
    {
      label: 'Passive / rental',
      value: point.passiveIncome,
      color: CHART_COLORS.passiveIncome,
    },
    {
      label: 'Portfolio withdrawals',
      value: point.portfolioWithdrawals,
      color: CHART_COLORS.withdrawals,
    },
  ].filter((row) => row.value > 0.01);

  const outflowRows = [
    { label: 'Taxes', value: point.taxes, color: CHART_COLORS.taxes },
    { label: 'Debt service', value: point.debtService, color: CHART_COLORS.debtService },
    ...(mode === 'summary'
      ? [{ label: 'Total expenses', value: point.totalExpenses, color: CHART_COLORS.totalExpenses }]
      : buckets.map((bucket, index) => ({
          label: formatBucketLabel(bucket),
          value: point.expensesByBucket[bucket] ?? 0,
          color: expenseBucketColor(index),
        }))),
  ].filter((row) => row.value > 0.01);

  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">
        {point.year} · age {formatAge(point.age)}
      </div>

      <div className="chart-tooltip-section">
        Inflows · {formatCurrency(point.totalInflows, currency)}
      </div>
      {inflowRows.length === 0 ? (
        <div className="chart-tooltip-row">
          <span>None</span>
          <strong>{formatCurrency(0, currency)}</strong>
        </div>
      ) : (
        inflowRows.map((row) => (
          <div className="chart-tooltip-row" key={row.label}>
            <span className="tooltip-key" style={{ background: row.color }} />
            {row.label}
            <strong>{formatCurrency(row.value, currency)}</strong>
          </div>
        ))
      )}

      <div className="chart-tooltip-section">
        Outflows · {formatCurrency(point.totalOutflows, currency)}
      </div>
      {outflowRows.length === 0 ? (
        <div className="chart-tooltip-row">
          <span>None</span>
          <strong>{formatCurrency(0, currency)}</strong>
        </div>
      ) : (
        outflowRows.map((row) => (
          <div className="chart-tooltip-row" key={row.label}>
            <span className="tooltip-key" style={{ background: row.color }} />
            {row.label}
            <strong>{formatCurrency(row.value, currency)}</strong>
          </div>
        ))
      )}

      <div className="chart-tooltip-total">
        <span>Net cash flow</span>
        <strong className={point.netCashFlow >= 0 ? 'tone-positive' : 'tone-negative'}>
          {formatCurrency(point.netCashFlow, currency)}
        </strong>
      </div>
    </div>
  );
}

export function CashFlowChart({ steps, currency, basis, onSelectStep }: CashFlowChartProps) {
  const [mode, setMode] = useState<CashFlowMode>('buckets');
  const scaledSteps = useMemo(
    () => (basis === 'real' ? steps : steps.map((s) => scaleStepForDisplay(s, basis))),
    [steps, basis],
  );
  const yearToStepIndex = useMemo(() => {
    const map = new Map<number, number>();
    steps.forEach((step, idx) => map.set(step.year, idx));
    return map;
  }, [steps]);
  const series = useMemo(() => buildCashFlowSeries(scaledSteps), [scaledSteps]);
  const activeBuckets = useMemo(
    () =>
      series.buckets.filter((bucket) =>
        hasNonZero(series.points, (point) => point.expensesByBucket[bucket] ?? 0),
      ),
    [series],
  );

  const presence = useMemo(
    () => ({
      activeIncome: hasNonZero(series.points, (point) => point.activeIncome),
      passiveIncome: hasNonZero(series.points, (point) => point.passiveIncome),
      portfolioWithdrawals: hasNonZero(series.points, (point) => point.portfolioWithdrawals),
      taxes: hasNonZero(series.points, (point) => point.taxes),
      debtService: hasNonZero(series.points, (point) => point.debtService),
      totalExpenses: hasNonZero(series.points, (point) => point.totalExpenses),
    }),
    [series.points],
  );

  const chartData = useMemo<CashFlowDatum[]>(
    () =>
      series.points.map((point) => {
        const datum: CashFlowDatum = {
          ...point,
          taxesOut: -point.taxes,
          debtServiceOut: -point.debtService,
          totalExpensesOut: -point.totalExpenses,
        };
        for (const bucket of activeBuckets) {
          datum[`expense__${bucket}`] = -(point.expensesByBucket[bucket] ?? 0);
        }
        return datum;
      }),
    [series.points, activeBuckets],
  );

  if (chartData.length === 0) return null;

  const inflowLegend = [
    presence.activeIncome && { label: 'Active income', color: CHART_COLORS.activeIncome },
    presence.passiveIncome && { label: 'Passive / rental', color: CHART_COLORS.passiveIncome },
    presence.portfolioWithdrawals && {
      label: 'Portfolio withdrawals',
      color: CHART_COLORS.withdrawals,
    },
  ].filter(Boolean) as Array<{ label: string; color: string }>;

  const outflowLegend = [
    presence.taxes && { label: 'Taxes', color: CHART_COLORS.taxes },
    presence.debtService && { label: 'Debt service', color: CHART_COLORS.debtService },
    ...(mode === 'summary'
      ? presence.totalExpenses
        ? [{ label: 'Expenses', color: CHART_COLORS.totalExpenses }]
        : []
      : activeBuckets.map((bucket, index) => ({
          label: formatBucketLabel(bucket),
          color: expenseBucketColor(index),
        }))),
  ].filter(Boolean) as Array<{ label: string; color: string }>;

  return (
    <section className="chart-card" aria-label="Cash flow breakdown chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Cash flow breakdown</h2>
          <p className="chart-subtitle">
            Annual inflows above zero and outflows below zero, aligned by year.{' '}
            {basis === 'nominal' ? 'Future nominal' : 'Real'} {currency} · click any bar to inspect.
          </p>
        </div>
        {activeBuckets.length > 1 && (
          <div className="filter-group" role="group" aria-label="Expense breakdown mode">
            <button
              type="button"
              className={`filter-button ${mode === 'buckets' ? 'filter-active' : ''}`}
              onClick={() => setMode('buckets')}
            >
              By bucket
            </button>
            <button
              type="button"
              className={`filter-button ${mode === 'summary' ? 'filter-active' : ''}`}
              onClick={() => setMode('summary')}
            >
              Summary
            </button>
          </div>
        )}
      </div>

      <div className="cf-legend" aria-label="Cash flow legend">
        <div className="cf-legend-group">
          <span className="cf-legend-label">Inflows (+)</span>
          {inflowLegend.map((item) => (
            <span className="cf-legend-item" key={item.label}>
              <span className="cf-swatch" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
          <span className="cf-legend-item">
            <span className="cf-swatch-line" aria-hidden="true" />
            Net cash flow
          </span>
        </div>
        {outflowLegend.length > 0 && (
          <div className="cf-legend-group">
            <span className="cf-legend-label">Outflows (−)</span>
            {outflowLegend.map((item) => (
              <span className="cf-legend-item" key={item.label}>
                <span className="cf-swatch" style={{ background: item.color }} />
                {item.label}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className={onSelectStep ? 'chart-body chart-body-clickable' : 'chart-body'}>
        <ResponsiveContainer width="100%" height={305}>
          <ComposedChart
            data={chartData}
            syncId="fuego-timeline"
            stackOffset="sign"
            barCategoryGap="16%"
            margin={{ top: 10, right: 14, left: 4, bottom: 2 }}
            onClick={(state) => {
              if (!onSelectStep || typeof state?.activeTooltipIndex !== 'number') return;
              const pt = chartData[state.activeTooltipIndex];
              if (!pt) return;
              const idx = yearToStepIndex.get(pt.year);
              if (idx !== undefined) onSelectStep(idx);
            }}
          >
            <CartesianGrid stroke={CHART_COLORS.grid} strokeOpacity={0.55} vertical={false} />
            <XAxis
              dataKey="year"
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              minTickGap={24}
            />
            <YAxis
              tickFormatter={(value: number) => formatCompactMoney(value, currency)}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={68}
            />
            <Tooltip
              content={
                <CashFlowTooltip
                  currency={currency}
                  buckets={activeBuckets}
                  mode={mode}
                />
              }
              cursor={{ fill: 'var(--fg)', fillOpacity: 0.06 }}
            />

            {presence.activeIncome && (
              <Bar
                stackId="cf"
                dataKey="activeIncome"
                name="Active income"
                fill={CHART_COLORS.activeIncome}
                maxBarSize={18}
                isAnimationActive={false}
              />
            )}
            {presence.passiveIncome && (
              <Bar
                stackId="cf"
                dataKey="passiveIncome"
                name="Passive / rental"
                fill={CHART_COLORS.passiveIncome}
                maxBarSize={18}
                isAnimationActive={false}
              />
            )}
            {presence.portfolioWithdrawals && (
              <Bar
                stackId="cf"
                dataKey="portfolioWithdrawals"
                name="Portfolio withdrawals"
                fill={CHART_COLORS.withdrawals}
                maxBarSize={18}
                isAnimationActive={false}
              />
            )}

            {presence.taxes && (
              <Bar
                stackId="cf"
                dataKey="taxesOut"
                name="Taxes"
                fill={CHART_COLORS.taxes}
                fillOpacity={0.88}
                maxBarSize={18}
                isAnimationActive={false}
              />
            )}
            {presence.debtService && (
              <Bar
                stackId="cf"
                dataKey="debtServiceOut"
                name="Debt service"
                fill={CHART_COLORS.debtService}
                fillOpacity={0.9}
                maxBarSize={18}
                isAnimationActive={false}
              />
            )}
            {mode === 'summary'
              ? presence.totalExpenses && (
                  <Bar
                    stackId="cf"
                    dataKey="totalExpensesOut"
                    name="Expenses"
                    fill={CHART_COLORS.totalExpenses}
                    fillOpacity={0.86}
                    maxBarSize={18}
                    isAnimationActive={false}
                  />
                )
              : activeBuckets.map((bucket, index) => (
                  <Bar
                    key={bucket}
                    stackId="cf"
                    dataKey={`expense__${bucket}`}
                    name={formatBucketLabel(bucket)}
                    fill={expenseBucketColor(index)}
                    fillOpacity={0.86}
                    maxBarSize={18}
                    isAnimationActive={false}
                  />
                ))}

            <ReferenceLine y={0} stroke="var(--fg)" strokeOpacity={0.35} strokeWidth={1.4} />
            <Line
              type="monotone"
              dataKey="netCashFlow"
              name="Net cash flow"
              stroke="var(--surface-2)"
              strokeWidth={4.2}
              dot={false}
              activeDot={false}
              legendType="none"
              tooltipType="none"
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="netCashFlow"
              name="Net cash flow"
              stroke={CHART_COLORS.net}
              strokeWidth={2}
              strokeDasharray="4 3"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-footnote">
        Real {currency} · {chartData.length} years · cool bars above $0 are inflows, warm bars below
        $0 are outflows, dashed line is net cash flow
      </div>
    </section>
  );
}
