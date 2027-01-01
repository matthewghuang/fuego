import { createActions } from './actions';
import { applyAutoParamOverrides, deriveAutoParamDefinitions } from './autoControls';
import {
  normalizeAllocation,
  normalizeConfig,
  normalizePaymentType,
  normalizeTaxBrackets,
  requireCurrency,
  scaleTaxBrackets,
  type NormalizedDebt,
  type ResolvedConfig,
} from './config';
import { isRecord } from './guards';
import { resolveParamValues } from './params';
import {
  annuityPayment,
  assertFinite,
  assertNonNegative,
  assertPositive,
  assertUnitRate,
  effectiveTaxRateFor,
  fireNumber,
  periodicRate,
  roundAge,
} from './finance';
import { seededNormal } from './rng';
import {
  createSimSnapshotFromState,
  crossRate,
  liquidNetWorthState,
  totalAssetsState,
  totalDebtState,
  type SimSnapshotState,
  type SnapshotAccount,
  type SnapshotAsset,
  type SnapshotDebt,
  type SnapshotExpense,
  type SnapshotIncome,
} from './snapshot';
import type {
  AccountSummaryMeta,
  AddAssetOptions,
  AddDebtOptions,
  AllocationWeights,
  ContributeOptions,
  FireActions,
  FireConfig,
  FireHook,
  FireMode,
  FireScript,
  GuardrailOptions,
  IncomeKeyframe,
  LifeEventConfig,
  LifeStageConfig,
  LogOptions,
  MarkMilestoneOptions,
  Milestone,
  ParamDefinition,
  ParamValues,
  PayDebtOptions,
  PaymentType,
  PayDebtResult,
  RetireOptions,
  SellAssetOptions,
  SellAssetResult,
  SetExpenseOptions,
  SetIncomeOptions,
  SimStep,
  SimulationSummary,
  SweepSurplusResult,
  SweepTarget,
  TaxBracket,
  TaxConfig,
  TimelineEvent,
  TransferOptions,
  WithdrawOptions,
  WithdrawOrderedOptions,
  WithdrawOrderedResult,
} from './types';

export interface EngineRunOptions {
  runIndex: number;
  totalRuns: number;
  seed: number;
  isMonteCarlo: boolean;
  captureSteps?: boolean;
  params?: ParamValues;
}

export interface YearPoint {
  year: number;
  age: number;
  liquidNetWorth: number;
}

export interface RunOutcome {
  steps: SimStep[];
  yearPoints: YearPoint[];
  summary: SimulationSummary;
  failed: boolean;
}

interface AccountState {
  id: string;
  balance: number;
  taxTreatment: 'taxable' | 'tax_free' | 'tax_deferred';
  accessibleAge: number;
  currency: string;
  cashEquivalent: boolean;
  allocation: AllocationWeights;
}

interface AssetState {
  id: string;
  valueNative: number;
  costBasisNative: number;
  appreciation: number;
  liquid: boolean;
  currency: string;
}

interface DebtState {
  id: string;
  currency: string;
  nominal: boolean;
  paymentType: PaymentType;
  annualRate: number;
  balanceNative: number;
  remainingYears: number;
  minimumPayment?: number;
  annualPayment?: number;
  startYear?: number;
  startAge?: number;
  scheduledPayment?: number;
  shortTerm: boolean;
}

interface IncomeState {
  amount: number;
  currency: string;
  taxable: boolean;
  inflationIndexed: boolean;
  active: boolean;
}

interface ExpenseState {
  amount: number;
  currency: string;
  discretionary: boolean;
  inflationIndexed: boolean;
}

interface StepLedger {
  incomeBySource: Record<string, number>;
  activeIncome: number;
  passiveIncome: number;
  expensesByBucket: Record<string, number>;
  taxesPaid: number;
  debtPayments: number;
  portfolioWithdrawals: number;
  unfunded: number;
  marketReturn: Record<string, number>;
  drawdown: Record<string, number>;
  events: TimelineEvent[];
  milestones: Milestone[];
}

const FIRE_MODE_LIST: FireMode[] = ['lean', 'full', 'fat', 'coast', 'barista', 'flamingo'];

function createLedger(): StepLedger {
  return {
    incomeBySource: {},
    activeIncome: 0,
    passiveIncome: 0,
    expensesByBucket: {},
    taxesPaid: 0,
    debtPayments: 0,
    portfolioWithdrawals: 0,
    unfunded: 0,
    marketReturn: {},
    drawdown: {},
    events: [],
    milestones: [],
  };
}

function cloneTax(tax: TaxConfig): TaxConfig {
  if (tax.flatRate !== undefined) return { flatRate: tax.flatRate };
  return { brackets: (tax.brackets ?? []).map((bracket) => ({ ...bracket })) };
}

function readOptions(options: unknown, label: string): Record<string, unknown> {
  if (options === undefined) return {};
  if (!isRecord(options)) throw new Error(`${label} must be an object.`);
  return options;
}

function readOptionBoolean(options: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = options[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new Error(`${key} must be true or false.`);
  return value;
}

export class FireEngine {
  readonly cfg: ResolvedConfig;
  readonly runMeta: { runIndex: number; totalRuns: number; seed: number; isMonteCarlo: boolean };
  readonly paramDefinitions: ParamDefinition[];
  readonly paramValues: ParamValues;

  private readonly captureSteps: boolean;
  private readonly accounts = new Map<string, AccountState>();
  private readonly assets = new Map<string, AssetState>();
  private readonly debts = new Map<string, DebtState>();
  private readonly incomes = new Map<string, IncomeState>();
  private readonly expenseBuckets = new Map<string, ExpenseState>();

  private fxRates: Record<string, number>;
  private tax: TaxConfig;
  private allocation: AllocationWeights;
  private readonly market: Record<string, { expectedReturn: number; volatility: number }>;

  private readonly marketHistory: Record<string, number[]> = {};
  private readonly marketIndex: Record<string, number> = {};
  private readonly marketPeak: Record<string, number> = {};
  private readonly drawdowns: Record<string, number> = {};
  private readonly lastReturns: Record<string, number> = {};

  private readonly reachedMilestones = new Set<string>();
  private readonly onceKeys = new Set<string>();
  private readonly guardrailStates = new Map<string, boolean>();
  private readonly carryforwardRooms = new Map<string, number>();
  private readonly carryforwardUpdatedStep = new Map<string, number>();
  private readonly activeStageExpenses = new Map<string, Set<string>>();
  private readonly activeStageIncomes = new Map<string, Set<string>>();
  private readonly retiredIncomes = new Set<string>();
  private taxFilers = 1;
  private baseTaxBrackets: TaxBracket[] | null = null;
  private pendingEvents: TimelineEvent[] = [];
  private pendingMilestones: Milestone[] = [];
  private currentPhase: string;
  private stepPhase: string;
  private stepIndex = 0;
  private year: number;
  private month = 1;
  private age: number;
  private inflationFactor = 1;
  private stepInflationFactor = 1;
  private inEndHook = false;
  private currentStep: StepLedger | null = null;

  private readonly steps: SimStep[] = [];
  private readonly yearPoints: YearPoint[] = [];
  private failed = false;

  private readonly fireAges: Record<FireMode, number | null> = {
    lean: null,
    full: null,
    fat: null,
    coast: null,
    barista: null,
    flamingo: null,
  };
  private peakLiquidNetWorth = -Infinity;
  private peakLiquidAge: number | null = null;
  private lowestLiquidNetWorth = Infinity;
  private lowestLiquidAge: number | null = null;
  private debtFreeAge: number | null = null;
  private endingLiquidNetWorth = 0;
  private endingNetWorth = 0;
  private endingTotalDebt = 0;

  constructor(rawConfig: FireConfig, options: EngineRunOptions) {
    this.cfg = normalizeConfig(rawConfig);
    this.captureSteps = options.captureSteps ?? true;
    this.runMeta = {
      runIndex: options.runIndex,
      totalRuns: options.totalRuns,
      seed: options.seed,
      isMonteCarlo: options.isMonteCarlo,
    };
    const explicitDefs = this.cfg.params.map((definition) => ({
      ...definition,
      ...(definition.options ? { options: definition.options.map((option) => ({ ...option })) } : {}),
      ...(definition.showIf ? { showIf: { ...definition.showIf } } : {}),
    }));
    const shouldAutoControls =
      rawConfig.autoControls === true || (rawConfig.autoControls !== false && explicitDefs.length === 0);
    if (shouldAutoControls) {
      const seenIds = new Set(explicitDefs.map((d) => d.id));
      const autoDefs = deriveAutoParamDefinitions(this.cfg).filter((d) => !seenIds.has(d.id));
      this.paramDefinitions = [...explicitDefs, ...autoDefs];
    } else {
      this.paramDefinitions = explicitDefs;
    }
    this.paramValues = resolveParamValues(this.paramDefinitions, options.params);
    if (shouldAutoControls) {
      applyAutoParamOverrides(this.cfg, this.paramValues);
    }

    for (const account of this.cfg.accounts) {
      this.accounts.set(account.id, {
        id: account.id,
        balance: account.balanceReporting,
        taxTreatment: account.taxTreatment,
        accessibleAge: account.accessibleAge,
        currency: account.currency,
        cashEquivalent: account.cashEquivalent,
        allocation: { ...account.allocation },
      });
    }
    for (const asset of this.cfg.assets) {
      this.assets.set(asset.id, { ...asset });
    }
    for (const debt of this.cfg.debts) {
      this.debts.set(debt.id, this.buildDebtState(debt));
    }
    for (const [id, income] of Object.entries(this.cfg.incomes)) {
      this.incomes.set(id, { ...income });
    }
    for (const [id, expense] of Object.entries(this.cfg.expenseBuckets)) {
      this.expenseBuckets.set(id, { ...expense });
    }

    this.fxRates = { ...this.cfg.fxRates };
    this.tax = cloneTax(this.cfg.tax);
    this.taxFilers = this.cfg.tax.filers ?? 1;
    if (this.tax.brackets) {
      const factor = Math.max(1, this.taxFilers);
      this.baseTaxBrackets = this.tax.brackets.map((b) => ({
        upTo: b.upTo == null ? null : b.upTo / factor,
        rate: b.rate,
      }));
    }
    this.allocation = { ...this.cfg.allocation };
    this.market = {};
    for (const [assetClass, assumption] of Object.entries(this.cfg.market)) {
      this.market[assetClass] = { ...assumption };
      this.marketHistory[assetClass] = [];
      this.marketPeak[assetClass] = 1;
      this.drawdowns[assetClass] = 0;
      this.lastReturns[assetClass] = 0;
    }

    this.currentPhase = this.cfg.initialPhase;
    this.stepPhase = this.cfg.initialPhase;
    this.year = this.cfg.startYear;
    this.age = roundAge(this.cfg.startAge);
  }

  // ---------------------------------------------------------------------------
  // Simulation loop
  // ---------------------------------------------------------------------------

  run(script: FireScript): RunOutcome {
    const actions = createActions(this);
    this.setupStepContext(0);
    if (script.onInit) this.callHook(script.onInit, actions);

    const periods = this.cfg.periodsPerYear;
    for (let step = 0; step < this.cfg.totalSteps; step++) {
      this.setupStepContext(step);
      this.stepPhase = this.currentPhase;
      this.inEndHook = false;

      const ledger = createLedger();
      if (this.pendingEvents.length > 0) {
        ledger.events.push(...this.pendingEvents);
        this.pendingEvents = [];
      }
      if (this.pendingMilestones.length > 0) {
        ledger.milestones.push(...this.pendingMilestones);
        this.pendingMilestones = [];
      }
      this.currentStep = ledger;

      const isYearStart = periods === 1 || step % periods === 0;
      const isYearEnd = periods === 1 || step % periods === periods - 1;
      this.processDeclarativeIncomes();
      this.processDeclarativeStagesAndEvents(actions);
      this.processAutoFireStart();
      if (isYearStart) this.callHook(script.onYearStart, actions);
      if (periods === 12) this.callHook(script.onMonthStart, actions);
      this.processIncome();
      this.serviceDebts();
      this.payExpenses();
      this.applyMarketGrowth();
      this.inflationFactor = Math.pow(1 + this.cfg.inflationRate, (step + 1) / periods);

      this.inEndHook = true;
      if (periods === 12) this.callHook(script.onMonthEnd, actions);
      if (isYearEnd) this.callHook(script.onYearEnd, actions);
      this.processDeclarativeDebtPayments();
      this.processAutoFireEnd();
      this.inEndHook = false;
      this.finalizeStep();
      this.currentStep = null;
    }

    return this.buildOutcome();
  }

  private setupStepContext(step: number): void {
    const periods = this.cfg.periodsPerYear;
    const yearIndex = Math.floor(step / periods);
    const monthIndex = step % periods;
    this.stepIndex = step;
    this.year = this.cfg.startYear + yearIndex;
    this.month = periods === 12 ? monthIndex + 1 : 1;
    this.age = roundAge(this.cfg.startAge + step / periods);
    this.stepInflationFactor = Math.pow(1 + this.cfg.inflationRate, step / periods);
    this.inflationFactor = this.stepInflationFactor;
  }

  private callHook(hook: FireHook | undefined, actions: FireActions): void {
    if (!hook) return;
    const sim = createSimSnapshotFromState(this.toSnapshotState());
    hook(sim, actions, sim.params);
  }

  private resolveNumOrFn(
    val: number | ((params: Readonly<ParamValues>) => number) | undefined,
    params: Readonly<ParamValues>,
  ): number | undefined {
    if (val === undefined) return undefined;
    return typeof val === 'function' ? val(params) : val;
  }

  private processDeclarativeStagesAndEvents(actions: FireActions): void {
    if (this.cfg.stages.length === 0 && this.cfg.events.length === 0) return;
    const sim = createSimSnapshotFromState(this.toSnapshotState());
    const params = sim.params;

    // 1. Declarative life stages (only active during their window, clean up on exit)
    for (const stage of this.cfg.stages) {
      const fromAge = this.resolveNumOrFn(stage.fromAge, params);
      const toAge = this.resolveNumOrFn(stage.toAge, params);
      const fromYear = this.resolveNumOrFn(stage.fromYear, params);
      const toYear = this.resolveNumOrFn(stage.toYear, params);

      let active = true;
      if (fromAge !== undefined && this.age + 1e-9 < fromAge) active = false;
      if (toAge !== undefined && this.age + 1e-9 >= toAge) active = false;
      if (fromYear !== undefined && this.year < fromYear) active = false;
      if (active && stage.when) active = Boolean(stage.when(sim, params));

      if (active) {
        if (stage.phase && this.currentPhase !== stage.phase) {
          this.setPhase(stage.phase);
        }
        if (stage.milestone && !this.reachedMilestones.has(stage.milestone)) {
          this.markMilestone(stage.milestone, stage.color ? { color: stage.color } : undefined);
        }
        if (stage.removeExpenses) {
          for (const id of stage.removeExpenses) {
            if (this.expenseBuckets.has(id)) this.removeExpenseBucket(id);
          }
        }
        if (stage.expenses) {
          const map = typeof stage.expenses === 'function' ? stage.expenses(params, sim) : stage.expenses;
          let added = this.activeStageExpenses.get(stage.id);
          if (!added) {
            added = new Set<string>();
            this.activeStageExpenses.set(stage.id, added);
          }
          for (const [id, amt] of Object.entries(map)) {
            this.setExpenseBucket(id, amt);
            added.add(id);
          }
        }
        if (stage.removeIncomes) {
          for (const id of stage.removeIncomes) {
            if (this.incomes.has(id)) this.removeIncome(id);
          }
        }
        if (stage.incomes) {
          const map = typeof stage.incomes === 'function' ? stage.incomes(params, sim) : stage.incomes;
          let added = this.activeStageIncomes.get(stage.id);
          if (!added) {
            added = new Set<string>();
            this.activeStageIncomes.set(stage.id, added);
          }
          for (const [id, amt] of Object.entries(map)) {
            this.setIncome(id, amt);
            added.add(id);
          }
        }
      } else {
        const prevExp = this.activeStageExpenses.get(stage.id);
        if (prevExp) {
          for (const id of prevExp) this.expenseBuckets.delete(id);
          this.activeStageExpenses.delete(stage.id);
        }
        const prevInc = this.activeStageIncomes.get(stage.id);
        if (prevInc) {
          for (const id of prevInc) this.incomes.delete(id);
          this.activeStageIncomes.delete(stage.id);
        }
      }
    }

    // 2. Declarative one-time life events
    this.cfg.events.forEach((evt: LifeEventConfig, idx: number) => {
      const key = `__evt_${evt.id ?? idx}`;
      if (this.onceKeys.has(key)) return;
      const atAge = this.resolveNumOrFn(evt.atAge, params);
      const atYear = this.resolveNumOrFn(evt.atYear, params);
      let triggered = true;
      if (atAge !== undefined && this.age + 1e-9 < atAge) triggered = false;
      if (atYear !== undefined && this.year < atYear) triggered = false;
      if (triggered && evt.when) triggered = Boolean(evt.when(sim, params));
      if (!triggered) return;

      this.onceKeys.add(key);
      if (evt.milestone) {
        this.markMilestone(evt.milestone, evt.color ? { color: evt.color } : undefined);
      }
      if (evt.log) {
        const msg = typeof evt.log === 'function' ? evt.log(sim, params) : evt.log;
        this.log(msg, { onlyOnRun: 0 });
      }
      if (evt.run) {
        evt.run(sim, actions, params);
      }
    });
  }
  private processDeclarativeIncomes(): void {
    for (const [id, inc] of Object.entries(this.cfg.incomes)) {
      const hasRule =
        inc.schedule !== undefined ||
        inc.fromAge !== undefined ||
        inc.toAge !== undefined ||
        inc.fromYear !== undefined ||
        inc.toYear !== undefined ||
        inc.growth !== undefined;
      if (!hasRule) continue;
      if (this.retiredIncomes.has(id)) {
        this.incomes.delete(id);
        continue;
      }

      let active = true;
      if (inc.fromAge !== undefined && this.age + 1e-9 < inc.fromAge) active = false;
      if (inc.toAge !== undefined && this.age + 1e-9 >= inc.toAge) active = false;
      if (inc.fromYear !== undefined && this.year < inc.fromYear) active = false;
      if (inc.toYear !== undefined && this.year > inc.toYear) active = false;

      if (!active) {
        this.incomes.delete(id);
        continue;
      }

      const opts: SetIncomeOptions = {
        currency: inc.currency,
        taxable: inc.taxable,
        inflationIndexed: inc.inflationIndexed,
        active: inc.active,
      };

      if (inc.schedule && inc.schedule.length > 0) {
        this.setIncomeSchedule(id, inc.schedule, opts);
      } else {
        let amount = inc.amount;
        if (inc.growth !== undefined && inc.growth !== 0) {
          const startCoord =
            inc.fromAge !== undefined
              ? this.age - inc.fromAge
              : inc.fromYear !== undefined
                ? this.year - inc.fromYear
                : this.age - this.cfg.startAge;
          amount *= Math.pow(1 + inc.growth, Math.max(0, startCoord));
        }
        this.setIncome(id, amount, opts);
      }
    }
  }

  resolveStageFireTarget(options?: { taxMargin?: number; discountRate?: number; swr?: number }): number {
    const swr = options?.swr ?? this.cfg.swr;
    const taxMargin = options?.taxMargin ?? 0;
    const discountRate = options?.discountRate ?? 0.035;
    const params = Object.freeze({ ...this.paramValues });
    const sim = createSimSnapshotFromState(this.toSnapshotState());

    const spendAtAge = (targetAge: number): number => {
      const targetYear = this.cfg.startYear + Math.round(targetAge - this.cfg.startAge);
      const buckets = new Map<string, number>();
      for (const [id, exp] of Object.entries(this.cfg.expenseBuckets)) {
        buckets.set(id, exp.amount * crossRate(this.fxRates, exp.currency, this.cfg.currency));
      }
      for (const stage of this.cfg.stages) {
        const fromAge = this.resolveNumOrFn(stage.fromAge, params);
        const toAge = this.resolveNumOrFn(stage.toAge, params);
        const fromYear = this.resolveNumOrFn(stage.fromYear, params);
        const toYear = this.resolveNumOrFn(stage.toYear, params);
        let active = true;
        if (fromAge !== undefined && targetAge + 1e-9 < fromAge) active = false;
        if (toAge !== undefined && targetAge + 1e-9 >= toAge) active = false;
        if (fromYear !== undefined && targetYear < fromYear) active = false;
        if (toYear !== undefined && targetYear > toYear) active = false;
        if (!active) continue;
        if (stage.removeExpenses) {
          for (const id of stage.removeExpenses) buckets.delete(id);
        }
        if (stage.expenses) {
          const map = typeof stage.expenses === 'function' ? stage.expenses(params, sim) : stage.expenses;
          for (const [id, amt] of Object.entries(map)) buckets.set(id, amt);
        }
      }
      let total = 0;
      for (const amt of buckets.values()) total += amt;
      return total;
    };

    const longTermSpend = spendAtAge(this.cfg.endAge);
    const base = fireNumber(longTermSpend, swr);
    let pvBridge = 0;
    const startA = Math.floor(this.age);
    const endA = Math.floor(this.cfg.endAge);
    for (let a = startA; a < endA; a += 1) {
      const delta = spendAtAge(a) - longTermSpend;
      if (delta > 0) {
        const t = a - startA + 1;
        pvBridge += delta / Math.pow(1 + discountRate, t);
      }
    }
    return (base + pvBridge) * (1 + taxMargin);
  }

  private processAutoFireStart(): void {
    const af = this.cfg.autoFire;
    if (!af) return;
    if (af.minRetireYear !== undefined && this.year < af.minRetireYear) return;
    if (af.minRetireAge !== undefined && this.age + 1e-9 < af.minRetireAge) return;
    if (this.currentPhase === 'retired') return;

    const sim = createSimSnapshotFromState(this.toSnapshotState());
    const netInvestable = sim.netLiquidWorth();
    const target = this.resolveStageFireTarget({ taxMargin: af.taxMargin ?? 0 });

    const yearsToRetire = Math.max(0, this.cfg.retirementAge - this.age);
    const coastTarget = sim.coastFireNumber(this.cfg.standardAnnualExpenses, yearsToRetire, 0.05, this.cfg.swr);
    this.once('__auto_coast', netInvestable >= coastTarget, () => {
      this.markMilestone('Coast FIRE', { color: '#2dd4bf' });
    });

    this.once('__auto_retire', netInvestable >= target, () => {
      this.retire({
        ...(af.retiredAllocation ? { allocation: af.retiredAllocation } : {}),
        milestone: 'Full FIRE',
      });
    });
  }

  private processDeclarativeDebtPayments(): void {
    let hasAnyDebt = false;
    let allPaid = true;
    for (const debt of this.debts.values()) {
      hasAnyDebt = true;
      if (debt.balanceNative > 0.01 && debt.annualPayment !== undefined && debt.annualPayment > 0) {
        const yearOk = debt.startYear === undefined || this.year >= debt.startYear;
        const ageOk = debt.startAge === undefined || this.age + 1e-9 >= debt.startAge;
        if (yearOk && ageOk) {
          const stepPay = debt.annualPayment / this.cfg.periodsPerYear;
          this.payDebt(debt.id, stepPay, this.cfg.cashAccount, { nominal: debt.nominal });
        }
      }
      if (debt.balanceNative > 0.01) allPaid = false;
    }
    if (hasAnyDebt && allPaid) {
      this.once('__auto_loans_paid', true, () => {
        this.markMilestone('Loans paid off', { color: '#22c55e' });
      });
    }
  }

  private processAutoFireEnd(): void {
    const af = this.cfg.autoFire;
    if (!af) return;
    const sim = createSimSnapshotFromState(this.toSnapshotState());
    this.once('__auto_nw_pos', sim.netWorth() >= 0, () => {
      this.markMilestone('Net worth > $0', { color: '#f59e0b' });
    });
    if (this.currentPhase === 'retired') return;
    const buffer = af.buffer ?? 0;
    const targets: SweepTarget[] =
      typeof af.sweep === 'function'
        ? af.sweep(sim, sim.params)
        : af.sweep ??
          [...this.accounts.values()]
            .filter((a) => a.id !== this.cfg.cashAccount && !a.cashEquivalent)
            .map((a) => a.id);
    if (targets.length > 0) {
      this.sweepSurplus(this.cfg.cashAccount, buffer, targets);
    }
  }
  resolveGuardrail(options?: GuardrailOptions): number {
    const key = options?.key ?? 'default';
    const trigger = options?.trigger ?? -0.15;
    const recover = options?.recover ?? -0.05;
    const cut = options?.cut ?? 0.1;
    const assetClass = options?.assetClass ?? 'equities';
    const dd = this.drawdowns[assetClass] ?? 0;
    let active = this.guardrailStates.get(key) ?? false;
    if (!active && dd < trigger) {
      active = true;
      this.guardrailStates.set(key, true);
    } else if (active && dd > recover) {
      active = false;
      this.guardrailStates.set(key, false);
    }
    return active ? Math.max(0, 1 - cut) : 1;
  }

  // ---------------------------------------------------------------------------
  // Step processing
  // ---------------------------------------------------------------------------

  private incomeStepReporting(income: IncomeState): number {
    const inflationAdjusted = income.inflationIndexed
      ? income.amount
      : income.amount / this.stepInflationFactor;
    const stepNative = inflationAdjusted / this.cfg.periodsPerYear;
    return stepNative * crossRate(this.fxRates, income.currency, this.cfg.currency);
  }

  private expenseStepReporting(expense: ExpenseState): number {
    const inflationAdjusted = expense.inflationIndexed
      ? expense.amount
      : expense.amount / this.stepInflationFactor;
    const stepNative = inflationAdjusted / this.cfg.periodsPerYear;
    return stepNative * crossRate(this.fxRates, expense.currency, this.cfg.currency);
  }

  private processIncome(): void {
    const ledger = this.currentStep!;
    const settlement = this.accounts.get(this.cfg.cashAccount)!;
    const entries: Array<{ id: string; income: IncomeState; gross: number }> = [];
    let annualTaxableIncome = 0;

    for (const [id, income] of this.incomes) {
      const gross = this.incomeStepReporting(income);
      entries.push({ id, income, gross });
      if (income.taxable) annualTaxableIncome += gross * this.cfg.periodsPerYear;
    }

    const rate = effectiveTaxRateFor(this.tax, annualTaxableIncome);
    for (const { id, income, gross } of entries) {
      ledger.incomeBySource[id] = gross;
      if (income.active) ledger.activeIncome += gross;
      else ledger.passiveIncome += gross;
      const taxDue = income.taxable ? gross * rate : 0;
      ledger.taxesPaid += taxDue;
      settlement.balance += gross - taxDue;
    }
  }

  private payExpenses(): void {
    const ledger = this.currentStep!;
    for (const [id, bucket] of this.expenseBuckets) {
      const need = this.expenseStepReporting(bucket);
      ledger.expensesByBucket[id] = need;
      if (need <= 1e-9) continue;
      const paid = this.drawLiquidity(need).paid;
      const shortfall = need - paid;
      if (shortfall > 0.01) {
        ledger.unfunded += shortfall;
        this.recordEvent(
          'warn',
          `Unfunded expense "${id}": short ${shortfall.toFixed(2)} ${this.cfg.currency}.`,
        );
      }
    }
  }

  private debtBalanceReporting(debt: DebtState, inflationFactor: number): number {
    const fx = crossRate(this.fxRates, debt.currency, this.cfg.currency);
    return (debt.balanceNative * fx) / (debt.nominal ? inflationFactor : 1);
  }

  private buildDebtState(init: NormalizedDebt): DebtState {
    const state: DebtState = {
      id: init.id,
      currency: init.currency,
      nominal: init.nominal,
      paymentType: init.paymentType,
      annualRate: init.annualRate,
      balanceNative: init.principalNative,
      remainingYears: init.remainingYears,
      minimumPayment: init.minimumPayment,
      ...(init.annualPayment !== undefined ? { annualPayment: init.annualPayment } : {}),
      ...(init.startYear !== undefined ? { startYear: init.startYear } : {}),
      ...(init.startAge !== undefined ? { startAge: init.startAge } : {}),
      shortTerm: init.shortTerm,
    };
    state.scheduledPayment = this.computeScheduledPayment(state);
    return state;
  }

  private computeScheduledPayment(debt: DebtState): number | undefined {
    if (debt.paymentType !== 'amortizing') return undefined;
    const periods = Math.max(1, Math.round(debt.remainingYears * this.cfg.periodsPerYear));
    const rate = periodicRate(debt.annualRate, this.cfg.periodsPerYear);
    let payment = annuityPayment(debt.balanceNative, rate, periods);
    if (debt.minimumPayment !== undefined) payment = Math.max(payment, debt.minimumPayment);
    return payment;
  }

  private serviceDebts(): void {
    const ledger = this.currentStep!;
    const periods = this.cfg.periodsPerYear;
    const stepFraction = 1 / periods;

    for (const debt of this.debts.values()) {
      if (debt.balanceNative <= 1e-9) {
        debt.remainingYears = Math.max(0, debt.remainingYears - stepFraction);
        continue;
      }

      const rate = periodicRate(debt.annualRate, periods);
      const isFinalPeriod = debt.remainingYears <= stepFraction + 1e-9;
      const interest =
        debt.paymentType === 'deferred_zero_interest' ? 0 : debt.balanceNative * rate;

      let scheduled: number;
      switch (debt.paymentType) {
        case 'amortizing':
          scheduled = isFinalPeriod
            ? debt.balanceNative + interest
            : (debt.scheduledPayment ?? debt.balanceNative + interest);
          break;
        case 'interest_only':
          scheduled = isFinalPeriod
            ? debt.balanceNative + interest
            : Math.max(interest, debt.minimumPayment ?? 0);
          break;
        case 'deferred_zero_interest':
          scheduled = isFinalPeriod ? debt.balanceNative : (debt.minimumPayment ?? 0);
          break;
      }
      scheduled = Math.max(0, Math.min(scheduled, debt.balanceNative + Math.max(0, interest)));
      debt.remainingYears = Math.max(0, debt.remainingYears - stepFraction);
      if (scheduled <= 1e-9) continue;

      const fx = crossRate(this.fxRates, debt.currency, this.cfg.currency);
      const priceFactor = debt.nominal ? this.stepInflationFactor : 1;
      const scheduledReporting = (scheduled * fx) / priceFactor;
      const paidReporting = this.drawLiquidity(scheduledReporting).paid;

      const nativeCredited = (paidReporting * priceFactor) / fx;
      const actualNative = Math.min(scheduled, Math.max(0, nativeCredited));
      const interestPaidNative = Math.min(actualNative, Math.max(0, interest));
      const principalPaidNative = Math.min(
        debt.balanceNative,
        Math.max(0, actualNative - interestPaidNative),
      );

      debt.balanceNative = Math.max(0, debt.balanceNative - principalPaidNative);
      if (debt.balanceNative <= 1e-8) debt.balanceNative = 0;

      const factor = fx / priceFactor;
      const interestReporting = interestPaidNative * factor;
      const principalReporting = principalPaidNative * factor;
      ledger.debtPayments += interestReporting + principalReporting;

      const shortfall = scheduledReporting - (interestReporting + principalReporting);
      if (shortfall > 0.01) {
        ledger.unfunded += shortfall;
        this.recordEvent(
          'warn',
          `Unfunded debt payment "${debt.id}": short ${shortfall.toFixed(2)} ${this.cfg.currency}.`,
        );
      }
    }
  }

  private sampleReturn(assetClass: string, assumption: { expectedReturn: number; volatility: number }): number {
    const periods = this.cfg.periodsPerYear;
    const drift = Math.pow(1 + assumption.expectedReturn, 1 / periods);
    if (!this.runMeta.isMonteCarlo || assumption.volatility === 0) return drift - 1;
    const z = seededNormal(this.runMeta.seed, this.runMeta.runIndex, this.stepIndex, assetClass);
    const volatility = assumption.volatility;
    const factor =
      drift * Math.exp(volatility * Math.sqrt(1 / periods) * z - 0.5 * (volatility * volatility) / periods);
    return factor - 1;
  }

  private applyMarketGrowth(): void {
    const ledger = this.currentStep!;
    const periods = this.cfg.periodsPerYear;
    const returns: Record<string, number> = {};

    for (const [assetClass, assumption] of Object.entries(this.market)) {
      returns[assetClass] = this.sampleReturn(assetClass, assumption);
    }

    for (const account of this.accounts.values()) {
      let blended = 0;
      for (const [assetClass, weight] of Object.entries(account.allocation)) {
        blended += weight * (returns[assetClass] ?? 0);
      }
      account.balance = Math.max(0, account.balance * (1 + blended));
    }

    for (const asset of this.assets.values()) {
      asset.valueNative *= Math.pow(1 + asset.appreciation, 1 / periods);
    }

    for (const [assetClass, value] of Object.entries(returns)) {
      const history = this.marketHistory[assetClass];
      history.push(value);
      const nextIndex = (this.marketIndex[assetClass] ?? 1) * (1 + value);
      this.marketIndex[assetClass] = nextIndex;
      const peak = Math.max(this.marketPeak[assetClass] ?? 1, nextIndex);
      this.marketPeak[assetClass] = peak;
      this.drawdowns[assetClass] = nextIndex / peak - 1;
      this.lastReturns[assetClass] = value;
    }

    ledger.marketReturn = { ...returns };
    ledger.drawdown = { ...this.drawdowns };
  }

  private assetValueReporting(asset: AssetState): number {
    return asset.valueNative * crossRate(this.fxRates, asset.currency, this.cfg.currency);
  }

  private finalizeStep(): void {
    const ledger = this.currentStep!;
    const state = this.toSnapshotState();
    const sim = createSimSnapshotFromState(state);

    const balances: Record<string, number> = {};
    for (const [id, account] of Object.entries(state.accounts)) balances[id] = account.balance;
    const assets: Record<string, number> = {};
    for (const [id, asset] of Object.entries(state.assets)) assets[id] = asset.valueReporting;
    const debts: Record<string, number> = {};
    for (const [id, debt] of Object.entries(state.debts)) debts[id] = debt.balanceReporting;

    const liquidNetWorth = liquidNetWorthState(state);
    const totalAssets = totalAssetsState(state);
    const totalDebt = totalDebtState(state);
    const totalNetWorth = totalAssets - totalDebt;

    const step: SimStep = {
      year: state.year,
      month: state.month,
      age: state.age,
      phase: this.stepPhase,
      balances,
      assets,
      debts,
      liquidNetWorth,
      totalAssets,
      totalDebt,
      totalNetWorth,
      incomeBySource: ledger.incomeBySource,
      activeIncome: ledger.activeIncome,
      passiveIncome: ledger.passiveIncome,
      expensesByBucket: ledger.expensesByBucket,
      taxesPaid: ledger.taxesPaid,
      debtPayments: ledger.debtPayments,
      portfolioWithdrawals: ledger.portfolioWithdrawals,
      marketReturn: ledger.marketReturn,
      drawdown: ledger.drawdown,
      fxRates: { ...this.fxRates },
      events: ledger.events,
      milestones: ledger.milestones,
      inflationFactor: this.inflationFactor,
    };

    if (this.captureSteps) this.steps.push(step);
    if (state.periodsPerYear === 1 || state.month === 12) {
      this.yearPoints.push({ year: state.year, age: state.age, liquidNetWorth });
    }

    for (const mode of FIRE_MODE_LIST) {
      if (this.fireAges[mode] === null && sim.fireProgress(mode, this.cfg.standardAnnualExpenses) >= 1 - 1e-9) {
        this.fireAges[mode] = state.age;
      }
    }
    if (liquidNetWorth > this.peakLiquidNetWorth) {
      this.peakLiquidNetWorth = liquidNetWorth;
      this.peakLiquidAge = state.age;
    }
    if (liquidNetWorth < this.lowestLiquidNetWorth) {
      this.lowestLiquidNetWorth = liquidNetWorth;
      this.lowestLiquidAge = state.age;
    }
    if (this.debtFreeAge === null && totalDebt <= 0.005) this.debtFreeAge = state.age;

    this.endingLiquidNetWorth = liquidNetWorth;
    this.endingNetWorth = totalNetWorth;
    this.endingTotalDebt = totalDebt;
    if (ledger.unfunded > 0.01) this.failed = true;
  }

  private buildOutcome(): RunOutcome {
    const summary: SimulationSummary = {
      fireAges: { ...this.fireAges },
      peakLiquidNetWorth: Number.isFinite(this.peakLiquidNetWorth) ? this.peakLiquidNetWorth : 0,
      peakLiquidAge: this.peakLiquidAge,
      lowestLiquidNetWorth: Number.isFinite(this.lowestLiquidNetWorth) ? this.lowestLiquidNetWorth : 0,
      lowestLiquidAge: this.lowestLiquidAge,
      debtFreeAge: this.debtFreeAge,
      endingLiquidNetWorth: this.endingLiquidNetWorth,
      endingNetWorth: this.endingNetWorth,
      endingTotalDebt: this.endingTotalDebt,
      successRate: this.failed ? 0 : 1,
      successfulRuns: this.failed ? 0 : 1,
      totalRuns: 1,
    };
    return {
      steps: this.steps,
      yearPoints: this.yearPoints,
      summary,
      failed: this.failed,
    };
  }

  getAccountSummaryMeta(): Record<string, AccountSummaryMeta> {
    const out: Record<string, AccountSummaryMeta> = {};
    for (const account of this.accounts.values()) {
      out[account.id] = {
        taxTreatment: account.taxTreatment,
        cashEquivalent: account.cashEquivalent,
        accessibleAge: account.accessibleAge,
      };
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Snapshot export
  // ---------------------------------------------------------------------------

  toSnapshotState(): SimSnapshotState {
    const accounts: Record<string, SnapshotAccount> = {};
    for (const account of this.accounts.values()) {
      accounts[account.id] = {
        balance: account.balance,
        taxTreatment: account.taxTreatment,
        accessibleAge: account.accessibleAge,
        currency: account.currency,
      };
    }
    const assets: Record<string, SnapshotAsset> = {};
    for (const asset of this.assets.values()) {
      assets[asset.id] = {
        valueReporting: this.assetValueReporting(asset),
        liquid: asset.liquid,
        currency: asset.currency,
        appreciation: asset.appreciation,
        costBasis: asset.costBasisNative,
      };
    }
    const debts: Record<string, SnapshotDebt> = {};
    for (const debt of this.debts.values()) {
      debts[debt.id] = {
        balanceReporting: this.debtBalanceReporting(debt, this.inflationFactor),
        shortTerm: debt.shortTerm,
      };
    }
    const incomes: Record<string, SnapshotIncome> = {};
    for (const [id, income] of this.incomes) incomes[id] = { ...income };
    const expenses: Record<string, SnapshotExpense> = {};
    for (const [id, expense] of this.expenseBuckets) expenses[id] = { ...expense };

    const market: SimSnapshotState['market'] = {};
    for (const [assetClass, assumption] of Object.entries(this.market)) {
      market[assetClass] = { ...assumption };
    }
    const marketHistory: Record<string, number[]> = {};
    for (const [assetClass, history] of Object.entries(this.marketHistory)) {
      marketHistory[assetClass] = [...history];
    }

    return {
      runMeta: { ...this.runMeta },
      year: this.year,
      month: this.month,
      age: this.age,
      stepIndex: this.stepIndex,
      phase: this.currentPhase,
      periodsPerYear: this.cfg.periodsPerYear,
      stepInflationFactor: this.stepInflationFactor,
      inflationFactor: this.inflationFactor,
      reportingCurrency: this.cfg.currency,
      fxRates: { ...this.fxRates },
      accounts,
      assets,
      debts,
      incomes,
      expenses,
      allocation: { ...this.allocation },
      market,
      marketHistory,
      drawdowns: { ...this.drawdowns },
      lastReturns: { ...this.lastReturns },
      tax: cloneTax(this.tax),
      swr: this.cfg.swr,
      fireExpenses: { ...this.cfg.fireExpenses },
      retirementAge: this.cfg.retirementAge,
      baristaIncome: this.cfg.baristaIncome,
      reachedMilestones: new Set(this.reachedMilestones),
      paramValues: { ...this.paramValues },
      guardrailResolver: (options?: GuardrailOptions) => this.resolveGuardrail(options),
      stageFireTargetResolver: (options?: { taxMargin?: number; discountRate?: number; swr?: number }) =>
        this.resolveStageFireTarget(options),
    };
  }

  // ---------------------------------------------------------------------------
  // Validation helpers
  // ---------------------------------------------------------------------------

  private requireAccount(accountName: string): AccountState {
    const account = this.accounts.get(accountName);
    if (!account) {
      throw new Error(
        `Unknown account "${accountName}". Available accounts: ${[...this.accounts.keys()].join(', ')}.`,
      );
    }
    return account;
  }

  private requireAsset(assetId: string): AssetState {
    const asset = this.assets.get(assetId);
    if (!asset) {
      throw new Error(
        `Unknown asset "${assetId}". Available assets: ${[...this.assets.keys()].join(', ') || '(none)'}.`,
      );
    }
    return asset;
  }

  private requireDebt(debtId: string): DebtState {
    const debt = this.debts.get(debtId);
    if (!debt) {
      throw new Error(
        `Unknown debt "${debtId}". Available debts: ${[...this.debts.keys()].join(', ') || '(none)'}.`,
      );
    }
    return debt;
  }

  private recordEvent(level: 'info' | 'warn', message: string, type: TimelineEvent['type'] = 'log'): void {
    const event: TimelineEvent = {
      type,
      level,
      message,
      stepIndex: this.stepIndex,
      year: this.year,
      age: this.age,
      phase: this.currentPhase,
    };
    if (this.currentStep) this.currentStep.events.push(event);
    else this.pendingEvents.push(event);
  }

  // ---------------------------------------------------------------------------
  // Withdrawal plumbing
  // ---------------------------------------------------------------------------

  private withdrawalRateFor(account: AccountState, gross: number, overrideRate?: number): number {
    if (account.taxTreatment === 'tax_free') return 0;
    if (overrideRate !== undefined) return overrideRate;
    if (account.taxTreatment === 'taxable') return 0;
    return effectiveTaxRateFor(this.tax, gross);
  }

  private pullFromAccount(
    account: AccountState,
    netWanted: number,
    overrideRate?: number,
  ): { gross: number; tax: number; net: number } {
    const net = Math.max(0, netWanted);
    if (net <= 1e-12 || account.balance <= 1e-12) return { gross: 0, tax: 0, net: 0 };

    let rate = this.withdrawalRateFor(account, net, overrideRate);
    let grossWanted = net / (1 - rate);
    for (let iteration = 0; iteration < 8; iteration++) {
      const nextRate = this.withdrawalRateFor(account, grossWanted, overrideRate);
      if (Math.abs(nextRate - rate) < 1e-10) break;
      rate = nextRate;
      grossWanted = net / (1 - rate);
    }
    rate = this.withdrawalRateFor(account, grossWanted, overrideRate);
    grossWanted = net / (1 - rate);
    if (!Number.isFinite(grossWanted)) {
      throw new Error('Withdrawal gross-up failed because the tax rate is too high.');
    }

    if (account.balance >= grossWanted - 1e-9) {
      const gross = Math.min(account.balance, grossWanted);
      const tax = Math.max(0, gross - net);
      account.balance = Math.max(0, account.balance - gross);
      return { gross, tax, net };
    }

    const gross = account.balance;
    const partialRate = this.withdrawalRateFor(account, gross, overrideRate);
    const tax = Math.max(0, gross * partialRate);
    account.balance = 0;
    return { gross, tax, net: Math.max(0, gross - tax) };
  }

  /** Pays an obligation from settlement cash first, then from the fallback order. */
  private drawLiquidity(netNeed: number): { paid: number } {
    if (netNeed <= 1e-12) return { paid: 0 };
    const ledger = this.currentStep;
    const settlement = this.accounts.get(this.cfg.cashAccount)!;
    const fromCash = Math.min(settlement.balance, netNeed);
    settlement.balance = Math.max(0, settlement.balance - fromCash);
    let remaining = netNeed - fromCash;

    let portfolioNet = 0;
    let taxes = 0;
    if (remaining > 1e-9) {
      for (const accountId of this.cfg.withdrawalOrder) {
        if (remaining <= 1e-9) break;
        const account = this.accounts.get(accountId);
        if (!account) continue;
        if (this.age + 1e-9 < account.accessibleAge) continue;
        const pull = this.pullFromAccount(account, remaining);
        if (pull.net <= 1e-12) continue;
        remaining -= pull.net;
        portfolioNet += pull.net;
        taxes += pull.tax;
      }
    }
    if (remaining < 1e-9) remaining = 0;
    if (ledger) {
      ledger.portfolioWithdrawals += portfolioNet;
      ledger.taxesPaid += taxes;
    }
    return { paid: Math.max(0, netNeed - remaining) };
  }

  // ---------------------------------------------------------------------------
  // Actions: accounts and cash flows
  // ---------------------------------------------------------------------------

  contribute(accountName: string, amount: number, options?: ContributeOptions): void {
    const account = this.requireAccount(String(accountName));
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'contribute options');
    const nominal = readOptionBoolean(opts, 'nominal', false);
    const currency =
      opts.currency === undefined
        ? this.cfg.currency
        : requireCurrency(this.fxRates, String(opts.currency), 'currency');
    const realAmount = nominal ? amount / this.inflationFactor : amount;
    account.balance += realAmount * crossRate(this.fxRates, currency, this.cfg.currency);
  }

  withdraw(accountName: string, amount: number, options?: WithdrawOptions): number {
    const account = this.requireAccount(String(accountName));
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'withdraw options');
    const nominal = readOptionBoolean(opts, 'nominal', false);
    const enforceAccessibleAge = readOptionBoolean(opts, 'enforceAccessibleAge', true);
    const realRequested = nominal ? amount / this.inflationFactor : amount;
    const requestedInRequestedBasis = realRequested;

    if (enforceAccessibleAge && this.age + 1e-9 < account.accessibleAge) {
      return requestedInRequestedBasis * (nominal ? this.inflationFactor : 1);
    }
    const realTaken = Math.min(account.balance, realRequested);
    if (realTaken <= 0) return requestedInRequestedBasis * (nominal ? this.inflationFactor : 1);

    account.balance = Math.max(0, account.balance - realTaken);
    if (account.id !== this.cfg.cashAccount) {
      const settlement = this.accounts.get(this.cfg.cashAccount)!;
      settlement.balance += realTaken;
      if (this.currentStep) this.currentStep.portfolioWithdrawals += realTaken;
    }
    const remainingReal = Math.max(0, realRequested - realTaken);
    return remainingReal * (nominal ? this.inflationFactor : 1);
  }

  withdrawOrdered(
    accountOrder: string[],
    amount: number,
    options?: WithdrawOrderedOptions,
  ): WithdrawOrderedResult {
    if (!Array.isArray(accountOrder)) throw new Error('accountOrder must be an array of account ids.');
    for (const accountId of accountOrder) {
      this.requireAccount(String(accountId));
    }
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'withdrawOrdered options');
    const enforceAccessibleAge = readOptionBoolean(opts, 'enforceAccessibleAge', true);
    let overrideRate: number | undefined;
    if (opts.grossUpTaxRate !== undefined) {
      assertUnitRate(opts.grossUpTaxRate, 'grossUpTaxRate');
      overrideRate = opts.grossUpTaxRate as number;
    }

    let remaining = amount;
    let withdrawn = 0;
    let taxPaid = 0;
    const byAccount: Record<string, { gross: number; tax: number; net: number }> = {};
    const addByAccount = (id: string, gross: number, tax: number, net: number) => {
      const previous = byAccount[id];
      byAccount[id] = {
        gross: (previous?.gross ?? 0) + gross,
        tax: (previous?.tax ?? 0) + tax,
        net: (previous?.net ?? 0) + net,
      };
    };

    if (amount > 0) {
      const settlement = this.accounts.get(this.cfg.cashAccount)!;
      for (const rawId of accountOrder) {
        if (remaining <= 1e-9) break;
        const account = this.requireAccount(String(rawId));
        if (account.id === this.cfg.cashAccount) {
          const taken = Math.min(account.balance, remaining);
          if (taken <= 0) continue;
          account.balance = Math.max(0, account.balance - taken);
          remaining -= taken;
          withdrawn += taken;
          addByAccount(account.id, taken, 0, taken);
          continue;
        }
        if (enforceAccessibleAge && this.age + 1e-9 < account.accessibleAge) continue;

        const pull = this.pullFromAccount(account, remaining, overrideRate);
        if (pull.net <= 1e-12) continue;
        settlement.balance += pull.net;
        remaining -= pull.net;
        withdrawn += pull.gross;
        taxPaid += pull.tax;
        addByAccount(account.id, pull.gross, pull.tax, pull.net);
        if (this.currentStep) {
          this.currentStep.portfolioWithdrawals += pull.net;
          this.currentStep.taxesPaid += pull.tax;
        }
      }
    }

    const frozenByAccount: Record<string, { gross: number; tax: number; net: number }> = {};
    for (const [id, entry] of Object.entries(byAccount)) frozenByAccount[id] = Object.freeze({ ...entry });
    return Object.freeze({
      withdrawn,
      remaining: Math.max(0, remaining),
      taxPaid,
      byAccount: Object.freeze(frozenByAccount),
    });
  }

  transfer(fromAccount: string, toAccount: string, amount: number, options?: TransferOptions): void {
    const from = this.requireAccount(String(fromAccount));
    const to = this.requireAccount(String(toAccount));
    if (from.id === to.id) throw new Error('transfer requires two different accounts.');
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'transfer options');
    const spread = opts.fxSpreadPct ?? 0;
    assertUnitRate(spread, 'fxSpreadPct');
    const moved = Math.min(from.balance, amount);
    if (moved <= 0) return;
    const fee = from.currency === to.currency ? 0 : moved * spread;
    from.balance = Math.max(0, from.balance - moved);
    to.balance += moved - fee;
  }

  rebalance(targetWeights: AllocationWeights): void {
    this.setAllocation(targetWeights);
    this.recordEvent('info', `Rebalanced portfolio to ${JSON.stringify(this.allocation)}.`);
  }

  // ---------------------------------------------------------------------------
  // Actions: assets
  // ---------------------------------------------------------------------------

  addAsset(assetId: string, value: number, annualAppreciation: number, options?: AddAssetOptions): void {
    const id = String(assetId ?? '').trim();
    if (!id) throw new Error('assetId must be a non-empty string.');
    if (this.assets.has(id)) throw new Error(`Asset "${id}" already exists.`);
    assertNonNegative(value, 'value');
    assertFinite(annualAppreciation, 'annualAppreciation');
    if (annualAppreciation <= -1) throw new Error('annualAppreciation must be greater than -1.');
    const opts = readOptions(options, 'addAsset options');
    const currency =
      opts.currency === undefined
        ? this.cfg.currency
        : requireCurrency(this.fxRates, String(opts.currency), 'currency');
    const costBasis = opts.costBasis === undefined ? value : opts.costBasis;
    assertNonNegative(costBasis, 'costBasis');
    this.assets.set(id, {
      id,
      valueNative: value,
      costBasisNative: costBasis,
      appreciation: annualAppreciation,
      liquid: readOptionBoolean(opts, 'liquid', false),
      currency,
    });
  }

  updateAssetValue(assetId: string, newValue: number): void {
    const asset = this.requireAsset(String(assetId));
    assertNonNegative(newValue, 'newValue');
    asset.valueNative = newValue;
  }

  sellAsset(assetId: string, feePct: number = 0, options?: SellAssetOptions): SellAssetResult {
    const asset = this.requireAsset(String(assetId));
    assertUnitRate(feePct, 'feePct');
    const opts = readOptions(options, 'sellAsset options');
    const capitalGainsTaxRate = opts.capitalGainsTaxRate ?? 0;
    assertUnitRate(capitalGainsTaxRate, 'capitalGainsTaxRate');
    const depositTo = String(opts.depositTo ?? 'taxable');
    const depositAccount = this.requireAccount(depositTo);

    const grossProceeds = this.assetValueReporting(asset);
    const fees = grossProceeds * feePct;
    const afterFees = grossProceeds - fees;
    const costBasisReporting =
      asset.costBasisNative * crossRate(this.fxRates, asset.currency, this.cfg.currency);
    const gain = Math.max(0, afterFees - costBasisReporting);
    const taxPaid = gain * capitalGainsTaxRate;
    const netProceeds = afterFees - taxPaid;

    this.assets.delete(asset.id);
    depositAccount.balance += netProceeds;
    if (this.currentStep) this.currentStep.taxesPaid += taxPaid;
    return Object.freeze({
      grossProceeds,
      fees,
      taxPaid,
      netProceeds,
    });
  }

  // ---------------------------------------------------------------------------
  // Actions: debts
  // ---------------------------------------------------------------------------

  addDebt(
    debtId: string,
    principal: number,
    annualRate: number,
    remainingYears: number,
    options?: AddDebtOptions,
  ): void {
    const id = String(debtId ?? '').trim();
    if (!id) throw new Error('debtId must be a non-empty string.');
    if (this.debts.has(id)) throw new Error(`Debt "${id}" already exists.`);
    assertNonNegative(principal, 'principal');
    assertNonNegative(annualRate, 'annualRate');
    assertPositive(remainingYears, 'remainingYears');
    const opts = readOptions(options, 'addDebt options');
    const paymentType = normalizePaymentType(opts.paymentType, 'paymentType');
    if (paymentType === 'deferred_zero_interest' && annualRate !== 0) {
      throw new Error('deferred_zero_interest debts must have an annualRate of 0.');
    }
    const currency =
      opts.currency === undefined
        ? this.cfg.currency
        : requireCurrency(this.fxRates, String(opts.currency), 'currency');
    let minimumPayment: number | undefined;
    if (opts.minimumPayment !== undefined) {
      assertNonNegative(opts.minimumPayment, 'minimumPayment');
      minimumPayment = opts.minimumPayment;
    }
    const init: NormalizedDebt = {
      id,
      principalNative: principal,
      annualRate,
      remainingYears,
      currency,
      paymentType,
      minimumPayment,
      nominal: readOptionBoolean(opts, 'nominal', false),
      shortTerm: readOptionBoolean(opts, 'shortTerm', false),
    };
    this.debts.set(id, this.buildDebtState(init));
  }

  payDebt(
    debtId: string,
    amount: number,
    fromAccount: string = 'taxable',
    options?: PayDebtOptions,
  ): PayDebtResult {
    const debt = this.requireDebt(String(debtId));
    const account = this.requireAccount(String(fromAccount));
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'payDebt options');
    const nominalPayment = readOptionBoolean(opts, 'nominal', false);
    const realAmount = nominalPayment ? amount / this.inflationFactor : amount;
    const fx = crossRate(this.fxRates, debt.currency, this.cfg.currency);
    const priceFactor = debt.nominal ? this.inflationFactor : 1;
    const availableReporting = Math.min(realAmount, account.balance);
    const nativeWanted = (availableReporting * priceFactor) / fx;
    const nativePaid = Math.min(debt.balanceNative, Math.max(0, nativeWanted));
    const costReporting = (nativePaid * fx) / priceFactor;
    if (nativePaid > 0) {
      debt.balanceNative = Math.max(0, debt.balanceNative - nativePaid);
      if (debt.balanceNative <= 1e-8) debt.balanceNative = 0;
      account.balance = Math.max(0, account.balance - costReporting);
      if (this.currentStep) this.currentStep.debtPayments += costReporting;
    }
    return Object.freeze({
      principalPaid: costReporting,
      interestPaid: 0,
      remainingBalance: this.debtBalanceReporting(debt, this.inflationFactor),
    });
  }

  refinanceDebt(debtId: string, newAnnualRate: number, newRemainingYears: number): void {
    const debt = this.requireDebt(String(debtId));
    assertNonNegative(newAnnualRate, 'newAnnualRate');
    assertPositive(newRemainingYears, 'newRemainingYears');
    if (debt.paymentType === 'deferred_zero_interest' && newAnnualRate !== 0) {
      throw new Error('deferred_zero_interest debts must keep an annualRate of 0.');
    }
    debt.annualRate = newAnnualRate;
    debt.remainingYears = newRemainingYears;
    debt.scheduledPayment = this.computeScheduledPayment(debt);
  }

  forgiveDebt(debtId: string, amount: number): void {
    const debt = this.requireDebt(String(debtId));
    assertNonNegative(amount, 'amount');
    const fx = crossRate(this.fxRates, debt.currency, this.cfg.currency);
    const priceFactor = debt.nominal ? this.inflationFactor : 1;
    const nativeForgiven = (amount * priceFactor) / fx;
    debt.balanceNative = Math.max(0, debt.balanceNative - Math.max(0, nativeForgiven));
    if (debt.balanceNative <= 1e-8) {
      debt.balanceNative = 0;
      debt.remainingYears = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // Actions: income, expenses, phase, tax, FX, allocation, annotations
  // ---------------------------------------------------------------------------

  setIncome(sourceId: string, amount: number, options?: SetIncomeOptions): void {
    const id = String(sourceId ?? '').trim();
    if (!id) throw new Error('sourceId must be a non-empty string.');
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'setIncome options');
    const currency =
      opts.currency === undefined
        ? this.cfg.currency
        : requireCurrency(this.fxRates, String(opts.currency), 'currency');
    this.incomes.set(id, {
      amount,
      currency,
      taxable: readOptionBoolean(opts, 'taxable', true),
      inflationIndexed: readOptionBoolean(opts, 'inflationIndexed', true),
      active: readOptionBoolean(opts, 'active', true),
    });
  }

  setIncomeSchedule(
    sourceId: string,
    keyframes: IncomeKeyframe[],
    options?: SetIncomeOptions,
  ): void {
    if (!Array.isArray(keyframes) || keyframes.length === 0) {
      throw new Error('setIncomeSchedule requires at least one keyframe.');
    }
    const useYear = keyframes[0].year !== undefined;
    const sorted = [...keyframes].sort((a, b) => {
      const ka = useYear ? (a.year ?? 0) : (a.age ?? 0);
      const kb = useYear ? (b.year ?? 0) : (b.age ?? 0);
      return ka - kb;
    });
    const coord = useYear ? this.year : this.age;
    const keyVal = (kf: IncomeKeyframe) => (useYear ? (kf.year ?? 0) : (kf.age ?? 0));

    let amount = sorted[0].amount;
    if (coord <= keyVal(sorted[0])) {
      amount = sorted[0].amount;
    } else if (coord >= keyVal(sorted[sorted.length - 1])) {
      const last = sorted[sorted.length - 1];
      const growth = last.growthAfter ?? 0;
      const elapsed = Math.max(0, coord - keyVal(last));
      amount = last.amount * Math.pow(1 + growth, elapsed);
    } else {
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const a = sorted[i];
        const b = sorted[i + 1];
        const ka = keyVal(a);
        const kb = keyVal(b);
        if (coord >= ka && coord < kb) {
          if (a.ramp) {
            const span = Math.max(1e-9, kb - ka);
            const t = (coord - ka) / span;
            amount = a.amount + (b.amount - a.amount) * t;
          } else {
            const growth = a.growthAfter ?? 0;
            const elapsed = Math.max(0, coord - ka);
            amount = a.amount * Math.pow(1 + growth, elapsed);
          }
          break;
        }
      }
    }
    this.setIncome(sourceId, Math.max(0, amount), options);
  }

  removeIncome(sourceId: string): void {
    if (!this.incomes.delete(String(sourceId))) {
      throw new Error(`Unknown income source "${sourceId}".`);
    }
  }

  setExpenseBucket(bucketId: string, amount: number, options?: SetExpenseOptions): void {
    const id = String(bucketId ?? '').trim();
    if (!id) throw new Error('bucketId must be a non-empty string.');
    assertNonNegative(amount, 'amount');
    const opts = readOptions(options, 'setExpenseBucket options');
    const currency =
      opts.currency === undefined
        ? this.cfg.currency
        : requireCurrency(this.fxRates, String(opts.currency), 'currency');
    this.expenseBuckets.set(id, {
      amount,
      currency,
      discretionary: readOptionBoolean(opts, 'discretionary', false),
      inflationIndexed: readOptionBoolean(opts, 'inflationIndexed', true),
    });
  }

  removeExpenseBucket(bucketId: string): void {
    if (!this.expenseBuckets.delete(String(bucketId))) {
      throw new Error(`Unknown expense bucket "${bucketId}".`);
    }
  }

  adjustAnnualExpense(delta: number, bucketId: string = 'general'): void {
    assertFinite(delta, 'delta');
    const id = String(bucketId ?? '').trim();
    if (!id) throw new Error('bucketId must be a non-empty string.');
    const existing = this.expenseBuckets.get(id);
    if (existing) {
      const deltaNative = delta / crossRate(this.fxRates, existing.currency, this.cfg.currency);
      existing.amount = Math.max(0, existing.amount + deltaNative);
      return;
    }
    this.expenseBuckets.set(id, {
      amount: Math.max(0, delta),
      currency: this.cfg.currency,
      discretionary: false,
      inflationIndexed: true,
    });
  }

  setPhase(phaseName: string): void {
    const name = String(phaseName ?? '').trim();
    if (!name) throw new Error('phaseName must be a non-empty string.');
    this.currentPhase = name;
    if (!this.inEndHook) this.stepPhase = name;
    this.recordEvent('info', `Phase → ${name}`, 'phase');
  }

  setTaxRate(rate: number): void {
    assertUnitRate(rate, 'rate');
    this.tax = { flatRate: rate };
  }

  setTaxBrackets(bracketsArray: TaxBracket[]): void {
    const normalized = normalizeTaxBrackets(bracketsArray, 'setTaxBrackets');
    this.baseTaxBrackets = normalized;
    this.tax = {
      brackets: this.taxFilers === 1 ? normalized : scaleTaxBrackets(normalized, this.taxFilers),
      filers: this.taxFilers,
    };
  }

  setTaxFilers(count: number): void {
    assertPositive(count, 'taxFilers');
    this.taxFilers = count;
    if (this.baseTaxBrackets) {
      this.tax = {
        ...(this.tax.preset ? { preset: this.tax.preset } : {}),
        filers: count,
        brackets: scaleTaxBrackets(this.baseTaxBrackets, count),
      };
    } else if (this.tax.brackets) {
      this.baseTaxBrackets = this.tax.brackets;
      this.tax = {
        filers: count,
        brackets: scaleTaxBrackets(this.baseTaxBrackets, count),
      };
    }
  }

  setFxRate(fromCurrency: string, toCurrency: string, newRate: number): void {
    const from = String(fromCurrency ?? '').trim().toUpperCase();
    const to = String(toCurrency ?? '').trim().toUpperCase();
    if (!from || !to) throw new Error('fromCurrency and toCurrency must be non-empty currency codes.');
    assertPositive(newRate, 'newRate');
    if (from === to) {
      if (Math.abs(newRate - 1) > 1e-9) throw new Error('An exchange rate from a currency to itself must be 1.');
      return;
    }
    const reporting = this.cfg.currency;
    if (from === reporting) {
      this.fxRates[to] = newRate;
      return;
    }
    if (to === reporting) {
      this.fxRates[from] = 1 / newRate;
      return;
    }
    const fromRate = this.fxRates[from];
    if (fromRate === undefined) {
      throw new Error(
        `Unknown currency "${from}". Available currencies: ${Object.keys(this.fxRates).join(', ')}.`,
      );
    }
    this.fxRates[to] = newRate * fromRate;
  }

  setAllocation(weights: AllocationWeights): void {
    const normalized = normalizeAllocation(weights, this.market, 'setAllocation');
    this.allocation = normalized;
    for (const account of this.accounts.values()) {
      if (!account.cashEquivalent) account.allocation = { ...normalized };
    }
  }

  once(key: string, conditionOrFn: boolean | (() => void), fn?: () => void): boolean {
    const id = String(key ?? '').trim();
    if (!id) throw new Error('once(key, ...) requires a non-empty key.');
    const condition = typeof conditionOrFn === 'function' ? true : Boolean(conditionOrFn);
    const callback = typeof conditionOrFn === 'function' ? conditionOrFn : fn;
    if (!condition || this.onceKeys.has(id)) return false;
    this.onceKeys.add(id);
    if (callback) callback();
    return true;
  }

  sweepSurplus(fromAccount: string, buffer: number, targets: SweepTarget[]): SweepSurplusResult {
    const from = this.requireAccount(String(fromAccount));
    assertNonNegative(buffer, 'buffer');
    if (!Array.isArray(targets)) throw new Error('targets must be an array.');
    let excess = Math.max(0, from.balance - buffer);
    let swept = 0;
    const byAccount: Record<string, number> = {};

    for (const rawTarget of targets) {
      const target = typeof rawTarget === 'string' ? { account: rawTarget } : rawTarget;
      const dest = this.requireAccount(String(target.account));
      if (dest.id === from.id) continue;
      let room = Infinity;
      if (target.maxAnnual !== undefined) {
        assertNonNegative(target.maxAnnual, 'maxAnnual');
        if (target.carryforwardKey) {
          const cfKey = String(target.carryforwardKey);
          const lastUpdated = this.carryforwardUpdatedStep.get(cfKey);
          let availableRoom = this.carryforwardRooms.get(cfKey) ?? 0;
          if (lastUpdated !== this.stepIndex) {
            availableRoom += target.maxAnnual;
            this.carryforwardRooms.set(cfKey, availableRoom);
            this.carryforwardUpdatedStep.set(cfKey, this.stepIndex);
          }
          room = availableRoom;
        } else {
          room = target.maxAnnual / this.cfg.periodsPerYear;
        }
      }
      const move = Math.min(excess, room);
      if (move > 1e-9) {
        from.balance = Math.max(0, from.balance - move);
        dest.balance += move;
        excess -= move;
        swept += move;
        byAccount[dest.id] = (byAccount[dest.id] ?? 0) + move;
        if (target.carryforwardKey && target.maxAnnual !== undefined) {
          const cfKey = String(target.carryforwardKey);
          const prev = this.carryforwardRooms.get(cfKey) ?? 0;
          this.carryforwardRooms.set(cfKey, Math.max(0, prev - move));
        }
      }
    }

    return Object.freeze({
      swept,
      remaining: Math.max(0, excess),
      byAccount: Object.freeze(byAccount),
    });
  }

  retire(options?: RetireOptions): void {
    const opts = readOptions(options, 'retire options');
    const keepActive = readOptionBoolean(opts, 'keepActiveIncomes', false);
    if (!keepActive) {
      for (const [id, income] of [...this.incomes.entries()]) {
        if (income.active) {
          this.incomes.delete(id);
          this.retiredIncomes.add(id);
        }
      }
    }
    const phase = typeof opts.phase === 'string' && opts.phase.trim() ? opts.phase.trim() : 'retired';
    this.setPhase(phase);
    if (opts.allocation) {
      this.setAllocation(opts.allocation as AllocationWeights);
    }
    const milestone =
      typeof opts.milestone === 'string' && opts.milestone.trim() ? opts.milestone.trim() : 'Full FIRE';
    const color = typeof opts.color === 'string' && opts.color.trim() ? opts.color.trim() : '#22c55e';
    this.markMilestone(milestone, { color });
    const shouldLog = readOptionBoolean(opts, 'log', true);
    if (shouldLog) {
      this.log(`Retired at age ${this.age.toFixed(0)} (liquid ${this.cfg.currency} ${Math.round(this.currentLiquidNetWorth()).toLocaleString()}).`, {
        onlyOnRun: 0,
      });
    }
  }

  private currentLiquidNetWorth(): number {
    return liquidNetWorthState(this.toSnapshotState());
  }

  markMilestone(label: string, options?: MarkMilestoneOptions): void {
    const text = String(label ?? '').trim();
    if (!text) throw new Error('Milestone label must be a non-empty string.');
    if (this.reachedMilestones.has(text)) return;
    const opts = readOptions(options, 'markMilestone options');
    const phase =
      typeof opts.phase === 'string' && opts.phase.trim().length > 0 ? opts.phase.trim() : this.currentPhase;
    const color =
      typeof opts.color === 'string' && opts.color.trim().length > 0 ? opts.color.trim() : undefined;
    this.reachedMilestones.add(text);
    const milestone: Milestone = {
      label: text,
      stepIndex: this.stepIndex,
      year: this.year,
      age: this.age,
      phase,
      ...(color ? { color } : {}),
    };
    if (this.currentStep) this.currentStep.milestones.push(milestone);
    else this.pendingMilestones.push(milestone);
  }

  log(message: string, options?: LogOptions): void {
    const opts = readOptions(options, 'log options');
    const onlyOnRun = opts.onlyOnRun;
    if (onlyOnRun !== undefined) {
      assertFinite(onlyOnRun, 'onlyOnRun');
      if (Math.trunc(onlyOnRun) !== this.runMeta.runIndex) return;
    }
    const level = opts.level === 'warn' ? 'warn' : 'info';
    this.recordEvent(level, String(message));
  }

}
