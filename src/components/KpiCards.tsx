import type { FireMode, SimulationResult } from '../engine/types';
import { formatAge, formatCompactMoney, formatCurrency, formatPercent } from '../lib/format';

interface KpiCardsProps {
  result: SimulationResult;
  currency: string;
}

const MODE_LABELS: Array<{ mode: FireMode; label: string }> = [
  { mode: 'lean', label: 'Lean' },
  { mode: 'full', label: 'Full' },
  { mode: 'fat', label: 'Fat' },
  { mode: 'coast', label: 'Coast' },
  { mode: 'barista', label: 'Barista' },
  { mode: 'flamingo', label: 'Flamingo' },
];

export function KpiCards({ result, currency }: KpiCardsProps) {
  const { summary } = result;
  const isMonteCarlo = summary.totalRuns > 1;
  const successTone =
    summary.successRate >= 0.9 ? 'positive' : summary.successRate >= 0.7 ? 'warning' : 'negative';

  return (
    <div className="kpi-grid">
      <article className="kpi-card kpi-fire-ages" aria-label="FIRE ages by mode">
        <div className="kpi-label">FIRE age by mode</div>
        <div className="fire-age-grid">
          {MODE_LABELS.map(({ mode, label }) => (
            <div className={`fire-age-item fire-age-${mode}`} key={mode}>
              <span className="fire-age-label">{label}</span>
              <span className="fire-age-value">{formatAge(summary.fireAges[mode])}</span>
            </div>
          ))}
        </div>
        <div className="kpi-sub">Age when liquid net worth first meets each target</div>
      </article>

      <article className="kpi-card" aria-label="Success rate">
        <div className="kpi-label">Success rate</div>
        <div className={`kpi-value tone-${successTone}`}>{formatPercent(summary.successRate, 1)}</div>
        <div className="kpi-sub">
          {summary.successfulRuns} of {summary.totalRuns} {isMonteCarlo ? 'Monte Carlo runs' : 'run'} fully funded
        </div>
      </article>

      <article className="kpi-card" aria-label="Ending net worth">
        <div className="kpi-label">Ending net worth</div>
        <div className="kpi-value" title={formatCurrency(summary.endingNetWorth, currency)}>
          {formatCompactMoney(summary.endingNetWorth, currency)}
        </div>
        <div className="kpi-sub">
          Liquid {formatCompactMoney(summary.endingLiquidNetWorth, currency)} · Debt{' '}
          {formatCompactMoney(summary.endingTotalDebt, currency)}
        </div>
      </article>

      <article className="kpi-card" aria-label="Peak liquid net worth">
        <div className="kpi-label">Peak liquid</div>
        <div className="kpi-value" title={formatCurrency(summary.peakLiquidNetWorth, currency)}>
          {formatCompactMoney(summary.peakLiquidNetWorth, currency)}
        </div>
        <div className="kpi-sub">
          {summary.peakLiquidAge !== null ? `at age ${formatAge(summary.peakLiquidAge)}` : 'No steps'}
        </div>
      </article>

      <article className="kpi-card" aria-label="Lowest liquid net worth">
        <div className="kpi-label">Lowest liquid</div>
        <div className="kpi-value" title={formatCurrency(summary.lowestLiquidNetWorth, currency)}>
          {formatCompactMoney(summary.lowestLiquidNetWorth, currency)}
        </div>
        <div className="kpi-sub">
          {summary.lowestLiquidAge !== null ? `at age ${formatAge(summary.lowestLiquidAge)}` : 'No steps'}
        </div>
      </article>

      <article className="kpi-card" aria-label="Debt-free age">
        <div className="kpi-label">Debt-free age</div>
        <div className="kpi-value">
          {summary.debtFreeAge !== null ? formatAge(summary.debtFreeAge) : '—'}
        </div>
        <div className="kpi-sub">
          {summary.debtFreeAge !== null ? 'First step with zero total debt' : 'Debt remains at horizon'}
        </div>
      </article>
    </div>
  );
}
