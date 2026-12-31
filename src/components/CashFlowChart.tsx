import { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SimStep } from '../engine/types';
import { buildCashFlowSeries, type CashFlowPoint } from '../lib/chartData';
import { CHART_COLORS, SERIES_COLORS } from '../lib/chartTheme';
import { formatAge, formatCompactMoney, formatCurrency } from '../lib/format';

interface CashFlowChartProps {
  steps: SimStep[];
  currency: string;
}

interface CashFlowDatum extends CashFlowPoint {
  taxesOut: number;
  debtServiceOut: number;
  [key: string]: number | CashFlowPoint['expensesByBucket'] | string | undefined;
}

interface CashFlowTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: CashFlowDatum }>;
  currency: string;
  buckets: string[];
}

function CashFlowTooltip({ active, payload, currency, buckets }: CashFlowTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">
        {point.year} · age {formatAge(point.age)}
      </div>
      <div className="chart-tooltip-section">Inflows</div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.activeIncome }} />
        Active income
        <strong>{formatCurrency(point.activeIncome, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.passiveIncome }} />
        Passive / rental income
        <strong>{formatCurrency(point.passiveIncome, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.withdrawals }} />
        Portfolio withdrawals
        <strong>{formatCurrency(point.portfolioWithdrawals, currency)}</strong>
      </div>
      <div className="chart-tooltip-section">Outflows</div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.taxes }} />
        Taxes
        <strong>{formatCurrency(point.taxes, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span className="tooltip-key" style={{ background: CHART_COLORS.debtService }} />
        Debt service
        <strong>{formatCurrency(point.debtService, currency)}</strong>
      </div>
      {buckets.map((bucket, index) => (
        <div className="chart-tooltip-row" key={bucket}>
          <span
            className="tooltip-key"
            style={{ background: SERIES_COLORS[(index + 1) % SERIES_COLORS.length] }}
          />
          {bucket}
          <strong>{formatCurrency(point.expensesByBucket[bucket] ?? 0, currency)}</strong>
        </div>
      ))}
      <div className="chart-tooltip-total">
        <span>Net cash flow</span>
        <strong
          className={point.netCashFlow >= 0 ? 'tone-positive' : 'tone-negative'}
        >
          {formatCurrency(point.netCashFlow, currency)}
        </strong>
      </div>
    </div>
  );
}

const EXPENSE_COLORS = [
  'var(--c2)',
  'var(--c6)',
  'var(--c7)',
  'var(--c8)',
  'var(--c4)',
  'var(--c1)',
];

export function CashFlowChart({ steps, currency }: CashFlowChartProps) {
  const series = useMemo(() => buildCashFlowSeries(steps), [steps]);
  const chartData = useMemo<CashFlowDatum[]>(
    () =>
      series.points.map((point) => {
        const datum: CashFlowDatum = {
          ...point,
          taxesOut: -point.taxes,
          debtServiceOut: -point.debtService,
        };
        for (const bucket of series.buckets) {
          datum[`expense__${bucket}`] = -(point.expensesByBucket[bucket] ?? 0);
        }
        return datum;
      }),
    [series],
  );

  if (chartData.length === 0) return null;

  return (
    <section className="chart-card" aria-label="Cash flow breakdown chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Cash flow breakdown</h2>
          <p className="chart-subtitle">
            Inflows stack above zero; taxes, debt service, and expense buckets stack below zero.
            Real {currency}, aggregated by calendar year.
          </p>
        </div>
      </div>

      <div className="chart-body">
        <ResponsiveContainer width="100%" height={340}>
          <ComposedChart data={chartData} margin={{ top: 10, right: 14, left: 4, bottom: 0 }}>
            <CartesianGrid stroke={CHART_COLORS.grid} strokeOpacity={0.55} vertical={false} />
            <ReferenceLine y={0} stroke="var(--border)" strokeWidth={1.2} />
            <XAxis
              dataKey="year"
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              minTickGap={22}
            />
            <YAxis
              tickFormatter={(value: number) => formatCompactMoney(value, currency)}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={68}
            />
            <Tooltip
              content={<CashFlowTooltip currency={currency} buckets={series.buckets} />}
              cursor={{ fill: 'var(--surface-3)', fillOpacity: 0.45 }}
            />
            <Legend
              verticalAlign="bottom"
              height={42}
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: 11, color: 'var(--muted)', lineHeight: '18px' }}
            />

            <Bar
              stackId="in"
              dataKey="activeIncome"
              name="Active income"
              fill={CHART_COLORS.activeIncome}
              isAnimationActive={false}
            />
            <Bar
              stackId="in"
              dataKey="passiveIncome"
              name="Passive / rental income"
              fill={CHART_COLORS.passiveIncome}
              isAnimationActive={false}
            />
            <Bar
              stackId="in"
              dataKey="portfolioWithdrawals"
              name="Portfolio withdrawals"
              fill={CHART_COLORS.withdrawals}
              isAnimationActive={false}
            />

            <Bar
              stackId="out"
              dataKey="taxesOut"
              name="Taxes"
              fill={CHART_COLORS.taxes}
              fillOpacity={0.9}
              isAnimationActive={false}
            />
            <Bar
              stackId="out"
              dataKey="debtServiceOut"
              name="Debt service"
              fill={CHART_COLORS.debtService}
              fillOpacity={0.9}
              isAnimationActive={false}
            />
            {series.buckets.map((bucket, index) => (
              <Bar
                key={bucket}
                stackId="out"
                dataKey={`expense__${bucket}`}
                name={`Expense: ${bucket}`}
                fill={EXPENSE_COLORS[index % EXPENSE_COLORS.length]}
                fillOpacity={0.82}
                isAnimationActive={false}
              />
            ))}
            <Line
              type="monotone"
              dataKey="netCashFlow"
              name="Net cash flow"
              stroke={CHART_COLORS.net}
              strokeWidth={1.8}
              strokeDasharray="4 4"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
