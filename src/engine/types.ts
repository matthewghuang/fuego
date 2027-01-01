export type TimeStep = 'year' | 'month';
export type TaxTreatment = 'taxable' | 'tax_free' | 'tax_deferred';
export type PaymentType = 'amortizing' | 'interest_only' | 'deferred_zero_interest';
export type FireMode = 'lean' | 'full' | 'fat' | 'coast' | 'barista' | 'flamingo';
export type AllocationWeights = Record<string, number>;

export type ParamValue = boolean | number | string;
export type ParamType = 'toggle' | 'number' | 'slider' | 'currency' | 'percent' | 'select' | 'text';
export type ParamValues = Record<string, ParamValue>;

export interface ParamOption {
  label: string;
  value: ParamValue;
}

/** Script-defined interactive control shown in the Controls panel. */
export interface ParamDefinition {
  id: string;
  type: ParamType;
  label: string;
  default: ParamValue;
  description?: string;
  group?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  currency?: string;
  options?: ParamOption[];
  /** Show this control only when every entry equals the current parameter value. */
  showIf?: Record<string, ParamValue>;
}

export interface MarketAssumption {
  /** Expected annual real (inflation-adjusted) arithmetic return. */
  expectedReturn: number;
  /** Annualized standard deviation of real returns. */
  volatility: number;
}

export interface MarketConfig {
  equities?: MarketAssumption;
  bonds?: MarketAssumption;
  cash?: MarketAssumption;
  [assetClass: string]: MarketAssumption | undefined;
}

export type TaxPreset = 'CA' | 'US';

export interface TaxBracket {
  /** Upper bound of real annual income in this bracket. Use null/undefined for no limit. */
  upTo?: number | null;
  /** Marginal rate, 0 to 1. */
  rate: number;
}

export interface TaxConfig {
  /** Flat rate overrides brackets when defined. */
  flatRate?: number;
  /** Progressive brackets in real reporting-currency annual income. */
  brackets?: TaxBracket[];
  /** Built-in progressive tax bracket preset ('CA' | 'US'). */
  preset?: TaxPreset;
  /** Number of tax filers (scales bracket thresholds, e.g., 2 for married/dual-filer). */
  filers?: number;
}

export interface FireExpenseTargets {
  /** Annual real expenses for Lean FIRE. Defaults to 70% of standard. */
  lean?: number;
  /** Annual real expenses for Full FIRE. Defaults to initial bucket total. */
  standard?: number;
  /** Annual real expenses for Fat FIRE. Defaults to 150% of standard. */
  fat?: number;
}

export interface AccountConfig {
  id: string;
  /** Initial balance in account currency, real (today's) terms. */
  balance: number;
  taxTreatment?: TaxTreatment;
  /** Earliest age at which withdrawals are allowed when enforceAccessibleAge is true. */
  accessibleAge?: number;
  /** Currency of the initial balance. Converted to reporting currency at initial fx. */
  currency?: string;
  /** Optional account-level target allocation. Defaults to config.allocation. */
  allocation?: AllocationWeights;
  /** Cash-equivalent accounts earn the cash asset class and ignore global allocation changes. */
  cashEquivalent?: boolean;
}

export interface AssetConfig {
  id: string;
  /** Value in the asset currency, real (today's) terms. */
  value: number;
  /** Annual real appreciation rate. */
  appreciation?: number;
  liquid?: boolean;
  currency?: string;
  /** Cost basis in the asset currency. Defaults to value. */
  costBasis?: number;
}

export interface DebtConfig {
  id: string;
  /** Principal in debt currency. */
  principal: number;
  /** Annual interest rate. Nominal when nominal is true, otherwise real. */
  annualRate: number;
  remainingYears: number;
  currency?: string;
  paymentType?: PaymentType;
  /** Optional extra/minimum payment per period in debt currency, in the same real/nominal basis. */
  minimumPayment?: number;
  /** Optional annual payment amount paid from cashAccount once startYear/startAge is reached. */
  annualPayment?: number;
  /** Optional calendar year to begin annualPayment. */
  startYear?: number;
  /** Optional age to begin annualPayment. */
  startAge?: number;
  /** When true, annualRate and payments are nominal (for example, a fixed-rate mortgage). */
  nominal?: boolean;
  /** Short-term debts are subtracted from liquid net worth. */
  shortTerm?: boolean;
}

export interface IncomeConfig {
  id: string;
  /** Annual amount in source currency, real (today's) terms when inflationIndexed is true. */
  amount?: number;
  taxable?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
  /** Active income (salary) vs passive income (rental, pension). Defaults to true. */
  active?: boolean;
  /** Optional inclusive start age for this income. */
  fromAge?: number;
  /** Optional exclusive end age for this income. */
  toAge?: number;
  /** Optional inclusive start calendar year. */
  fromYear?: number;
  /** Optional inclusive end calendar year. */
  toYear?: number;
  /** Optional real annual growth rate after start. */
  growth?: number;
  /** Optional interpolated keyframe schedule (replaces manual setIncomeSchedule calls). */
  schedule?: IncomeKeyframe[];
}

export interface ExpenseConfig {
  id: string;
  /** Annual amount in bucket currency, real (today's) terms when inflationIndexed is true. */
  amount: number;
  discretionary?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
}

export interface FireConfig {
  startAge: number;
  endAge: number;
  startYear?: number;
  stepSize?: TimeStep;
  currency?: string;
  inflationRate?: number;
  swr?: number;
  retirementAge?: number;
  baristaIncome?: number;
  fireExpenses?: FireExpenseTargets;
  initialPhase?: string;
  allocation?: AllocationWeights;
  market?: MarketConfig;
  tax?: TaxConfig;
  /** Rates as units of each currency per 1 unit of reporting currency. */
  fx?: Record<string, number>;
  accounts: AccountConfig[];
  assets?: AssetConfig[];
  debts?: DebtConfig[];
  incomes?: IncomeConfig[];
  expenseBuckets?: ExpenseConfig[];
  /** Account order used when automatic cash-flow settlement needs cash. */
  withdrawalOrder?: string[];
  /** Account that receives income and pays expenses. Defaults to "cash" when present. */
  cashAccount?: string;
  /** Base seed for Monte Carlo runs. Defaults to 42. */
  seed?: number;
  /** Interactive controls rendered in the UI and read with sim.param(). */
  params?: ParamDefinition[];
  /** Declarative one-time life events triggered by age, year, or condition. */
  events?: LifeEventConfig[];
  /** Declarative life-stage expense/income overrides active over age/year windows. */
  stages?: LifeStageConfig[];
  /** Zero-hook FIRE automation: auto-retire, auto-coast milestone, and auto-sweep surplus. */
  autoFire?: boolean | AutoFireConfig;
  /** Automatically generate Controls when config.params is omitted. Default: true. */
  autoControls?: boolean;
}

export interface AutoFireConfig {
  /** Emergency cash buffer kept in cashAccount before sweeping surplus. Default: 0. */
  buffer?: number;
  /** Tax margin added to stageFireTarget (e.g. 0.08 for 8%). Default: 0. */
  taxMargin?: number;
  /** Target allocation once retired. */
  retiredAllocation?: AllocationWeights;
  /** Target accounts (or dynamic function returning targets) to sweep surplus into. */
  sweep?: SweepTarget[] | ((sim: FireSim, params: Readonly<ParamValues>) => SweepTarget[]);
  /** Earliest calendar year to allow Coast/Full FIRE retirement. */
  minRetireYear?: number;
  /** Earliest age to allow Coast/Full FIRE retirement. */
  minRetireAge?: number;
}
export interface RunMeta {
  runIndex: number;
  totalRuns: number;
  seed: number;
  isMonteCarlo: boolean;
}

export interface AccountMeta {
  taxTreatment: TaxTreatment;
  accessibleAge: number;
  currency: string;
}

export interface AssetMeta {
  liquid: boolean;
  currency: string;
  appreciation: number;
  costBasis: number;
}

export interface FireProgressOptions {
  swr?: number;
  leanExpenses?: number;
  fatExpenses?: number;
  yearsToRetire?: number;
  retirementAge?: number;
  realReturn?: number;
  partTimeIncome?: number;
}

export interface ContributeOptions {
  nominal?: boolean;
  currency?: string;
}

export interface WithdrawOptions {
  nominal?: boolean;
  enforceAccessibleAge?: boolean;
}

export interface WithdrawOrderedOptions {
  /** Uniform tax withholding rate. TFSA-style tax_free accounts remain untaxed. */
  grossUpTaxRate?: number;
  enforceAccessibleAge?: boolean;
}

export interface WithdrawOrderedAccountResult {
  gross: number;
  tax: number;
  net: number;
}

export interface WithdrawOrderedResult {
  /** Gross amount removed from accounts (includes withheld tax). */
  withdrawn: number;
  /** Net spending need that could not be funded. */
  remaining: number;
  taxPaid: number;
  byAccount: Record<string, WithdrawOrderedAccountResult>;
}

export interface TransferOptions {
  fxSpreadPct?: number;
}

export interface AddAssetOptions {
  liquid?: boolean;
  currency?: string;
  costBasis?: number;
}

export interface SellAssetOptions {
  capitalGainsTaxRate?: number;
  depositTo?: string;
}

export interface SellAssetResult {
  grossProceeds: number;
  fees: number;
  taxPaid: number;
  netProceeds: number;
}

export interface AddDebtOptions {
  currency?: string;
  paymentType?: PaymentType;
  minimumPayment?: number;
  nominal?: boolean;
  shortTerm?: boolean;
}

export interface PayDebtOptions {
  /** When true, `amount` is treated as nominal currency and converted to real automatically. */
  nominal?: boolean;
}

export interface PayDebtResult {
  principalPaid: number;
  interestPaid: number;
  remainingBalance: number;
}

export interface SweepTargetConfig {
  account: string;
  /** Maximum annual real contribution to this account in this step. */
  maxAnnual?: number;
  /** Optional carryforward key; unused annual room rolls forward to future years. */
  carryforwardKey?: string;
  currency?: string;
}

export type SweepTarget = string | SweepTargetConfig;

export interface SweepSurplusResult {
  swept: number;
  remaining: number;
  byAccount: Record<string, number>;
}

export interface RetireOptions {
  allocation?: AllocationWeights;
  phase?: string;
  milestone?: string;
  color?: string;
  log?: boolean;
  keepActiveIncomes?: boolean;
}

export interface IncomeKeyframe {
  year?: number;
  age?: number;
  amount: number;
  /** Optional real annual growth rate applied after this keyframe until the next keyframe. */
  growthAfter?: number;
  /** When true, linearly interpolates to the next keyframe instead of stepping. */
  ramp?: boolean;
}

export interface GuardrailOptions {
  /** Drawdown threshold to trigger spending cut (default: -0.15). */
  trigger?: number;
  /** Drawdown threshold to recover normal spending (default: -0.05). */
  recover?: number;
  /** Spending cut fraction when triggered (default: 0.10 for 10% cut). */
  cut?: number;
  /** Asset class to monitor (default: 'equities'). */
  assetClass?: string;
  /** Optional state key if multiple independent guardrails are used. */
  key?: string;
}

export interface LifeEventConfig {
  id?: string;
  atAge?: number | ((params: Readonly<ParamValues>) => number);
  atYear?: number | ((params: Readonly<ParamValues>) => number);
  when?: (sim: FireSim, params: Readonly<ParamValues>) => boolean;
  milestone?: string;
  color?: string;
  log?: string | ((sim: FireSim, params: Readonly<ParamValues>) => string);
  run?: (sim: FireSim, actions: FireActions, params: Readonly<ParamValues>) => void;
}

export interface LifeStageConfig {
  id: string;
  fromAge?: number | ((params: Readonly<ParamValues>) => number);
  toAge?: number | ((params: Readonly<ParamValues>) => number);
  fromYear?: number | ((params: Readonly<ParamValues>) => number);
  toYear?: number | ((params: Readonly<ParamValues>) => number);
  when?: (sim: FireSim, params: Readonly<ParamValues>) => boolean;
  phase?: string;
  milestone?: string;
  color?: string;
  expenses?: Record<string, number> | ((params: Readonly<ParamValues>, sim: FireSim) => Record<string, number>);
  removeExpenses?: string[];
  incomes?: Record<string, number> | ((params: Readonly<ParamValues>, sim: FireSim) => Record<string, number>);
  removeIncomes?: string[];
}

export interface SetIncomeOptions {
  taxable?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
  active?: boolean;
}

export interface SetExpenseOptions {
  discretionary?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
}

export interface MarkMilestoneOptions {
  phase?: string;
  color?: string;
}

export interface LogOptions {
  level?: 'info' | 'warn';
  onlyOnRun?: number;
}

/** Read-only API passed to lifecycle hooks. All methods read from a cloned step snapshot. */
export interface FireSim {
  readonly year: number;
  readonly month: number;
  readonly age: number;
  readonly stepIndex: number;
  /** Read-only typed map of all current parameter values (no Number() casting needed). */
  readonly params: Readonly<ParamValues>;

  /** Current UI control value, or the definition's default when unset. */
  param(id: string): ParamValue;
  /** Read-only copy of all current parameter values keyed by id. */
  allParams(): ParamValues;

  runMeta(): RunMeta;
  phase(): string;
  inflationFactor(): number;
  fxRate(fromCurrency: string, toCurrency: string): number;

  balance(accountName: string): number;
  allBalances(): Record<string, number>;
  accountMeta(accountName: string): AccountMeta;
  assetValue(assetId: string): number;
  assetMeta(assetId: string): AssetMeta;
  debtBalance(debtId: string): number;
  totalDebt(): number;
  liquidNetWorth(): number;
  /** Liquid net worth minus all debt (short-term + long-term). */
  netLiquidWorth(): number;
  netWorth(): number;
  /** Formats a monetary value in the reporting or specified currency for clean logs. */
  fmt(amount: number, currency?: string): string;

  income(sourceId?: string): number;
  expense(bucketId?: string): number;
  annualSurplusOrDeficit(): number;
  effectiveTaxRate(grossAmount?: number): number;
  safeWithdrawalAmount(swr?: number): number;

  fireNumber(annualExpenses: number, swr?: number): number;
  coastFireNumber(annualExpenses: number, yearsToRetire: number, realReturn?: number, swr?: number): number;
  baristaFireGap(annualExpenses: number, partTimeIncome: number, swr?: number): number;
  fireProgress(mode: FireMode, annualExpenses: number, options?: FireProgressOptions): number;
  yearsUntil(targetBalance: number, realReturn?: number, annualContribution?: number): number;
  /** Bridge-adjusted FIRE number: steady-state FIRE target + PV of temporary higher-spend years. */
  bridgeFireNumber(
    longTermSpend: number,
    swr: number,
    futureSpends: number[],
    discountRate?: number,
  ): number;
  /** Zero-math bridge-adjusted FIRE target computed automatically from config.stages. */
  stageFireTarget(options?: { taxMargin?: number; discountRate?: number; swr?: number }): number;
  marketReturn(assetClass?: string): number;
  drawdown(assetClass?: string): number;
  rollingReturn(years: number, assetClass?: string): number;
  /** Stateful per-run drawdown guardrail multiplier (e.g. returns 0.9 during >15% drops). */
  guardrailMultiplier(options?: GuardrailOptions): number;
  hasReachedMilestone(label: string): boolean;
}

/** Mutating API passed to lifecycle hooks. */
export interface FireActions {
  contribute(account: string, amount: number, options?: ContributeOptions): void;
  withdraw(account: string, amount: number, options?: WithdrawOptions): number;
  withdrawOrdered(
    accountOrder: string[],
    amount: number,
    options?: WithdrawOrderedOptions,
  ): WithdrawOrderedResult;
  transfer(
    fromAccount: string,
    toAccount: string,
    amount: number,
    options?: TransferOptions,
  ): void;
  rebalance(targetWeights: AllocationWeights): void;

  addAsset(
    assetId: string,
    value: number,
    annualAppreciation: number,
    options?: AddAssetOptions,
  ): void;
  updateAssetValue(assetId: string, newValue: number): void;
  sellAsset(assetId: string, feePct?: number, options?: SellAssetOptions): SellAssetResult;

  addDebt(
    debtId: string,
    principal: number,
    annualRate: number,
    remainingYears: number,
    options?: AddDebtOptions,
  ): void;
  payDebt(
    debtId: string,
    amount: number,
    fromAccount?: string,
    options?: PayDebtOptions,
  ): PayDebtResult;
  refinanceDebt(debtId: string, newAnnualRate: number, newRemainingYears: number): void;
  forgiveDebt(debtId: string, amount: number): void;

  setIncome(sourceId: string, amount: number, options?: SetIncomeOptions): void;
  /** Sets an income stream by interpolating across year/age keyframes. */
  setIncomeSchedule(
    sourceId: string,
    keyframes: IncomeKeyframe[],
    options?: SetIncomeOptions,
  ): void;
  removeIncome(sourceId: string): void;
  setExpenseBucket(bucketId: string, amount: number, options?: SetExpenseOptions): void;
  removeExpenseBucket(bucketId: string): void;
  adjustAnnualExpense(delta: number, bucketId?: string): void;

  setPhase(phaseName: string): void;
  setTaxRate(rate: number): void;
  setTaxBrackets(bracketsArray: TaxBracket[]): void;
  /** Scales the active tax brackets by filer count (e.g. 2 for dual-filer). */
  setTaxFilers(count: number): void;
  setFxRate(fromCurrency: string, toCurrency: string, newRate: number): void;
  setAllocation(weights: AllocationWeights): void;

  /** Executes `fn` at most once per simulation run when `condition` is truthy. */
  once(key: string, conditionOrFn: boolean | (() => void), fn?: () => void): boolean;
  /** Sweeps surplus above `buffer` from `fromAccount` into target accounts in order. */
  sweepSurplus(fromAccount: string, buffer: number, targets: SweepTarget[]): SweepSurplusResult;
  /** One-call retirement transition: removes active incomes, sets phase, allocation & milestone. */
  retire(options?: RetireOptions): void;

  markMilestone(label: string, options?: MarkMilestoneOptions): void;
  log(message: string, options?: LogOptions): void;
}

export type FireHook = (sim: FireSim, actions: FireActions, params: Readonly<ParamValues>) => void;

export interface FireScript {
  config: FireConfig;
  onInit?: FireHook;
  onYearStart?: FireHook;
  onMonthStart?: FireHook;
  onYearEnd?: FireHook;
  onMonthEnd?: FireHook;
}

export interface TimelineEvent {
  type: 'log' | 'phase';
  level: 'info' | 'warn';
  message: string;
  stepIndex: number;
  year: number;
  age: number;
  phase: string;
}

export interface Milestone {
  label: string;
  stepIndex: number;
  year: number;
  age: number;
  phase: string;
  color?: string;
}

export interface SimStep {
  year: number;
  month: number;
  age: number;
  phase: string;
  balances: Record<string, number>;
  assets: Record<string, number>;
  debts: Record<string, number>;
  liquidNetWorth: number;
  totalAssets: number;
  totalDebt: number;
  totalNetWorth: number;
  incomeBySource: Record<string, number>;
  activeIncome: number;
  passiveIncome: number;
  expensesByBucket: Record<string, number>;
  taxesPaid: number;
  debtPayments: number;
  portfolioWithdrawals: number;
  marketReturn: Record<string, number>;
  drawdown: Record<string, number>;
  fxRates: Record<string, number>;
  events: TimelineEvent[];
  milestones: Milestone[];
  /** Cumulative inflation multiplier at the end of this step (1.0 at start). */
  inflationFactor?: number;
}

export interface FireAges {
  lean: number | null;
  full: number | null;
  fat: number | null;
  coast: number | null;
  barista: number | null;
  flamingo: number | null;
}

export interface SimulationSummary {
  fireAges: FireAges;
  peakLiquidNetWorth: number;
  peakLiquidAge: number | null;
  lowestLiquidNetWorth: number;
  lowestLiquidAge: number | null;
  debtFreeAge: number | null;
  endingLiquidNetWorth: number;
  endingNetWorth: number;
  endingTotalDebt: number;
  successRate: number;
  successfulRuns: number;
  totalRuns: number;
}

export interface MonteCarloBandPoint {
  year: number;
  age: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

export type RepresentativePathKey = 'deterministic' | 'p50' | 'p10' | 'p90' | 'run0';

export interface RepresentativePath {
  key: RepresentativePathKey;
  label: string;
  runIndex: number | null;
  steps: SimStep[];
  summary: SimulationSummary;
}
export interface MonteCarloSummary {
  runs: number;
  seed: number;
  bands: MonteCarloBandPoint[];
  successRate: number;
  endingNetWorthP10: number;
  endingNetWorthP50: number;
  endingNetWorthP90: number;
  /** Representative full-step trajectories (deterministic, median P50, P10, P90, run0). */
  representativePaths?: Partial<Record<RepresentativePathKey, RepresentativePath>>;
}

export interface AccountSummaryMeta {
  taxTreatment: TaxTreatment;
  cashEquivalent: boolean;
  accessibleAge: number;
}
export interface SimulationResult {
  steps: SimStep[];
  summary: SimulationSummary;
  monteCarlo?: MonteCarloSummary;
  /** Normalized control definitions from config.params. */
  paramDefinitions: ParamDefinition[];
  /** Effective parameter values used for every run (defaults merged with overrides). */
  paramValues: ParamValues;
  /** Reporting currency used by all real monetary values. */
  currency: string;
  /** Account metadata for tax-bucket and composition charts. */
  accountMeta?: Record<string, AccountSummaryMeta>;
}
export interface SensitivityPoint {
  paramId: string;
  label: string;
  group?: string;
  type: ParamType;
  baseValue: ParamValue;
  lowValue: ParamValue;
  highValue: ParamValue;
  lowLabel: string;
  highLabel: string;
  lowFireAge: number | null;
  baseFireAge: number | null;
  highFireAge: number | null;
  lowEndingNetWorth: number;
  baseEndingNetWorth: number;
  highEndingNetWorth: number;
  fireAgeSpread: number;
  endingNetWorthSpread: number;
}

export interface SensitivityResult {
  baseFireAge: number | null;
  baseEndingNetWorth: number;
  currency: string;
  points: SensitivityPoint[];
  elapsedMs: number;
}

export interface SimulationRunOptions {
  runs: number;
  seed?: number;
  params?: ParamValues;
}

export interface ScriptErrorInfo {
  name: string;
  message: string;
  line?: number;
  column?: number;
  hook?: string;
  stepIndex?: number;
  stack?: string;
}

export type WorkerRunRequest =
  | {
      type: 'run';
      requestId: number;
      code: string;
      runs: number;
      seed?: number;
      params?: ParamValues;
    }
  | {
      type: 'sensitivity';
      requestId: number;
      code: string;
      seed?: number;
      params?: ParamValues;
    };

export type WorkerRunResponse =
  | { type: 'result'; requestId: number; result: SimulationResult; elapsedMs: number }
  | { type: 'sensitivityResult'; requestId: number; sensitivity: SensitivityResult }
  | { type: 'error'; requestId: number; error: ScriptErrorInfo };
