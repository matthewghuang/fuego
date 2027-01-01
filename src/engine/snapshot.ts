import {
  DEFAULT_BARISTA_INCOME_FACTOR,
  DEFAULT_FIRE_FAT_FACTOR,
  DEFAULT_FIRE_LEAN_FACTOR,
  baristaFireGap,
  coastFireNumber,
  effectiveTaxRateFor,
  fireNumber,
  flamingoFireNumber,
  weightedExpectedReturn,
  yearsUntilBalance,
} from './finance';
import type {
  AllocationWeights,
  FireExpenseTargets,
  FireMode,
  FireProgressOptions,
  FireSim,
  GuardrailOptions,
  MarketAssumption,
  ParamValue,
  ParamValues,
  RunMeta,
  TaxConfig,
  TaxTreatment,
} from './types';

export interface SnapshotAccount {
  balance: number;
  taxTreatment: TaxTreatment;
  accessibleAge: number;
  currency: string;
}

export interface SnapshotAsset {
  valueReporting: number;
  liquid: boolean;
  currency: string;
  appreciation: number;
  costBasis: number;
}

export interface SnapshotDebt {
  balanceReporting: number;
  shortTerm: boolean;
}

export interface SnapshotIncome {
  amount: number;
  currency: string;
  taxable: boolean;
  inflationIndexed: boolean;
  active: boolean;
}

export interface SnapshotExpense {
  amount: number;
  currency: string;
  discretionary: boolean;
  inflationIndexed: boolean;
}

/** Plain cloned state used to build one immutable sim view. */
export interface SimSnapshotState {
  runMeta: RunMeta;
  year: number;
  month: number;
  age: number;
  stepIndex: number;
  phase: string;
  periodsPerYear: number;
  stepInflationFactor: number;
  inflationFactor: number;
  reportingCurrency: string;
  fxRates: Record<string, number>;
  accounts: Record<string, SnapshotAccount>;
  assets: Record<string, SnapshotAsset>;
  debts: Record<string, SnapshotDebt>;
  incomes: Record<string, SnapshotIncome>;
  expenses: Record<string, SnapshotExpense>;
  allocation: AllocationWeights;
  market: Record<string, MarketAssumption>;
  marketHistory: Record<string, number[]>;
  drawdowns: Record<string, number>;
  lastReturns: Record<string, number>;
  tax: TaxConfig;
  swr: number;
  fireExpenses: FireExpenseTargets;
  retirementAge: number;
  baristaIncome?: number;
  reachedMilestones: Set<string>;
  paramValues: ParamValues;
  guardrailResolver?: (options?: GuardrailOptions) => number;
  stageFireTargetResolver?: (options?: { taxMargin?: number; discountRate?: number; swr?: number }) => number;
}

const FIRE_MODES: Record<string, true> = {
  lean: true,
  full: true,
  fat: true,
  coast: true,
  barista: true,
  flamingo: true,
};

export function crossRate(
  fxRates: Record<string, number>,
  fromCurrency: string,
  toCurrency: string,
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return 1;
  const fromRate = fxRates[from];
  if (fromRate === undefined) {
    throw new Error(`Unknown currency "${from}". Available: ${Object.keys(fxRates).join(', ')}.`);
  }
  const toRate = fxRates[to];
  if (toRate === undefined) {
    throw new Error(`Unknown currency "${to}". Available: ${Object.keys(fxRates).join(', ')}.`);
  }
  return toRate / fromRate;
}

export function stepIncomeReporting(state: SimSnapshotState, income: SnapshotIncome): number {
  const inflationAdjusted = income.inflationIndexed
    ? income.amount
    : income.amount / state.stepInflationFactor;
  const stepNative = inflationAdjusted / state.periodsPerYear;
  return stepNative * crossRate(state.fxRates, income.currency, state.reportingCurrency);
}

export function stepExpenseReporting(state: SimSnapshotState, expense: SnapshotExpense): number {
  const inflationAdjusted = expense.inflationIndexed
    ? expense.amount
    : expense.amount / state.stepInflationFactor;
  const stepNative = inflationAdjusted / state.periodsPerYear;
  return stepNative * crossRate(state.fxRates, expense.currency, state.reportingCurrency);
}

export function totalDebtState(state: SimSnapshotState): number {
  let total = 0;
  for (const debt of Object.values(state.debts)) total += debt.balanceReporting;
  return total;
}

export function totalAssetsState(state: SimSnapshotState): number {
  let total = 0;
  for (const account of Object.values(state.accounts)) total += account.balance;
  for (const asset of Object.values(state.assets)) total += asset.valueReporting;
  return total;
}

export function liquidNetWorthState(state: SimSnapshotState): number {
  let total = 0;
  for (const account of Object.values(state.accounts)) total += account.balance;
  for (const asset of Object.values(state.assets)) {
    if (asset.liquid) total += asset.valueReporting;
  }
  for (const debt of Object.values(state.debts)) {
    if (debt.shortTerm) total -= debt.balanceReporting;
  }
  return total;
}

export function fireProgressState(
  state: SimSnapshotState,
  mode: FireMode,
  annualExpenses: number,
  options: FireProgressOptions = {},
): number {
  if (!FIRE_MODES[mode]) {
    throw new Error(
      `Unknown FIRE mode "${String(mode)}". Use "lean", "full", "fat", "coast", "barista", or "flamingo".`,
    );
  }
  const swr = options.swr ?? state.swr;
  const retirementAge = options.retirementAge ?? state.retirementAge;
  const yearsToRetire = options.yearsToRetire ?? Math.max(0, retirementAge - state.age);
  const realReturn = options.realReturn ?? weightedExpectedReturn(state.market, state.allocation);
  const partTimeIncome =
    options.partTimeIncome ??
    state.baristaIncome ??
    Math.max(0, annualExpenses) * DEFAULT_BARISTA_INCOME_FACTOR;

  let target: number;
  switch (mode) {
    case 'lean':
      target = fireNumber(
        options.leanExpenses ??
          state.fireExpenses.lean ??
          Math.max(0, annualExpenses) * DEFAULT_FIRE_LEAN_FACTOR,
        swr,
      );
      break;
    case 'full':
      target = fireNumber(annualExpenses, swr);
      break;
    case 'fat':
      target = fireNumber(
        options.fatExpenses ??
          state.fireExpenses.fat ??
          Math.max(0, annualExpenses) * DEFAULT_FIRE_FAT_FACTOR,
        swr,
      );
      break;
    case 'coast':
      target = coastFireNumber(annualExpenses, yearsToRetire, realReturn, swr);
      break;
    case 'barista':
      target = baristaFireGap(annualExpenses, partTimeIncome, swr);
      break;
    case 'flamingo':
      target = flamingoFireNumber(annualExpenses, partTimeIncome, yearsToRetire, realReturn, swr);
      break;
  }

  const netWorth = liquidNetWorthState(state);
  if (target <= 0) return netWorth >= 0 ? 1 : 0;
  return Math.max(0, netWorth / target);
}

function requireAccount(state: SimSnapshotState, accountName: string): SnapshotAccount {
  const account = state.accounts[accountName];
  if (!account) {
    throw new Error(
      `Unknown account "${accountName}". Available accounts: ${Object.keys(state.accounts).join(', ')}.`,
    );
  }
  return account;
}

function requireAsset(state: SimSnapshotState, assetId: string): SnapshotAsset {
  const asset = state.assets[assetId];
  if (!asset) {
    throw new Error(
      `Unknown asset "${assetId}". Available assets: ${Object.keys(state.assets).join(', ') || '(none)'}.`,
    );
  }
  return asset;
}

function requireDebt(state: SimSnapshotState, debtId: string): SnapshotDebt {
  const debt = state.debts[debtId];
  if (!debt) {
    throw new Error(
      `Unknown debt "${debtId}". Available debts: ${Object.keys(state.debts).join(', ') || '(none)'}.`,
    );
  }
  return debt;
}

function requireAssetClass(state: SimSnapshotState, assetClass: string): void {
  if (!(assetClass in state.market)) {
    throw new Error(
      `Unknown asset class "${assetClass}". Available asset classes: ${Object.keys(state.market).join(', ')}.`,
    );
  }
}

/** Builds a frozen read-only sim API over a cloned state. */
export function createSimSnapshotFromState(state: SimSnapshotState): FireSim {
  const sim: FireSim = {
    get year() {
      return state.year;
    },
    get month() {
      return state.month;
    },
    get age() {
      return state.age;
    },
    get stepIndex() {
      return state.stepIndex;
    },
    get params() {
      return Object.freeze({ ...state.paramValues });
    },

    param(id: string) {
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(state.paramValues, key)) {
        const available = Object.keys(state.paramValues);
        throw new Error(
          available.length === 0
            ? `Unknown parameter "${key}". This script defines no config.params.`
            : `Unknown parameter "${key}". Available parameters: ${available.join(', ')}.`,
        );
      }
      return state.paramValues[key] as ParamValue;
    },
    allParams() {
      return Object.freeze({ ...state.paramValues });
    },

    runMeta() {
      return Object.freeze({ ...state.runMeta });
    },
    phase() {
      return state.phase;
    },
    inflationFactor() {
      return state.inflationFactor;
    },
    fxRate(fromCurrency: string, toCurrency: string) {
      return crossRate(state.fxRates, String(fromCurrency), String(toCurrency));
    },

    balance(accountName: string) {
      return requireAccount(state, String(accountName)).balance;
    },
    allBalances() {
      const result: Record<string, number> = {};
      for (const [id, account] of Object.entries(state.accounts)) result[id] = account.balance;
      return Object.freeze(result);
    },
    accountMeta(accountName: string) {
      const account = requireAccount(state, String(accountName));
      return Object.freeze({
        taxTreatment: account.taxTreatment,
        accessibleAge: account.accessibleAge,
        currency: account.currency,
      });
    },
    assetValue(assetId: string) {
      return requireAsset(state, String(assetId)).valueReporting;
    },
    assetMeta(assetId: string) {
      const asset = requireAsset(state, String(assetId));
      return Object.freeze({
        liquid: asset.liquid,
        currency: asset.currency,
        appreciation: asset.appreciation,
        costBasis: asset.costBasis,
      });
    },
    debtBalance(debtId: string) {
      return requireDebt(state, String(debtId)).balanceReporting;
    },
    totalDebt() {
      return totalDebtState(state);
    },
    liquidNetWorth() {
      return liquidNetWorthState(state);
    },
    netLiquidWorth() {
      return liquidNetWorthState(state) - totalDebtState(state);
    },
    netWorth() {
      return totalAssetsState(state) - totalDebtState(state);
    },
    fmt(amount: number, currency: string = state.reportingCurrency) {
      const code = String(currency || state.reportingCurrency).toUpperCase();
      try {
        return new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: code,
          maximumFractionDigits: 0,
        }).format(Math.round(amount));
      } catch {
        return `${code} ${Math.round(amount).toLocaleString('en-US')}`;
      }
    },
    income(sourceId?: string) {
      if (sourceId !== undefined) {
        const income = state.incomes[sourceId];
        if (!income) {
          throw new Error(
            `Unknown income source "${sourceId}". Available sources: ${Object.keys(state.incomes).join(', ') || '(none)'}.`,
          );
        }
        return stepIncomeReporting(state, income);
      }
      let total = 0;
      for (const income of Object.values(state.incomes)) total += stepIncomeReporting(state, income);
      return total;
    },
    expense(bucketId?: string) {
      if (bucketId !== undefined) {
        const expense = state.expenses[bucketId];
        if (!expense) {
          throw new Error(
            `Unknown expense bucket "${bucketId}". Available buckets: ${Object.keys(state.expenses).join(', ') || '(none)'}.`,
          );
        }
        return stepExpenseReporting(state, expense);
      }
      let total = 0;
      for (const expense of Object.values(state.expenses)) total += stepExpenseReporting(state, expense);
      return total;
    },
    annualSurplusOrDeficit() {
      let income = 0;
      let expenses = 0;
      for (const item of Object.values(state.incomes)) income += stepIncomeReporting(state, item);
      for (const item of Object.values(state.expenses)) expenses += stepExpenseReporting(state, item);
      return (income - expenses) * state.periodsPerYear;
    },
    effectiveTaxRate(grossAmount?: number) {
      if (grossAmount !== undefined) {
        if (!Number.isFinite(grossAmount)) throw new Error('grossAmount must be a finite number.');
        return effectiveTaxRateFor(state.tax, grossAmount);
      }
      if (state.tax.flatRate !== undefined) return state.tax.flatRate;
      let annualTaxable = 0;
      for (const income of Object.values(state.incomes)) {
        if (income.taxable) annualTaxable += stepIncomeReporting(state, income) * state.periodsPerYear;
      }
      return effectiveTaxRateFor(state.tax, annualTaxable);
    },
    safeWithdrawalAmount(swr: number = state.swr) {
      if (!Number.isFinite(swr)) throw new Error('swr must be a finite number.');
      return liquidNetWorthState(state) * swr;
    },

    fireNumber(annualExpenses: number, swr: number = state.swr) {
      return fireNumber(annualExpenses, swr);
    },
    coastFireNumber(
      annualExpenses: number,
      yearsToRetire: number,
      realReturn: number = 0.05,
      swr: number = state.swr,
    ) {
      return coastFireNumber(annualExpenses, yearsToRetire, realReturn, swr);
    },
    baristaFireGap(annualExpenses: number, partTimeIncome: number, swr: number = state.swr) {
      return baristaFireGap(annualExpenses, partTimeIncome, swr);
    },
    fireProgress(mode: FireMode, annualExpenses: number, options: FireProgressOptions = {}) {
      return fireProgressState(state, mode, annualExpenses, options ?? {});
    },
    yearsUntil(targetBalance: number, realReturn: number = 0.05, annualContribution: number = 0) {
      return yearsUntilBalance(liquidNetWorthState(state), targetBalance, realReturn, annualContribution);
    },
    bridgeFireNumber(
      longTermSpend: number,
      swr: number = state.swr,
      futureSpends: number[] = [],
      discountRate: number = 0.035,
    ) {
      const base = fireNumber(longTermSpend, swr);
      let pvBridge = 0;
      for (let i = 0; i < futureSpends.length; i += 1) {
        const delta = futureSpends[i] - longTermSpend;
        if (delta > 0) {
          pvBridge += delta / Math.pow(1 + discountRate, i + 1);
        }
      }
      return base + pvBridge;
    },
    stageFireTarget(options?: { taxMargin?: number; discountRate?: number; swr?: number }) {
      if (state.stageFireTargetResolver) return state.stageFireTargetResolver(options);
      const swr = options?.swr ?? state.swr;
      const margin = 1 + (options?.taxMargin ?? 0);
      let currentSpend = 0;
      for (const exp of Object.values(state.expenses)) currentSpend += stepExpenseReporting(state, exp) * state.periodsPerYear;
      return fireNumber(currentSpend, swr) * margin;
    },
    marketReturn(assetClass: string = 'equities') {
      requireAssetClass(state, assetClass);
      return state.lastReturns[assetClass] ?? 0;
    },
    drawdown(assetClass: string = 'equities') {
      requireAssetClass(state, assetClass);
      return state.drawdowns[assetClass] ?? 0;
    },
    rollingReturn(years: number, assetClass: string = 'equities') {
      requireAssetClass(state, assetClass);
      if (!Number.isFinite(years) || years <= 0) throw new Error('years must be greater than zero.');
      const history = state.marketHistory[assetClass] ?? [];
      const periods = Math.max(1, Math.round(years * state.periodsPerYear));
      const trailing = history.slice(-periods);
      if (trailing.length === 0) return 0;
      let growth = 1;
      for (const value of trailing) growth *= 1 + value;
      return Math.pow(growth, state.periodsPerYear / trailing.length) - 1;
    },
    guardrailMultiplier(options?: GuardrailOptions) {
      if (state.guardrailResolver) return state.guardrailResolver(options);
      const trigger = options?.trigger ?? -0.15;
      const cut = options?.cut ?? 0.1;
      const assetClass = options?.assetClass ?? 'equities';
      const dd = state.drawdowns[assetClass] ?? 0;
      return dd < trigger ? Math.max(0, 1 - cut) : 1;
    },
    hasReachedMilestone(label: string) {
      return state.reachedMilestones.has(String(label));
    },
  };

  return Object.freeze(sim);
}
