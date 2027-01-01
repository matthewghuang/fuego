import type { MonteCarloSummary, SimStep, SimulationSummary } from '../engine/types';
import { formatAge, formatCompactMoney, formatPercent } from './format';
import { scaleMoney, type DisplayBasis } from './money';

export interface ScenarioInsight {
  id: string;
  tone: 'positive' | 'info' | 'warning' | 'negative';
  label: string;
  message: string;
  /** Optional step index so clicking the insight jumps straight to that year. */
  jumpStepIndex?: number;
}

export interface TimelineMilestoneItem {
  label: string;
  year: number;
  age: number;
  stepIndex: number;
  phase: string;
  color?: string;
}

export function extractTimelineMilestones(steps: SimStep[]): TimelineMilestoneItem[] {
  const out: TimelineMilestoneItem[] = [];
  const seen = new Set<string>();
  steps.forEach((step, stepIndex) => {
    for (const milestone of step.milestones) {
      const key = `${milestone.label}:${step.year}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        label: milestone.label,
        year: step.year,
        age: step.age,
        stepIndex,
        phase: step.phase,
        ...(milestone.color ? { color: milestone.color } : {}),
      });
    }
  });
  return out;
}

export function buildScenarioInsights(params: {
  steps: SimStep[];
  summary: SimulationSummary;
  monteCarlo?: MonteCarloSummary;
  currency: string;
  basis: DisplayBasis;
}): ScenarioInsight[] {
  const { steps, summary, monteCarlo, currency, basis } = params;
  if (steps.length === 0) return [];

  const insights: ScenarioInsight[] = [];

  // 1. Shortfall / Warning detection (highest priority if any step ran short)
  const firstUnfundedIndex = steps.findIndex((step) =>
    step.events.some(
      (ev) => ev.level === 'warn' && /unfunded|short|unable to fund/i.test(ev.message),
    ),
  );
  if (firstUnfundedIndex >= 0) {
    const step = steps[firstUnfundedIndex];
    insights.push({
      id: 'shortfall',
      tone: 'negative',
      label: 'Funding gap detected',
      message: `Shortfall warning triggered in ${step.year} (age ${formatAge(step.age)}). Click to inspect the cash-flow bridge.`,
      jumpStepIndex: firstUnfundedIndex,
    });
  }

  // 2. FIRE milestone readiness
  const retiredIdx = steps.findIndex((step) => step.phase === 'retired');
  const fullFireIdx =
    summary.fireAges.full !== null
      ? steps.findIndex((step) => step.age >= summary.fireAges.full! - 1e-6)
      : retiredIdx;

  if (fullFireIdx >= 0) {
    const step = steps[fullFireIdx];
    const startAge = steps[0].age;
    const yearsToFire = Math.max(0, Math.round(step.age - startAge));
    const liq = scaleMoney(step.liquidNetWorth, step, basis);
    insights.push({
      id: 'fire-readiness',
      tone: 'positive',
      label: 'FIRE trajectory',
      message: `Reaches ${
        summary.fireAges.full !== null ? 'Full FIRE' : 'retirement'
      } in ${step.year} (age ${formatAge(step.age)}, ${yearsToFire} yrs from start) with ${formatCompactMoney(liq, currency)} liquid.`,
      jumpStepIndex: fullFireIdx,
    });
  } else if (summary.fireAges.coast !== null) {
    const coastIdx = steps.findIndex((step) => step.age >= summary.fireAges.coast! - 1e-6);
    insights.push({
      id: 'coast-only',
      tone: 'warning',
      label: 'Coast FIRE reached',
      message: `Hits Coast FIRE at age ${formatAge(summary.fireAges.coast)}, but Full FIRE target is not reached before age ${formatAge(steps[steps.length - 1].age)}.`,
      ...(coastIdx >= 0 ? { jumpStepIndex: coastIdx } : {}),
    });
  }

  // 3. Pre-withdrawal working savings rate & peak effective tax rate
  let totalWorkingAfterTax = 0;
  let totalWorkingSpend = 0;
  let workingYears = 0;
  let peakTaxRate = 0;
  let peakTaxIdx = -1;

  steps.forEach((step, idx) => {
    const gross = step.activeIncome + step.passiveIncome;
    const spend = Object.values(step.expensesByBucket).reduce((sum, v) => sum + v, 0);
    const totalInflow = gross + step.portfolioWithdrawals;

    // Count pre-withdrawal working years (exclude Barista / retired portfolio-draw years).
    if (step.activeIncome > 1000 && step.portfolioWithdrawals < 100 && step.phase !== 'barista') {
      workingYears++;
      totalWorkingAfterTax += Math.max(0, gross - step.taxesPaid);
      totalWorkingSpend += spend;
    }
    if (totalInflow > 10000) {
      const eff = step.taxesPaid / totalInflow;
      if (eff > peakTaxRate && eff <= 0.65) {
        peakTaxRate = eff;
        peakTaxIdx = idx;
      }
    }
  });

  if (workingYears > 0 && totalWorkingAfterTax > 0) {
    const savingsRate = (totalWorkingAfterTax - totalWorkingSpend) / totalWorkingAfterTax;
    const peakTaxStep = peakTaxIdx >= 0 ? steps[peakTaxIdx] : undefined;
    insights.push({
      id: 'savings-tax',
      tone: savingsRate >= 0.35 ? 'positive' : savingsRate >= 0.1 ? 'info' : 'warning',
      label: 'Savings & taxes',
      message: `Avg pre-withdrawal savings rate is ${formatPercent(Math.max(-1, savingsRate), 1)} (${workingYears} yrs)${
        peakTaxStep && peakTaxRate > 0.01
          ? `; peak effective tax ${formatPercent(peakTaxRate, 1)} in ${peakTaxStep.year}.`
          : '.'
      }`,
      ...(peakTaxIdx >= 0 ? { jumpStepIndex: peakTaxIdx } : {}),
    });
  }

  // 4. Monte Carlo tail resilience (when running > 1 runs)
  if (monteCarlo) {
    const lastStep = steps[steps.length - 1];
    const p10End = scaleMoney(monteCarlo.endingNetWorthP10, lastStep, basis);
    const p50End = scaleMoney(monteCarlo.endingNetWorthP50, lastStep, basis);
    const tone =
      monteCarlo.successRate >= 0.9
        ? 'positive'
        : monteCarlo.successRate >= 0.75
          ? 'warning'
          : 'negative';
    insights.push({
      id: 'mc-resilience',
      tone,
      label: 'Monte Carlo stress',
      message: `${formatPercent(monteCarlo.successRate, 1)} funded across ${monteCarlo.runs.toLocaleString()} runs · P10 ending NW ${formatCompactMoney(p10End, currency)} vs. P50 ${formatCompactMoney(p50End, currency)}.`,
    });
  } else if (summary.lowestLiquidAge !== null) {
    const lowestIdx = steps.findIndex((s) => s.age === summary.lowestLiquidAge);
    const lowestVal =
      lowestIdx >= 0
        ? scaleMoney(steps[lowestIdx].liquidNetWorth, steps[lowestIdx], basis)
        : summary.lowestLiquidNetWorth;
    insights.push({
      id: 'liquidity-floor',
      tone: lowestVal < 10000 ? 'warning' : 'info',
      label: 'Liquidity floor',
      message: `Lowest liquid balance is ${formatCompactMoney(lowestVal, currency)} at age ${formatAge(summary.lowestLiquidAge)} (${
        lowestIdx >= 0 ? steps[lowestIdx].year : ''
      }). Switch to 100 runs to stress-test sequence risk.`,
      ...(lowestIdx >= 0 ? { jumpStepIndex: lowestIdx } : {}),
    });
  }

  return insights.slice(0, 4);
}
