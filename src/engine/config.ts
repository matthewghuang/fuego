import {
  DEFAULT_ALLOCATION,
  DEFAULT_INFLATION_RATE,
  DEFAULT_MARKET,
  DEFAULT_RETIREMENT_AGE,
  DEFAULT_SEED,
  DEFAULT_START_YEAR,
  DEFAULT_SWR,
  DEFAULT_TAX_FLAT_RATE,
  assertFinite,
  assertNonNegative,
  assertPositive,
  assertUnitRate,
} from './finance';
import { isRecord } from './guards';
import { normalizeParamDefinitions } from './params';
import { crossRate } from './snapshot';
import type {
  AllocationWeights,
  AutoFireConfig,
  FireExpenseTargets,
  IncomeKeyframe,
  LifeStageConfig,
  MarketAssumption,
  ParamDefinition,
  PaymentType,
  TaxBracket,
  TaxConfig,
  TaxPreset,
  TaxTreatment,
  TimeStep,
} from './types';

export interface NormalizedAccount {
  id: string;
  balanceReporting: number;
  taxTreatment: TaxTreatment;
  accessibleAge: number;
  currency: string;
  cashEquivalent: boolean;
  allocation: AllocationWeights;
}

export interface NormalizedAsset {
  id: string;
  valueNative: number;
  costBasisNative: number;
  appreciation: number;
  liquid: boolean;
  currency: string;
}

export interface NormalizedDebt {
  id: string;
  principalNative: number;
  annualRate: number;
  remainingYears: number;
  currency: string;
  paymentType: PaymentType;
  minimumPayment?: number;
  annualPayment?: number;
  startYear?: number;
  startAge?: number;
  nominal: boolean;
  shortTerm: boolean;
}

export interface NormalizedIncome {
  amount: number;
  currency: string;
  taxable: boolean;
  inflationIndexed: boolean;
  active: boolean;
  fromAge?: number;
  toAge?: number;
  fromYear?: number;
  toYear?: number;
  growth?: number;
  schedule?: IncomeKeyframe[];
}

export interface NormalizedExpense {
  amount: number;
  currency: string;
  discretionary: boolean;
  inflationIndexed: boolean;
}

export interface ResolvedConfig {
  startAge: number;
  endAge: number;
  totalSteps: number;
  startYear: number;
  stepSize: TimeStep;
  periodsPerYear: number;
  currency: string;
  inflationRate: number;
  swr: number;
  retirementAge: number;
  baristaIncome?: number;
  fireExpenses: FireExpenseTargets;
  standardAnnualExpenses: number;
  initialPhase: string;
  allocation: AllocationWeights;
  market: Record<string, MarketAssumption>;
  tax: TaxConfig;
  fxRates: Record<string, number>;
  seed: number;
  cashAccount: string;
  withdrawalOrder: string[];
  accounts: NormalizedAccount[];
  assets: NormalizedAsset[];
  debts: NormalizedDebt[];
  incomes: Record<string, NormalizedIncome>;
  expenseBuckets: Record<string, NormalizedExpense>;
  params: ParamDefinition[];
  events: LifeEventConfig[];
  stages: LifeStageConfig[];
  autoFire?: AutoFireConfig;
}
const TAX_TREATMENTS: Record<string, true> = { taxable: true, tax_free: true, tax_deferred: true };
const PAYMENT_TYPES: Record<string, true> = {
  amortizing: true,
  interest_only: true,
  deferred_zero_interest: true,
};

export function normalizePaymentType(value: unknown, label: string): PaymentType {
  const resolved = value ?? 'amortizing';
  if (typeof resolved !== 'string' || !PAYMENT_TYPES[resolved]) {
    throw new Error(`${label} must be "amortizing", "interest_only", or "deferred_zero_interest".`);
  }
  return resolved as PaymentType;
}

function readString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function readOptionalBoolean(value: unknown, label: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new Error(`${label} must be true or false.`);
  return value;
}

function normalizeCurrencyCode(value: unknown, label: string): string {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty currency code.`);
  }
  return value.trim().toUpperCase();
}

export function requireCurrency(
  fxRates: Record<string, number>,
  currency: string,
  label: string,
): string {
  const code = normalizeCurrencyCode(currency, label);
  if (code === '') {
    throw new Error(`${label} must be a non-empty currency code.`);
  }
  if (fxRates[code] === undefined) {
    throw new Error(
      `Unknown currency "${code}" in ${label}. Available currencies: ${Object.keys(fxRates).join(', ')}.`,
    );
  }
  return code;
}

export function normalizeTaxBrackets(input: unknown, label: string): TaxBracket[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error(`${label} must be a non-empty array of tax brackets.`);
  }
  let previousUpper = 0;
  return input.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`${label}[${index}] must be an object with a rate.`);
    const rate = raw.rate;
    assertUnitRate(rate, `${label}[${index}].rate`);
    const isLast = index === input.length - 1;
    let upTo: number | null;
    if (isLast) {
      upTo = null;
    } else {
      if (raw.upTo === null || raw.upTo === undefined) {
        throw new Error(`${label}[${index}].upTo must be a finite number; only the final bracket is unlimited.`);
      }
      assertFinite(raw.upTo, `${label}[${index}].upTo`);
      if (raw.upTo <= previousUpper) {
        throw new Error(`${label}[${index}].upTo must be greater than the previous bracket's upper bound.`);
      }
      upTo = raw.upTo;
      previousUpper = upTo;
    }
    return { upTo, rate };
  });
}

export const TAX_PRESET_BRACKETS: Record<TaxPreset, TaxBracket[]> = {
  CA: [
    { upTo: 16000, rate: 0.0 },
    { upTo: 55000, rate: 0.2 },
    { upTo: 110000, rate: 0.3 },
    { upTo: 170000, rate: 0.38 },
    { upTo: null, rate: 0.46 },
  ],
  US: [
    { upTo: 15000, rate: 0.0 },
    { upTo: 50000, rate: 0.12 },
    { upTo: 105000, rate: 0.22 },
    { upTo: 200000, rate: 0.24 },
    { upTo: null, rate: 0.35 },
  ],
};

export function scaleTaxBrackets(brackets: TaxBracket[], filers: number): TaxBracket[] {
  const factor = Math.max(1, filers);
  return brackets.map((bracket) => ({
    upTo: bracket.upTo == null ? null : bracket.upTo * factor,
    rate: bracket.rate,
  }));
}

export function normalizeTaxConfig(raw: unknown): TaxConfig {
  if (raw === undefined) return { flatRate: DEFAULT_TAX_FLAT_RATE };
  if (!isRecord(raw)) throw new Error('config.tax must be an object.');
  const filers = raw.filers === undefined ? 1 : Number(raw.filers);
  if (!Number.isFinite(filers) || filers < 1) {
    throw new Error('config.tax.filers must be >= 1.');
  }
  if (raw.flatRate !== undefined) {
    assertUnitRate(raw.flatRate, 'config.tax.flatRate');
    return { flatRate: raw.flatRate };
  }
  if (raw.brackets !== undefined) {
    const brackets = normalizeTaxBrackets(raw.brackets, 'config.tax.brackets');
    return {
      brackets: filers === 1 ? brackets : scaleTaxBrackets(brackets, filers),
      filers,
    };
  }
  if (raw.preset !== undefined) {
    if (raw.preset !== 'CA' && raw.preset !== 'US') {
      throw new Error('config.tax.preset must be "CA" or "US".');
    }
    const base = TAX_PRESET_BRACKETS[raw.preset];
    return {
      preset: raw.preset,
      filers,
      brackets: scaleTaxBrackets(base, filers),
    };
  }
  return { flatRate: DEFAULT_TAX_FLAT_RATE };
}
export function normalizeAllocation(
  raw: unknown,
  market: Record<string, MarketAssumption>,
  label: string,
): AllocationWeights {
  if (raw === undefined) return { ...DEFAULT_ALLOCATION };
  if (!isRecord(raw)) throw new Error(`${label} must be an object of asset class weights.`);
  const weights: AllocationWeights = {};
  let sum = 0;
  for (const [assetClass, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (!(assetClass in market)) {
      throw new Error(
        `Unknown asset class "${assetClass}" in ${label}. Available asset classes: ${Object.keys(market).join(', ')}.`,
      );
    }
    assertNonNegative(value, `${label}.${assetClass}`);
    weights[assetClass] = value;
    sum += value;
  }
  if (Object.keys(weights).length === 0) {
    throw new Error(`${label} must contain at least one asset class weight.`);
  }
  if (Math.abs(sum - 1) > 0.001) {
    throw new Error(`${label} weights must sum to 1 (received ${sum}).`);
  }
  for (const assetClass of Object.keys(weights)) weights[assetClass] /= sum;
  return weights;
}

function normalizeMarket(raw: unknown): Record<string, MarketAssumption> {
  const market: Record<string, MarketAssumption> = {};
  for (const [assetClass, assumption] of Object.entries(DEFAULT_MARKET)) {
    market[assetClass] = { ...assumption };
  }
  if (raw === undefined) return market;
  if (!isRecord(raw)) throw new Error('config.market must be an object of asset class assumptions.');
  for (const [assetClass, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (!isRecord(value)) {
      throw new Error(`config.market.${assetClass} must be an object with expectedReturn and volatility.`);
    }
    const base = market[assetClass] ?? { expectedReturn: 0.05, volatility: 0.15 };
    const expectedReturn = value.expectedReturn ?? base.expectedReturn;
    const volatility = value.volatility ?? base.volatility;
    assertFinite(expectedReturn, `config.market.${assetClass}.expectedReturn`);
    if (expectedReturn <= -1) {
      throw new Error(`config.market.${assetClass}.expectedReturn must be greater than -1.`);
    }
    assertNonNegative(volatility, `config.market.${assetClass}.volatility`);
    market[assetClass] = { expectedReturn, volatility };
  }
  return market;
}

export function normalizeConfig(input: unknown): ResolvedConfig {
  if (!isRecord(input)) throw new Error('config must be a plain object.');
  const cfg = input;

  const startAge = cfg.startAge;
  const endAge = cfg.endAge;
  assertNonNegative(startAge, 'config.startAge');
  assertFinite(endAge, 'config.endAge');
  if (endAge <= startAge) throw new Error('config.endAge must be greater than config.startAge.');

  const stepSizeRaw = cfg.stepSize ?? 'year';
  if (stepSizeRaw !== 'year' && stepSizeRaw !== 'month') {
    throw new Error('config.stepSize must be "year" or "month".');
  }
  const stepSize: TimeStep = stepSizeRaw;
  const periodsPerYear = stepSize === 'month' ? 12 : 1;
  const rawSteps = (endAge - startAge) * periodsPerYear;
  const totalSteps = Math.round(rawSteps);
  if (totalSteps < 1 || Math.abs(rawSteps - totalSteps) > 1e-6) {
    throw new Error(
      'config.endAge - config.startAge must cover a whole number of steps (whole years for "year", whole months for "month").',
    );
  }
  if (totalSteps > 1500) {
    throw new Error('Scenario horizon is too long. Keep the run to 1500 steps or fewer.');
  }

  const currency = normalizeCurrencyCode(cfg.currency ?? 'CAD', 'config.currency');
  const startYearRaw = cfg.startYear ?? DEFAULT_START_YEAR;
  assertFinite(startYearRaw, 'config.startYear');
  const startYear = Math.trunc(startYearRaw);

  const inflationRate = cfg.inflationRate ?? DEFAULT_INFLATION_RATE;
  assertFinite(inflationRate, 'config.inflationRate');
  if (inflationRate <= -1 || inflationRate >= 1) {
    throw new Error('config.inflationRate must be between -1 and 1.');
  }

  const swr = cfg.swr ?? DEFAULT_SWR;
  assertPositive(swr, 'config.swr');
  if (swr > 1) throw new Error('config.swr must be 1 or less.');

  const retirementAge = cfg.retirementAge ?? DEFAULT_RETIREMENT_AGE;
  assertNonNegative(retirementAge, 'config.retirementAge');

  let baristaIncome: number | undefined;
  if (cfg.baristaIncome !== undefined) {
    assertNonNegative(cfg.baristaIncome, 'config.baristaIncome');
    baristaIncome = cfg.baristaIncome;
  }

  const initialPhase = readString(cfg.initialPhase ?? 'accumulating', 'config.initialPhase');
  const seedRaw = cfg.seed ?? DEFAULT_SEED;
  assertFinite(seedRaw, 'config.seed');
  const seed = Math.trunc(seedRaw) >>> 0;

  // FX table: normalized so the reporting currency always has rate 1.
  const fxRates: Record<string, number> = {};
  if (cfg.fx !== undefined) {
    if (!isRecord(cfg.fx)) throw new Error('config.fx must be an object of currency rates.');
    for (const [codeRaw, rate] of Object.entries(cfg.fx)) {
      if (rate === undefined) continue;
      assertPositive(rate, `config.fx.${codeRaw}`);
      fxRates[codeRaw.trim().toUpperCase()] = rate;
    }
  }
  if (fxRates[currency] !== undefined) {
    const base = fxRates[currency];
    for (const code of Object.keys(fxRates)) fxRates[code] /= base;
  }
  fxRates[currency] = 1;

  const market = normalizeMarket(cfg.market);
  const allocation = normalizeAllocation(cfg.allocation, market, 'config.allocation');
  const tax = normalizeTaxConfig(cfg.tax);
  const params = normalizeParamDefinitions(cfg.params, currency);

  if (!Array.isArray(cfg.accounts) || cfg.accounts.length === 0) {
    throw new Error('config.accounts must be a non-empty array.');
  }
  const accountIds: string[] = [];
  const accounts: NormalizedAccount[] = cfg.accounts.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`config.accounts[${index}] must be an object.`);
    const id = readString(raw.id, `config.accounts[${index}].id`);
    if (accountIds.includes(id)) throw new Error(`Duplicate account id "${id}".`);
    accountIds.push(id);
    const balance = raw.balance;
    assertNonNegative(balance, `config.accounts[${index}].balance`);
    const taxTreatmentRaw = raw.taxTreatment ?? 'taxable';
    if (typeof taxTreatmentRaw !== 'string' || !TAX_TREATMENTS[taxTreatmentRaw]) {
      throw new Error(
        `config.accounts[${index}].taxTreatment must be "taxable", "tax_free", or "tax_deferred".`,
      );
    }
    const accessibleAge = raw.accessibleAge ?? 0;
    assertNonNegative(accessibleAge, `config.accounts[${index}].accessibleAge`);
    const accountCurrency =
      raw.currency === undefined
        ? currency
        : requireCurrency(fxRates, readString(raw.currency, `config.accounts[${index}].currency`), `config.accounts[${index}].currency`);
    const cashEquivalent = readOptionalBoolean(
      raw.cashEquivalent,
      `config.accounts[${index}].cashEquivalent`,
      id.toLowerCase() === 'cash',
    );
    const accountAllocation = cashEquivalent
      ? { cash: 1 }
      : raw.allocation !== undefined
        ? normalizeAllocation(raw.allocation, market, `config.accounts[${index}].allocation`)
        : { ...allocation };
    return {
      id,
      balanceReporting: balance * crossRate(fxRates, accountCurrency, currency),
      taxTreatment: taxTreatmentRaw as TaxTreatment,
      accessibleAge,
      currency: accountCurrency,
      cashEquivalent,
      allocation: accountAllocation,
    };
  });

  let cashAccount: string;
  if (cfg.cashAccount !== undefined) {
    cashAccount = readString(cfg.cashAccount, 'config.cashAccount');
    if (!accountIds.includes(cashAccount)) {
      throw new Error(`config.cashAccount "${cashAccount}" does not match any account id.`);
    }
  } else {
    const byName = accountIds.find((id) => id.toLowerCase() === 'cash');
    const byFlag = accounts.find((account) => account.cashEquivalent)?.id;
    cashAccount = byName ?? byFlag ?? accountIds[0];
  }

  const withdrawalOrder: string[] = [];
  if (cfg.withdrawalOrder !== undefined) {
    if (!Array.isArray(cfg.withdrawalOrder)) {
      throw new Error('config.withdrawalOrder must be an array of account ids.');
    }
    for (const rawId of cfg.withdrawalOrder) {
      const id = readString(rawId, 'config.withdrawalOrder[]');
      if (!accountIds.includes(id)) {
        throw new Error(`config.withdrawalOrder references unknown account "${id}".`);
      }
      if (id !== cashAccount && !withdrawalOrder.includes(id)) withdrawalOrder.push(id);
    }
  } else {
    for (const id of accountIds) {
      if (id !== cashAccount) withdrawalOrder.push(id);
    }
  }

  const assets: NormalizedAsset[] = [];
  if (cfg.assets !== undefined) {
    if (!Array.isArray(cfg.assets)) throw new Error('config.assets must be an array.');
    cfg.assets.forEach((raw, index) => {
      if (!isRecord(raw)) throw new Error(`config.assets[${index}] must be an object.`);
      const id = readString(raw.id, `config.assets[${index}].id`);
      if (assets.some((asset) => asset.id === id)) throw new Error(`Duplicate asset id "${id}".`);
      const value = raw.value;
      assertNonNegative(value, `config.assets[${index}].value`);
      const appreciation = raw.appreciation ?? 0;
      assertFinite(appreciation, `config.assets[${index}].appreciation`);
      if (appreciation <= -1) throw new Error(`config.assets[${index}].appreciation must be greater than -1.`);
      const assetCurrency =
        raw.currency === undefined
          ? currency
          : requireCurrency(fxRates, readString(raw.currency, `config.assets[${index}].currency`), `config.assets[${index}].currency`);
      const costBasis = raw.costBasis ?? value;
      assertNonNegative(costBasis, `config.assets[${index}].costBasis`);
      assets.push({
        id,
        valueNative: value,
        costBasisNative: costBasis,
        appreciation,
        liquid: readOptionalBoolean(raw.liquid, `config.assets[${index}].liquid`, false),
        currency: assetCurrency,
      });
    });
  }

  const debts: NormalizedDebt[] = [];
  if (cfg.debts !== undefined) {
    if (!Array.isArray(cfg.debts)) throw new Error('config.debts must be an array.');
    cfg.debts.forEach((raw, index) => {
      if (!isRecord(raw)) throw new Error(`config.debts[${index}] must be an object.`);
      const id = readString(raw.id, `config.debts[${index}].id`);
      if (debts.some((debt) => debt.id === id)) throw new Error(`Duplicate debt id "${id}".`);
      const principal = raw.principal;
      assertNonNegative(principal, `config.debts[${index}].principal`);
      const annualRate = raw.annualRate;
      assertNonNegative(annualRate, `config.debts[${index}].annualRate`);
      const remainingYears = raw.remainingYears;
      assertPositive(remainingYears, `config.debts[${index}].remainingYears`);
      const paymentType = normalizePaymentType(raw.paymentType, `config.debts[${index}].paymentType`);
      if (paymentType === 'deferred_zero_interest' && annualRate !== 0) {
        throw new Error(`config.debts[${index}] is deferred_zero_interest and must have an annualRate of 0.`);
      }
      const debtCurrency =
        raw.currency === undefined
          ? currency
          : requireCurrency(fxRates, readString(raw.currency, `config.debts[${index}].currency`), `config.debts[${index}].currency`);
      let minimumPayment: number | undefined;
      if (raw.minimumPayment !== undefined) {
        assertNonNegative(raw.minimumPayment, `config.debts[${index}].minimumPayment`);
        minimumPayment = raw.minimumPayment;
      }
      debts.push({
        id,
        principalNative: principal,
        annualRate,
        remainingYears,
        currency: debtCurrency,
        paymentType,
        minimumPayment,
        ...(typeof raw.annualPayment === 'number' ? { annualPayment: raw.annualPayment } : {}),
        ...(typeof raw.startYear === 'number' ? { startYear: raw.startYear } : {}),
        ...(typeof raw.startAge === 'number' ? { startAge: raw.startAge } : {}),
        nominal: readOptionalBoolean(raw.nominal, `config.debts[${index}].nominal`, false),
        shortTerm: readOptionalBoolean(raw.shortTerm, `config.debts[${index}].shortTerm`, false),
      });
    });
  }

  const incomes: Record<string, NormalizedIncome> = {};
  if (cfg.incomes !== undefined) {
    if (!Array.isArray(cfg.incomes)) throw new Error('config.incomes must be an array.');
    cfg.incomes.forEach((raw, index) => {
      if (!isRecord(raw)) throw new Error(`config.incomes[${index}] must be an object.`);
      const id = readString(raw.id, `config.incomes[${index}].id`);
      if (incomes[id]) throw new Error(`Duplicate income source id "${id}".`);
      const schedule = Array.isArray(raw.schedule) ? (raw.schedule as IncomeKeyframe[]) : undefined;
      const amount = raw.amount ?? (schedule ? 0 : undefined);
      assertNonNegative(amount, `config.incomes[${index}].amount`);
      const incomeCurrency =
        raw.currency === undefined
          ? currency
          : requireCurrency(fxRates, readString(raw.currency, `config.incomes[${index}].currency`), `config.incomes[${index}].currency`);
      incomes[id] = {
        amount,
        currency: incomeCurrency,
        taxable: readOptionalBoolean(raw.taxable, `config.incomes[${index}].taxable`, true),
        inflationIndexed: readOptionalBoolean(
          raw.inflationIndexed,
          `config.incomes[${index}].inflationIndexed`,
          true,
        ),
        active: readOptionalBoolean(raw.active, `config.incomes[${index}].active`, true),
        ...(typeof raw.fromAge === 'number' ? { fromAge: raw.fromAge } : {}),
        ...(typeof raw.toAge === 'number' ? { toAge: raw.toAge } : {}),
        ...(typeof raw.fromYear === 'number' ? { fromYear: raw.fromYear } : {}),
        ...(typeof raw.toYear === 'number' ? { toYear: raw.toYear } : {}),
        ...(typeof raw.growth === 'number' ? { growth: raw.growth } : {}),
        ...(schedule ? { schedule } : {}),
      };
    });
  }

  const expenseBuckets: Record<string, NormalizedExpense> = {};
  if (cfg.expenseBuckets !== undefined) {
    if (!Array.isArray(cfg.expenseBuckets)) throw new Error('config.expenseBuckets must be an array.');
    cfg.expenseBuckets.forEach((raw, index) => {
      if (!isRecord(raw)) throw new Error(`config.expenseBuckets[${index}] must be an object.`);
      const id = readString(raw.id, `config.expenseBuckets[${index}].id`);
      if (expenseBuckets[id]) throw new Error(`Duplicate expense bucket id "${id}".`);
      const amount = raw.amount;
      assertNonNegative(amount, `config.expenseBuckets[${index}].amount`);
      const bucketCurrency =
        raw.currency === undefined
          ? currency
          : requireCurrency(
              fxRates,
              readString(raw.currency, `config.expenseBuckets[${index}].currency`),
              `config.expenseBuckets[${index}].currency`,
            );
      expenseBuckets[id] = {
        amount,
        currency: bucketCurrency,
        discretionary: readOptionalBoolean(
          raw.discretionary,
          `config.expenseBuckets[${index}].discretionary`,
          false,
        ),
        inflationIndexed: readOptionalBoolean(
          raw.inflationIndexed,
          `config.expenseBuckets[${index}].inflationIndexed`,
          true,
        ),
      };
    });
  }

  let initialExpenseTotal = 0;
  for (const expense of Object.values(expenseBuckets)) {
    initialExpenseTotal += expense.amount * crossRate(fxRates, expense.currency, currency);
  }

  const events = Array.isArray(cfg.events) ? (cfg.events as LifeEventConfig[]) : [];
  const stages = Array.isArray(cfg.stages) ? (cfg.stages as LifeStageConfig[]) : [];

  let inferredStageSpend = 0;
  if (stages.length > 0) {
    const lastStage = stages[stages.length - 1];
    if (lastStage.expenses && typeof lastStage.expenses === 'object') {
      for (const amt of Object.values(lastStage.expenses)) {
        if (typeof amt === 'number' && Number.isFinite(amt)) inferredStageSpend += amt;
      }
    }
  }

  const fireExpenses: FireExpenseTargets = {};
  let standardAnnualExpenses = inferredStageSpend > 0 ? inferredStageSpend : initialExpenseTotal;
  if (cfg.fireExpenses !== undefined) {
    if (!isRecord(cfg.fireExpenses)) throw new Error('config.fireExpenses must be an object.');
    if (cfg.fireExpenses.lean !== undefined) {
      assertNonNegative(cfg.fireExpenses.lean, 'config.fireExpenses.lean');
      fireExpenses.lean = cfg.fireExpenses.lean;
    }
    if (cfg.fireExpenses.standard !== undefined) {
      assertNonNegative(cfg.fireExpenses.standard, 'config.fireExpenses.standard');
      fireExpenses.standard = cfg.fireExpenses.standard;
      standardAnnualExpenses = cfg.fireExpenses.standard;
    }
    if (cfg.fireExpenses.fat !== undefined) {
      assertNonNegative(cfg.fireExpenses.fat, 'config.fireExpenses.fat');
      fireExpenses.fat = cfg.fireExpenses.fat;
    }
  }
  fireExpenses.standard = standardAnnualExpenses;

  return {
    startAge,
    endAge,
    totalSteps,
    startYear,
    stepSize,
    periodsPerYear,
    currency,
    inflationRate,
    swr,
    retirementAge,
    baristaIncome,
    fireExpenses,
    standardAnnualExpenses,
    initialPhase,
    allocation,
    market,
    tax,
    fxRates,
    seed,
    cashAccount,
    withdrawalOrder,
    accounts,
    assets,
    debts,
    incomes,
    expenseBuckets,
    params,
    events,
    stages,
    ...(cfg.autoFire ? { autoFire: cfg.autoFire === true ? {} : (cfg.autoFire as AutoFireConfig) } : {}),
  };
}
