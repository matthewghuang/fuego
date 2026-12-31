import type { Milestone, SimStep } from '../engine/types';

export interface PhaseBand {
  phase: string;
  start: number;
  end: number;
}

/** Returns up to maxTicks evenly spaced integer indices, including first and last. */
export function evenTicks(count: number, maxTicks: number = 7): number[] {
  if (count <= 0) return [];
  if (count <= maxTicks) return Array.from({ length: count }, (_, index) => index);
  const ticks: number[] = [];
  for (let tick = 0; tick < maxTicks; tick++) {
    const index = Math.round((tick * (count - 1)) / (maxTicks - 1));
    if (ticks[ticks.length - 1] !== index) ticks.push(index);
  }
  return ticks;
}

/** Builds contiguous phase bands over step indices for chart background shading. */
export function buildPhaseBands(steps: SimStep[]): PhaseBand[] {
  const bands: PhaseBand[] = [];
  for (let index = 0; index < steps.length; index++) {
    const phase = steps[index].phase;
    const previous = bands[bands.length - 1];
    if (previous && previous.phase === phase) {
      previous.end = index;
    } else {
      bands.push({ phase, start: index, end: index });
    }
  }
  return bands;
}

export interface MilestonePin extends Milestone {
  index: number;
}

export function collectMilestonePins(steps: SimStep[]): MilestonePin[] {
  const pins: MilestonePin[] = [];
  steps.forEach((step, index) => {
    for (const milestone of step.milestones) pins.push({ ...milestone, index });
  });
  return pins;
}

export interface CashFlowPoint {
  index: number;
  year: number;
  age: number;
  activeIncome: number;
  passiveIncome: number;
  portfolioWithdrawals: number;
  taxes: number;
  debtService: number;
  expensesByBucket: Record<string, number>;
  totalExpenses: number;
  totalInflows: number;
  totalOutflows: number;
  netCashFlow: number;
}

export interface CashFlowSeries {
  points: CashFlowPoint[];
  buckets: string[];
}

/** Aggregates step cash flows by calendar year so monthly runs stay readable. */
export function buildCashFlowSeries(steps: SimStep[]): CashFlowSeries {
  const buckets = new Set<string>();
  const byYear = new Map<number, CashFlowPoint>();

  for (const step of steps) {
    let point = byYear.get(step.year);
    if (!point) {
      point = {
        index: byYear.size,
        year: step.year,
        age: step.age,
        activeIncome: 0,
        passiveIncome: 0,
        portfolioWithdrawals: 0,
        taxes: 0,
        debtService: 0,
        expensesByBucket: {},
        totalExpenses: 0,
        totalInflows: 0,
        totalOutflows: 0,
        netCashFlow: 0,
      };
      byYear.set(step.year, point);
    }
    point.activeIncome += step.activeIncome;
    point.passiveIncome += step.passiveIncome;
    point.portfolioWithdrawals += step.portfolioWithdrawals;
    point.taxes += step.taxesPaid;
    point.debtService += step.debtPayments;
    for (const [bucket, amount] of Object.entries(step.expensesByBucket)) {
      buckets.add(bucket);
      point.expensesByBucket[bucket] = (point.expensesByBucket[bucket] ?? 0) + amount;
      point.totalExpenses += amount;
    }
  }

  const points = [...byYear.values()];
  for (const point of points) {
    point.totalInflows = point.activeIncome + point.passiveIncome + point.portfolioWithdrawals;
    point.totalOutflows = point.taxes + point.debtService + point.totalExpenses;
    point.netCashFlow = point.totalInflows - point.totalOutflows;
  }
  return { points, buckets: [...buckets] };
}
