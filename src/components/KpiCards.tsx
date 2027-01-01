import type { FireMode, SimStep, SimulationSummary } from '../engine/types';
import { formatAge, formatCompactMoney, formatCurrency, formatPercent } from '../lib/format';
import { scaleMoney, type DisplayBasis } from '../lib/money';

interface KpiCardsProps {
  summary: SimulationSummary;
  steps: SimStep[];
  currency: string;
  basis: DisplayBasis;
  baselineSummary?: SimulationSummary | null;
  baselineSteps?: SimStep[] | null;
}

const MODE_LABELS: Array<{ mode: FireMode; label: string }> = [
  { mode: 'lean', label: 'Lean' },
  { mode: 'full', label: 'Full' },
  { mode: 'fat', label: 'Fat' },
  { mode: 'coast', label: 'Coast' },
  { mode: 'barista', label: 'Barista' },
  { mode: 'flamingo', label: 'Flamingo' },
];

function summaryMetricForBasis(
  summary: SimulationSummary,
  steps: SimStep[],
  basis: DisplayBasis,
): {
  endingNetWorth: number;
  endingLiquid: number;
  endingDebt: number;
  peakLiquid: number;
  lowestLiquid: number;
} {
  if (basis === 'real' || steps.length === 0) {
    return {
      endingNetWorth: summary.endingNetWorth,
      endingLiquid: summary.endingLiquidNetWorth,
      endingDebt: summary.endingTotalDebt,
      peakLiquid: summary.peakLiquidNetWorth,
      lowestLiquid: summary.lowestLiquidNetWorth,
    };
  }
  const last = steps[steps.length - 1];
  let peakLiquid = -Infinity;
  let lowestLiquid = Infinity;
  for (const step of steps) {
    const scaled = scaleMoney(step.liquidNetWorth, step, basis);
    if (scaled > peakLiquid) peakLiquid = scaled;
    if (scaled < lowestLiquid) lowestLiquid = scaled;
  }
  return {
    endingNetWorth: scaleMoney(last.totalNetWorth, last, basis),
    endingLiquid: scaleMoney(last.liquidNetWorth, last, basis),
    endingDebt: scaleMoney(last.totalDebt, last, basis),
    peakLiquid: Number.isFinite(peakLiquid) ? peakLiquid : 0,
    lowestLiquid: Number.isFinite(lowestLiquid) ? lowestLiquid : 0,
  };
}

function AgeDeltaBadge({
  current,
  baseline,
}: {
  current: number | null;
  baseline: number | null | undefined;
}) {
  if (baseline === undefined || current === null || baseline === null) return null;
  const delta = current - baseline;
  if (Math.abs(delta) < 0.05) return null;
  // Earlier FIRE / debt-free age is better (positive tone).
  const tone = delta < 0 ? 'positive' : 'negative';
  const sign = delta > 0 ? '+' : '';
  return (
    <span className={`delta-badge delta-${tone}`}>
      {sign}
      {delta.toFixed(Math.abs(delta) < 10 && !Number.isInteger(delta) ? 1 : 0)}y
    </span>
  );
}

function MoneyDeltaBadge({
  current,
  baseline,
  currency,
}: {
  current: number;
  baseline: number | undefined;
  currency: string;
}) {
  if (baseline === undefined) return null;
  const delta = current - baseline;
  if (Math.abs(delta) < 1) return null;
  const tone = delta > 0 ? 'positive' : 'negative';
  const sign = delta > 0 ? '+' : '';
  return (
    <span className={`delta-badge delta-${tone}`} title={formatCurrency(delta, currency)}>
      {sign}
      {formatCompactMoney(delta, currency)}
    </span>
  );
}

function PercentDeltaBadge({
  current,
  baseline,
}: {
  current: number;
  baseline: number | undefined;
}) {
  if (baseline === undefined) return null;
  const delta = (current - baseline) * 100;
  if (Math.abs(delta) < 0.05) return null;
  const tone = delta > 0 ? 'positive' : 'negative';
  const sign = delta > 0 ? '+' : '';
  return (
    <span className={`delta-badge delta-${tone}`}>
      {sign}
      {delta.toFixed(1)}%
    </span>
  );
}

export function StickyKpiRibbon({
  summary,
  steps,
  currency,
  basis,
  baselineSummary,
  baselineSteps,
}: KpiCardsProps) {
  const metrics = summaryMetricForBasis(summary, steps, basis);
  const baseMetrics =
    baselineSummary && baselineSteps
      ? summaryMetricForBasis(baselineSummary, baselineSteps, basis)
      : undefined;
  const successTone =
    summary.successRate >= 0.9 ? 'positive' : summary.successRate >= 0.7 ? 'warning' : 'negative';

  return (
    <div className="sticky-kpi-ribbon" aria-label="Key metrics summary">
      <div className="ribbon-metric">
        <span className="ribbon-label">Full FIRE</span>
        <span className="ribbon-val">
          {summary.fireAges.full !== null ? `Age ${formatAge(summary.fireAges.full)}` : '—'}
          <AgeDeltaBadge
            current={summary.fireAges.full}
            baseline={baselineSummary?.fireAges.full}
          />
        </span>
      </div>
      <div className="ribbon-metric">
        <span className="ribbon-label">Coast</span>
        <span className="ribbon-val">
          {summary.fireAges.coast !== null ? `Age ${formatAge(summary.fireAges.coast)}` : '—'}
          <AgeDeltaBadge
            current={summary.fireAges.coast}
            baseline={baselineSummary?.fireAges.coast}
          />
        </span>
      </div>
      <div className="ribbon-metric">
        <span className="ribbon-label">Success</span>
        <span className={`ribbon-val tone-${successTone}`}>
          {formatPercent(summary.successRate, 1)}
          <PercentDeltaBadge
            current={summary.successRate}
            baseline={baselineSummary?.successRate}
          />
        </span>
      </div>
      <div className="ribbon-metric">
        <span className="ribbon-label">Ending NW</span>
        <span className="ribbon-val">
          {formatCompactMoney(metrics.endingNetWorth, currency)}
          <MoneyDeltaBadge
            current={metrics.endingNetWorth}
            baseline={baseMetrics?.endingNetWorth}
            currency={currency}
          />
        </span>
      </div>
      <div className="ribbon-metric">
        <span className="ribbon-label">Debt-free</span>
        <span className="ribbon-val">
          {summary.debtFreeAge !== null ? `Age ${formatAge(summary.debtFreeAge)}` : '—'}
          <AgeDeltaBadge
            current={summary.debtFreeAge}
            baseline={baselineSummary?.debtFreeAge}
          />
        </span>
      </div>
    </div>
  );
}

export function KpiCards({
  summary,
  steps,
  currency,
  basis,
  baselineSummary,
  baselineSteps,
}: KpiCardsProps) {
  const isMonteCarlo = summary.totalRuns > 1;
  const successTone =
    summary.successRate >= 0.9 ? 'positive' : summary.successRate >= 0.7 ? 'warning' : 'negative';
  const metrics = summaryMetricForBasis(summary, steps, basis);
  const baseMetrics =
    baselineSummary && baselineSteps
      ? summaryMetricForBasis(baselineSummary, baselineSteps, basis)
      : undefined;

  return (
    <div className="kpi-grid">
      <article className="kpi-card kpi-fire-ages" aria-label="FIRE ages by mode">
        <div className="kpi-label">FIRE age by mode</div>
        <div className="fire-age-grid">
          {MODE_LABELS.map(({ mode, label }) => (
            <div className={`fire-age-item fire-age-${mode}`} key={mode}>
              <span className="fire-age-label">{label}</span>
              <span className="fire-age-value">
                {formatAge(summary.fireAges[mode])}
                <AgeDeltaBadge
                  current={summary.fireAges[mode]}
                  baseline={baselineSummary?.fireAges[mode]}
                />
              </span>
            </div>
          ))}
        </div>
        <div className="kpi-sub">Age when liquid net worth first meets each target</div>
      </article>

      <article className="kpi-card" aria-label="Success rate">
        <div className="kpi-label">Success rate</div>
        <div className={`kpi-value tone-${successTone}`}>
          {formatPercent(summary.successRate, 1)}
          <PercentDeltaBadge
            current={summary.successRate}
            baseline={baselineSummary?.successRate}
          />
        </div>
        <div className="kpi-sub">
          {summary.successfulRuns} of {summary.totalRuns}{' '}
          {isMonteCarlo ? 'Monte Carlo runs' : 'run'} fully funded
        </div>
      </article>

      <article className="kpi-card" aria-label="Ending net worth">
        <div className="kpi-label">
          Ending net worth {basis === 'nominal' ? '(future $)' : ''}
        </div>
        <div className="kpi-value" title={formatCurrency(metrics.endingNetWorth, currency)}>
          {formatCompactMoney(metrics.endingNetWorth, currency)}
          <MoneyDeltaBadge
            current={metrics.endingNetWorth}
            baseline={baseMetrics?.endingNetWorth}
            currency={currency}
          />
        </div>
        <div className="kpi-sub">
          Liquid {formatCompactMoney(metrics.endingLiquid, currency)} · Debt{' '}
          {formatCompactMoney(metrics.endingDebt, currency)}
        </div>
      </article>

      <article className="kpi-card" aria-label="Peak liquid net worth">
        <div className="kpi-label">Peak liquid</div>
        <div className="kpi-value" title={formatCurrency(metrics.peakLiquid, currency)}>
          {formatCompactMoney(metrics.peakLiquid, currency)}
          <MoneyDeltaBadge
            current={metrics.peakLiquid}
            baseline={baseMetrics?.peakLiquid}
            currency={currency}
          />
        </div>
        <div className="kpi-sub">
          {summary.peakLiquidAge !== null ? `at age ${formatAge(summary.peakLiquidAge)}` : 'No steps'}
        </div>
      </article>

      <article className="kpi-card" aria-label="Lowest liquid net worth">
        <div className="kpi-label">Lowest liquid</div>
        <div className="kpi-value" title={formatCurrency(metrics.lowestLiquid, currency)}>
          {formatCompactMoney(metrics.lowestLiquid, currency)}
          <MoneyDeltaBadge
            current={metrics.lowestLiquid}
            baseline={baseMetrics?.lowestLiquid}
            currency={currency}
          />
        </div>
        <div className="kpi-sub">
          {summary.lowestLiquidAge !== null
            ? `at age ${formatAge(summary.lowestLiquidAge)}`
            : 'No steps'}
        </div>
      </article>

      <article className="kpi-card" aria-label="Debt-free age">
        <div className="kpi-label">Debt-free age</div>
        <div className="kpi-value">
          {summary.debtFreeAge !== null ? formatAge(summary.debtFreeAge) : '—'}
          <AgeDeltaBadge
            current={summary.debtFreeAge}
            baseline={baselineSummary?.debtFreeAge}
          />
        </div>
        <div className="kpi-sub">
          {summary.debtFreeAge !== null
            ? 'First step with zero total debt'
            : 'Debt remains at horizon'}
        </div>
      </article>
    </div>
  );
}
