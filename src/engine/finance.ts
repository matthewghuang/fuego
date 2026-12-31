import type { AllocationWeights, MarketAssumption, TaxConfig } from './types';

export const DEFAULT_START_YEAR = 2026;
export const DEFAULT_INFLATION_RATE = 0.025;
export const DEFAULT_SWR = 0.04;
export const DEFAULT_SEED = 42;
export const DEFAULT_RETIREMENT_AGE = 65;
export const DEFAULT_TAX_FLAT_RATE = 0.2;
export const DEFAULT_FIRE_LEAN_FACTOR = 0.7;
export const DEFAULT_FIRE_FAT_FACTOR = 1.5;
export const DEFAULT_BARISTA_INCOME_FACTOR = 0.3;
export const EPSILON = 1e-7;

export const DEFAULT_MARKET: Record<string, MarketAssumption> = {
  equities: { expectedReturn: 0.065, volatility: 0.17 },
  bonds: { expectedReturn: 0.025, volatility: 0.06 },
  cash: { expectedReturn: 0.01, volatility: 0.01 },
};

export const DEFAULT_ALLOCATION: AllocationWeights = { equities: 0.8, bonds: 0.2 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundAge(age: number): number {
  return Math.round(age * 10000) / 10000;
}

export function deepClone<T>(value: T): T {
  return structuredClone(value);
}

export function assertFinite(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number.`);
  }
}

export function assertNonNegative(value: unknown, name: string): asserts value is number {
  assertFinite(value, name);
  if (value < 0) {
    throw new Error(`${name} must be zero or greater.`);
  }
}

export function assertPositive(value: unknown, name: string): asserts value is number {
  assertFinite(value, name);
  if (value <= 0) {
    throw new Error(`${name} must be greater than zero.`);
  }
}

export function assertUnitRate(value: unknown, name: string): asserts value is number {
  assertFinite(value, name);
  if (value < 0 || value >= 1) {
    throw new Error(`${name} must be in the range [0, 1).`);
  }
}

/** Converts an annual rate to the equivalent periodic rate. */
export function periodicRate(annualRate: number, periodsPerYear: number): number {
  return Math.pow(1 + annualRate, 1 / periodsPerYear) - 1;
}

/** Standard annuity payment for a fully amortizing loan. */
export function annuityPayment(principal: number, periodRate: number, periods: number): number {
  if (periods <= 0) return principal;
  if (principal <= 0) return 0;
  if (Math.abs(periodRate) < 1e-12) return principal / periods;
  return (principal * periodRate) / (1 - Math.pow(1 + periodRate, -periods));
}

/** FIRE number = annual real expenses / safe withdrawal rate. */
export function fireNumber(annualExpenses: number, swr: number = DEFAULT_SWR): number {
  if (!Number.isFinite(annualExpenses)) throw new Error('annualExpenses must be a finite number.');
  if (!Number.isFinite(swr) || swr <= 0) throw new Error('swr must be greater than zero.');
  return annualExpenses / swr;
}

/**
 * Coast FIRE number: the present value needed today so that, with no further
 * contributions, it grows to the full FIRE number by retirement.
 */
export function coastFireNumber(
  annualExpenses: number,
  yearsToRetire: number,
  realReturn: number = 0.05,
  swr: number = DEFAULT_SWR,
): number {
  if (!Number.isFinite(annualExpenses)) throw new Error('annualExpenses must be a finite number.');
  if (!Number.isFinite(yearsToRetire)) throw new Error('yearsToRetire must be a finite number.');
  if (!Number.isFinite(realReturn) || realReturn <= -1) {
    throw new Error('realReturn must be greater than -1.');
  }
  const target = fireNumber(annualExpenses, swr);
  const years = Math.max(0, yearsToRetire);
  return target / Math.pow(1 + realReturn, years);
}

/**
 * Barista FIRE portfolio target: part-time income covers part of annual
 * expenses, so the portfolio only needs to fund the remaining gap.
 */
export function baristaFireGap(
  annualExpenses: number,
  partTimeIncome: number,
  swr: number = DEFAULT_SWR,
): number {
  if (!Number.isFinite(annualExpenses)) throw new Error('annualExpenses must be a finite number.');
  if (!Number.isFinite(partTimeIncome)) throw new Error('partTimeIncome must be a finite number.');
  return fireNumber(Math.max(0, annualExpenses - partTimeIncome), swr);
}

/** Flamingo FIRE: coast toward covering the post-part-time-income expense gap. */
export function flamingoFireNumber(
  annualExpenses: number,
  partTimeIncome: number,
  yearsToRetire: number,
  realReturn: number = 0.05,
  swr: number = DEFAULT_SWR,
): number {
  const gap = Math.max(0, annualExpenses - partTimeIncome);
  return coastFireNumber(gap, yearsToRetire, realReturn, swr);
}

/** Total annual income tax for a real annual gross amount. */
export function taxForIncome(tax: TaxConfig, income: number): number {
  if (income <= 0) return 0;
  if (tax.flatRate !== undefined) return income * tax.flatRate;
  if (!tax.brackets || tax.brackets.length === 0) return 0;
  let taxDue = 0;
  let lower = 0;
  for (const bracket of tax.brackets) {
    const upper = bracket.upTo === null || bracket.upTo === undefined ? Infinity : bracket.upTo;
    if (income <= lower) break;
    const taxable = Math.max(0, Math.min(income, upper) - lower);
    taxDue += taxable * bracket.rate;
    lower = upper;
    if (!Number.isFinite(lower)) break;
  }
  return taxDue;
}

/** Effective tax rate on real annual gross income. */
export function effectiveTaxRateFor(tax: TaxConfig, income: number): number {
  if (tax.flatRate !== undefined) return tax.flatRate;
  if (income <= 0) return 0;
  return taxForIncome(tax, income) / income;
}

/** Expected real return of a target allocation, using arithmetic annual assumptions. */
export function weightedExpectedReturn(
  market: Record<string, MarketAssumption>,
  weights: AllocationWeights,
): number {
  let result = 0;
  for (const [assetClass, weight] of Object.entries(weights)) {
    result += weight * (market[assetClass]?.expectedReturn ?? 0);
  }
  return result;
}

/** Linear-interpolated percentile over an ascending numeric array. */
export function percentile(sortedAscending: number[], q: number): number {
  if (sortedAscending.length === 0) return 0;
  if (sortedAscending.length === 1) return sortedAscending[0];
  const position = clamp(q, 0, 1) * (sortedAscending.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedAscending[lower];
  const fraction = position - lower;
  return sortedAscending[lower] * (1 - fraction) + sortedAscending[upper] * fraction;
}

/**
 * Forward-looking estimate used by sim.yearsUntil: each year the balance grows
 * at realReturn, then annualContribution is added at year end.
 */
export function yearsUntilBalance(
  currentBalance: number,
  targetBalance: number,
  realReturn: number = 0.05,
  annualContribution: number = 0,
): number {
  if (!Number.isFinite(currentBalance) || !Number.isFinite(targetBalance)) {
    throw new Error('Balances must be finite numbers.');
  }
  if (!Number.isFinite(realReturn) || realReturn <= -1) {
    throw new Error('realReturn must be greater than -1.');
  }
  if (!Number.isFinite(annualContribution)) {
    throw new Error('annualContribution must be a finite number.');
  }
  if (currentBalance >= targetBalance) return 0;
  if (targetBalance <= 0) return 0;
  let balance = currentBalance;
  for (let year = 1; year <= 2000; year++) {
    balance = balance * (1 + realReturn) + annualContribution;
    if (balance >= targetBalance) return year;
  }
  return Infinity;
}
