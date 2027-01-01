import type { SimStep, SimulationSummary } from '../engine/types';
import { formatAge, formatCompactMoney, formatPercent } from '../lib/format';
import { scaleMoney, type DisplayBasis } from '../lib/money';
import { PinIcon, XIcon } from './Icons';

interface ComparisonMatrixProps {
  activeLabel: string;
  activeSummary: SimulationSummary;
  activeSteps: SimStep[];
  baselineLabel: string;
  baselineSummary: SimulationSummary;
  baselineSteps: SimStep[];
  currency: string;
  basis: DisplayBasis;
  onUnpin: () => void;
}

function scaledEnding(steps: SimStep[], summary: SimulationSummary, basis: DisplayBasis) {
  if (basis === 'real' || steps.length === 0) {
    return {
      endingNw: summary.endingNetWorth,
      peakLiq: summary.peakLiquidNetWorth,
      lowestLiq: summary.lowestLiquidNetWorth,
    };
  }
  const last = steps[steps.length - 1];
  let peakLiq = -Infinity;
  let lowestLiq = Infinity;
  for (const s of steps) {
    const val = scaleMoney(s.liquidNetWorth, s, basis);
    if (val > peakLiq) peakLiq = val;
    if (val < lowestLiq) lowestLiq = val;
  }
  return {
    endingNw: scaleMoney(last.totalNetWorth, last, basis),
    peakLiq: Number.isFinite(peakLiq) ? peakLiq : 0,
    lowestLiq: Number.isFinite(lowestLiq) ? lowestLiq : 0,
  };
}

interface CompareRow {
  label: string;
  activeText: string;
  baseText: string;
  deltaText: string;
  tone: 'positive' | 'negative' | 'neutral';
}

function ageCompareRow(
  label: string,
  active: number | null,
  base: number | null,
): CompareRow {
  const activeText = active !== null ? `Age ${formatAge(active)}` : '—';
  const baseText = base !== null ? `Age ${formatAge(base)}` : '—';
  if (active === null || base === null) {
    return { label, activeText, baseText, deltaText: '—', tone: 'neutral' };
  }
  const diff = active - base;
  if (Math.abs(diff) < 0.05) {
    return { label, activeText, baseText, deltaText: 'No change', tone: 'neutral' };
  }
  const sign = diff > 0 ? '+' : '';
  return {
    label,
    activeText,
    baseText,
    deltaText: `${sign}${diff.toFixed(Math.abs(diff) < 10 && !Number.isInteger(diff) ? 1 : 0)} yrs`,
    tone: diff < 0 ? 'positive' : 'negative',
  };
}

function moneyCompareRow(
  label: string,
  active: number,
  base: number,
  currency: string,
): CompareRow {
  const diff = active - base;
  const tone = Math.abs(diff) < 1 ? 'neutral' : diff > 0 ? 'positive' : 'negative';
  const sign = diff > 0 ? '+' : '';
  return {
    label,
    activeText: formatCompactMoney(active, currency),
    baseText: formatCompactMoney(base, currency),
    deltaText: Math.abs(diff) < 1 ? 'No change' : `${sign}${formatCompactMoney(diff, currency)}`,
    tone,
  };
}

export function ComparisonMatrix({
  activeLabel,
  activeSummary,
  activeSteps,
  baselineLabel,
  baselineSummary,
  baselineSteps,
  currency,
  basis,
  onUnpin,
}: ComparisonMatrixProps) {
  const act = scaledEnding(activeSteps, activeSummary, basis);
  const base = scaledEnding(baselineSteps, baselineSummary, basis);
  const successDiff = (activeSummary.successRate - baselineSummary.successRate) * 100;

  const rows: CompareRow[] = [
    ageCompareRow('Full FIRE age', activeSummary.fireAges.full, baselineSummary.fireAges.full),
    ageCompareRow('Coast FIRE age', activeSummary.fireAges.coast, baselineSummary.fireAges.coast),
    {
      label: 'Success rate',
      activeText: formatPercent(activeSummary.successRate, 1),
      baseText: formatPercent(baselineSummary.successRate, 1),
      deltaText:
        Math.abs(successDiff) < 0.05
          ? 'No change'
          : `${successDiff > 0 ? '+' : ''}${successDiff.toFixed(1)}%`,
      tone:
        Math.abs(successDiff) < 0.05 ? 'neutral' : successDiff > 0 ? 'positive' : 'negative',
    },
    moneyCompareRow('Ending net worth', act.endingNw, base.endingNw, currency),
    moneyCompareRow('Peak liquid', act.peakLiq, base.peakLiq, currency),
    moneyCompareRow('Lowest liquid', act.lowestLiq, base.lowestLiq, currency),
    ageCompareRow('Debt-free age', activeSummary.debtFreeAge, baselineSummary.debtFreeAge),
  ];

  return (
    <section className="chart-card compare-card" aria-label="Scenario A versus B comparison table">
      <div className="compare-header">
        <div className="compare-title-wrap">
          <PinIcon size={14} />
          <h2 className="chart-title">Scenario Comparison</h2>
          <span className="compare-pill">{activeLabel}</span>
          <span className="compare-vs">vs.</span>
          <span className="compare-pill compare-pill-base">{baselineLabel}</span>
        </div>
        <button
          type="button"
          className="ghost-button compact-button"
          onClick={onUnpin}
          title="Clear pinned comparison baseline"
        >
          <XIcon size={12} />
          Unpin
        </button>
      </div>

      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">Active</th>
              <th className="num">Pinned Baseline</th>
              <th className="num">Delta</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="num mono strong">{row.activeText}</td>
                <td className="num mono muted">{row.baseText}</td>
                <td className="num">
                  {row.tone === 'neutral' ? (
                    <span className="compare-neutral">{row.deltaText}</span>
                  ) : (
                    <span className={`delta-badge delta-${row.tone}`}>{row.deltaText}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
