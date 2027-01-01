/**
 * Fuego scenario scripting API.
 *
 * Type your config object with JSDoc: put @type {FireConfig} in a block
 * comment directly above "const config = { ... };".
 *
 * Put @param {FireSim} sim and @param {FireActions} actions in a JSDoc block
 * directly above each hook function, for example above:
 *   function onYearStart(sim, actions) { ... }
 *
 * The JavaScript language service then types sim and actions inside the hook,
 * giving sim.* and actions.* autocomplete, JSDoc hover docs, parameter hints,
 * and type checking. The same applies to arrow-function hooks. Presets and
 * snippets already include these annotations.
 *
 * All money values are REAL (today's) reporting-currency dollars unless a
 * method documents a nominal option or a debt is configured with nominal: true.
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

type TimeStep = "year" | "month";
type TaxTreatment = "taxable" | "tax_free" | "tax_deferred";
type PaymentType = "amortizing" | "interest_only" | "deferred_zero_interest";
type FireMode = "lean" | "full" | "fat" | "coast" | "barista" | "flamingo";
type ParamValue = boolean | number | string;
type ParamValues = Record<string, ParamValue>;
type ParamType = "toggle" | "number" | "slider" | "currency" | "percent" | "select" | "text";
type AllocationWeights = Record<string, number>;

interface ParamOption {
  /** Text shown in the dropdown. */
  label: string;
  /** Typed value passed to sim.param(id). */
  value: ParamValue;
}

/**
 * A script-defined control rendered in the Controls panel.
 * Change a control to persist its value per script and auto-run the scenario.
 *
 * Types:
 * - "toggle":   boolean switch. default is boolean.
 * - "number":   numeric input; optional min, max, step, unit. default is number.
 * - "slider":   range input plus numeric readout; min (default 0), max (default 100), step.
 * - "currency": formatted money input with a currency label; value is a number in `currency`.
 * - "percent":  UI shows 4.0%, script receives 0.04. min/max/step/default are FRACTIONS.
 * - "select":   dropdown; options are { label, value } pairs. default must match one option value.
 * - "text":     short string input.
 */
interface ParamDefinition {
  /** Unique parameter id read with sim.param(id). */
  id: string;
  type: ParamType;
  /** Control label shown in the UI. */
  label: string;
  /** Default value when the user has not changed the control. */
  default: ParamValue;
  /** Optional helper text shown below the control. */
  description?: string;
  /** Accordion section name; controls with the same group are shown together. */
  group?: string;
  /** Minimum value for number, slider, currency, or percent (fractions for percent). */
  min?: number;
  /** Maximum value for number, slider, currency, or percent (fractions for percent). */
  max?: number;
  /** Step size for number, slider, currency, or percent (fractions for percent). */
  step?: number;
  /** Optional suffix shown beside number/slider readouts, for example "yrs". */
  unit?: string;
  /** Three-letter currency code for currency controls. Defaults to the reporting currency. */
  currency?: string;
  /** Required for select controls; non-empty list of options. */
  options?: ParamOption[];
  /**
   * Show this control only when every entry equals the current parameter value
   * (strict equality). Example: { buyMexico: true }.
   */
  showIf?: Record<string, ParamValue>;
}

interface MarketAssumption {
  /** Expected annual REAL arithmetic return, for example 0.07. */
  expectedReturn: number;
  /** Annualized standard deviation of real returns, for example 0.16. */
  volatility: number;
}

interface MarketConfig {
  equities?: MarketAssumption;
  bonds?: MarketAssumption;
  cash?: MarketAssumption;
  /** Additional custom asset classes may be defined and referenced in allocation weights. */
  [assetClass: string]: MarketAssumption | undefined;
}

interface TaxBracket {
  /** Upper bound of real annual income in this bracket. The last bracket is unlimited. */
  upTo?: number | null;
  /** Marginal rate from 0 to 1. */
  rate: number;
}

type TaxPreset = "CA" | "US";

interface TaxConfig {
  /** Flat rate from 0 to 1; takes precedence over brackets when present. Default: 0.2. */
  flatRate?: number;
  /** Progressive brackets in real reporting-currency annual income. */
  brackets?: TaxBracket[];
  /** Built-in progressive bracket preset ("CA" | "US"). */
  preset?: TaxPreset;
  /** Number of tax filers (scales bracket thresholds, e.g. 2 for dual-filer). */
  filers?: number;
}

interface FireExpenseTargets {
  /** Annual real expenses for Lean FIRE. Defaults to 70% of standard. */
  lean?: number;
  /** Annual real expenses for Full FIRE. Defaults to the initial expense bucket total. */
  standard?: number;
  /** Annual real expenses for Fat FIRE. Defaults to 150% of standard. */
  fat?: number;
}

interface AccountConfig {
  id: string;
  /** Initial balance in account currency, real (today's) terms. Converted at initial fx. */
  balance: number;
  /** Tax treatment on withdrawal. Default: "taxable". */
  taxTreatment?: TaxTreatment;
  /** Earliest age for withdrawals when enforceAccessibleAge is true. Default: 0. */
  accessibleAge?: number;
  /** Account currency. Defaults to config.currency. */
  currency?: string;
  /** Optional account-level allocation override. Defaults to config.allocation. */
  allocation?: AllocationWeights;
  /** Cash-equivalent accounts earn the cash asset class and ignore setAllocation. */
  cashEquivalent?: boolean;
}

interface AssetConfig {
  id: string;
  /** Value in the asset currency, real terms. */
  value: number;
  /** Annual REAL appreciation rate. Default: 0. */
  appreciation?: number;
  /** Liquid assets count toward liquidNetWorth(). Default: false (illiquid). */
  liquid?: boolean;
  /** Asset currency. Defaults to config.currency. */
  currency?: string;
  /** Cost basis in the asset currency, real terms. Default: value. */
  costBasis?: number;
}

interface DebtConfig {
  id: string;
  /** Principal in the debt currency. */
  principal: number;
  /** Annual rate. NOMINAL when nominal is true; otherwise REAL. Use 0 for deferred_zero_interest. */
  annualRate: number;
  /** Remaining term in years; the final period pays any remaining balance as a balloon. */
  remainingYears: number;
  currency?: string;
  /** Default: "amortizing". */
  paymentType?: PaymentType;
  /** Optional minimum/extra payment per period in debt currency and the same real/nominal basis. */
  minimumPayment?: number;
  /** Optional annual payment paid automatically from cashAccount once startYear/startAge is reached. */
  annualPayment?: number;
  /** Optional calendar year to begin annualPayment. */
  startYear?: number;
  /** Optional age to begin annualPayment. */
  startAge?: number;
  /** When true, rate and scheduled payments are fixed nominal cash flows (for example a mortgage). */
  nominal?: boolean;
  /** Short-term debts are subtracted from liquidNetWorth(). Default: false. */
  shortTerm?: boolean;
}

interface IncomeConfig {
  id: string;
  /** Annual amount in source currency, real when inflationIndexed is true. Optional when schedule is provided. */
  amount?: number;
  /** Withhold income tax using config.tax. Default: true. */
  taxable?: boolean;
  currency?: string;
  /** When false, the nominal amount stays fixed and its real value decays with inflation. Default: true. */
  inflationIndexed?: boolean;
  /** Active income (salary) vs passive/rental income. Default: true. */
  active?: boolean;
  /** Optional inclusive start age. */
  fromAge?: number;
  /** Optional exclusive end age. */
  toAge?: number;
  /** Optional inclusive start year. */
  fromYear?: number;
  /** Optional inclusive end year. */
  toYear?: number;
  /** Optional real annual growth rate after start. */
  growth?: number;
  /** Optional interpolated keyframe schedule (replaces manual setIncomeSchedule calls). */
  schedule?: IncomeKeyframe[];
}

interface ExpenseConfig {
  id: string;
  /** Annual amount in bucket currency, real when inflationIndexed is true. Prorated for monthly steps. */
  amount: number;
  /** Flag for discretionary spending (metadata for scripts). Default: false. */
  discretionary?: boolean;
  currency?: string;
  /** When false, the nominal amount stays fixed and its real value decays with inflation. Default: true. */
  inflationIndexed?: boolean;
}

/** Scenario configuration. Must be defined as a top-level const config object. */
interface FireConfig {
  /** Starting age in years. */
  startAge: number;
  /** Ending age (exclusive), greater than startAge. */
  endAge: number;
  /** First calendar year. Default: 2026. */
  startYear?: number;
  /** Step granularity. Default: "year". */
  stepSize?: TimeStep;
  /** Reporting currency code. Default: "CAD". */
  currency?: string;
  /** Annual inflation rate. Default: 0.025. */
  inflationRate?: number;
  /** Safe withdrawal rate. Default: 0.04. */
  swr?: number;
  /** Retirement age used by fireProgress defaults. Default: 65. */
  retirementAge?: number;
  /** Default part-time income for barista/flamingo fireProgress. Default: 30% of annual expenses. */
  baristaIncome?: number;
  /** Annual real expenses used by fireProgress("lean" | "full" | "fat"). */
  fireExpenses?: FireExpenseTargets;
  /** Initial phase string. Default: "accumulating". */
  initialPhase?: string;
  /** Target allocation for invested accounts. Default: { equities: 0.8, bonds: 0.2 }. */
  allocation?: AllocationWeights;
  /** Expected real returns and volatility per asset class. */
  market?: MarketConfig;
  /** Flat rate or progressive brackets. Default: { flatRate: 0.2 }. */
  tax?: TaxConfig;
  /** Rates as units of each currency per 1 unit of reporting currency. Example: { CAD: 1, USD: 0.74, MXN: 13.5 }. */
  fx?: Record<string, number>;
  /** Liquid accounts. At least one is required. */
  accounts: AccountConfig[];
  /** Illiquid or liquid assets (real estate, vehicles, private equity). */
  assets?: AssetConfig[];
  /** Amortizing, interest-only, or deferred zero-interest liabilities. */
  debts?: DebtConfig[];
  /** Active and passive income streams. */
  incomes?: IncomeConfig[];
  /** Annual spending buckets. */
  expenseBuckets?: ExpenseConfig[];
  /** Account order used when automatic cash-flow settlement needs to pull from the portfolio. */
  withdrawalOrder?: string[];
  /** Settlement account for income and expenses. Defaults to "cash" when present, else the first cash equivalent/account. */
  cashAccount?: string;
  /** Base Monte Carlo seed. Default: 42. */
  seed?: number;
  /** Interactive UI controls. Read values with sim.param(id) or sim.params.<id>. */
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

interface AutoFireConfig {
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

interface PayDebtOptions {
  /** When true, amount is nominal and is converted to real by inflationFactor(). */
  nominal?: boolean;
}

interface SweepTargetConfig {
  account: string;
  /** Maximum annual real contribution in this step. */
  maxAnnual?: number;
  /** Optional carryforward key; unused annual room rolls forward to future years. */
  carryforwardKey?: string;
  currency?: string;
}

type SweepTarget = string | SweepTargetConfig;

interface SweepSurplusResult {
  swept: number;
  remaining: number;
  byAccount: Record<string, number>;
}

interface RetireOptions {
  allocation?: AllocationWeights;
  phase?: string;
  milestone?: string;
  color?: string;
  log?: boolean;
  keepActiveIncomes?: boolean;
}

interface IncomeKeyframe {
  year?: number;
  age?: number;
  amount: number;
  /** Real annual growth rate applied after this keyframe until the next keyframe. */
  growthAfter?: number;
  /** When true, linearly interpolates to the next keyframe instead of stepping. */
  ramp?: boolean;
}

interface GuardrailOptions {
  /** Drawdown threshold to trigger spending cut (default: -0.15). */
  trigger?: number;
  /** Drawdown threshold to recover normal spending (default: -0.05). */
  recover?: number;
  /** Spending cut fraction when triggered (default: 0.10). */
  cut?: number;
  /** Asset class to monitor (default: "equities"). */
  assetClass?: string;
  /** Optional state key when using multiple guardrails. */
  key?: string;
}

interface LifeEventConfig {
  id?: string;
  atAge?: number | ((params: Readonly<ParamValues>) => number);
  atYear?: number | ((params: Readonly<ParamValues>) => number);
  when?: (sim: FireSim, params: Readonly<ParamValues>) => boolean;
  milestone?: string;
  color?: string;
  log?: string | ((sim: FireSim, params: Readonly<ParamValues>) => string);
  run?: (sim: FireSim, actions: FireActions, params: Readonly<ParamValues>) => void;
}

interface LifeStageConfig {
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

// ---------------------------------------------------------------------------
// Read-only sim API (snapshot at hook entry)
// ---------------------------------------------------------------------------

interface RunMeta {
  runIndex: number;
  totalRuns: number;
  seed: number;
  isMonteCarlo: boolean;
}

interface AccountMeta {
  taxTreatment: TaxTreatment;
  accessibleAge: number;
  currency: string;
}

interface AssetMeta {
  liquid: boolean;
  currency: string;
  appreciation: number;
  costBasis: number;
}

interface FireProgressOptions {
  /** Defaults to config.swr. */
  swr?: number;
  /** Overrides lean target expenses (otherwise config.fireExpenses.lean or 70% of annualExpenses). */
  leanExpenses?: number;
  /** Overrides fat target expenses (otherwise config.fireExpenses.fat or 150% of annualExpenses). */
  fatExpenses?: number;
  /** Years until retirement for coast/flamingo. Defaults to max(0, retirementAge - sim.age). */
  yearsToRetire?: number;
  /** Defaults to config.retirementAge. */
  retirementAge?: number;
  /** Annual real return used to discount coast/flamingo targets. Defaults to expected return of config.allocation. */
  realReturn?: number;
  /** Part-time income for barista/flamingo. Defaults to config.baristaIncome or 30% of annualExpenses. */
  partTimeIncome?: number;
}

/**
 * Read-only simulation view. Every hook receives a frozen snapshot cloned at
 * hook entry: query methods cannot mutate engine state, and changes made by
 * actions become visible to sim in later hooks.
 */
interface FireSim {
  /** Current calendar year. */
  readonly year: number;
  /** Current month (1-12 for monthly steps; 1 for annual steps). */
  readonly month: number;
  /** Current age; fractional for monthly steps. */
  readonly age: number;
  /** Zero-based step index. */
  readonly stepIndex: number;
  /** Read-only typed map of all current parameter values (no Number() casting needed). */
  readonly params: Readonly<ParamValues>;
  /**
   * Current value of a UI parameter from config.params, or its default when
   * unset. Throws for an id not declared in config.params.
   */
  param(id: string): ParamValue;
  /** Read-only frozen map of every declared parameter id to its current value. */
  allParams(): ParamValues;

  /** Run identity for this execution. Use onlyOnRun in actions.log to target the primary run. */
  runMeta(): RunMeta;
  /** Current phase string (for example "accumulating", "coast", "barista", "retired", or custom). */
  phase(): string;
  /** Cumulative inflation multiplier since the first year: (1 + inflationRate) ^ yearsElapsed. */
  inflationFactor(): number;
  /** Exchange rate: units of toCurrency per 1 unit of fromCurrency, for example fxRate("CAD", "MXN"). */
  fxRate(fromCurrency: string, toCurrency: string): number;

  /** Real reporting-currency balance of a liquid account. */
  balance(accountName: string): number;
  /** Cloned map of all liquid account balances. */
  allBalances(): Record<string, number>;
  /** Tax treatment, accessible age, and currency metadata for an account. */
  accountMeta(accountName: string): AccountMeta;
  /** Real reporting-currency value of an asset (converted at the current fx rate). */
  assetValue(assetId: string): number;
  /** Asset metadata; costBasis and appreciation are in the asset's currency. */
  assetMeta(assetId: string): AssetMeta;
  /** Real reporting-currency balance of a debt (nominal debts are deflated by inflationFactor). */
  debtBalance(debtId: string): number;
  /** Sum of all debt balances in real reporting currency. */
  totalDebt(): number;
  /** Liquid accounts + liquid assets - shortTerm-flagged debts. Illiquid assets are excluded. */
  liquidNetWorth(): number;
  /** Liquid net worth minus all debt (short-term + long-term). */
  netLiquidWorth(): number;
  /** Liquid accounts + all assets (liquid and illiquid) - total debt. */
  netWorth(): number;
  /** Formats a monetary value in the reporting or specified currency for clean logs. */
  fmt(amount: number, currency?: string): string;
  /**
   * Current-step income for one source, or the total across all sources.
   * Amounts are real reporting currency and prorated for monthly steps.
   */
  income(sourceId?: string): number;
  /** Current-step expense need for one bucket, or the total. Prorated for monthly steps. */
  expense(bucketId?: string): number;
  /** Annualized (total income - total expenses) for the current step, before contributions/withdrawals. */
  annualSurplusOrDeficit(): number;
  /**
   * Estimated tax rate given the configured flat override or progressive
   * brackets. With no argument, uses current annualized taxable income.
   * Taxable-account and TFSA withdrawals are not taxed here; see withdrawOrdered.
   */
  effectiveTaxRate(grossAmount?: number): number;
  /** liquidNetWorth() * swr (defaults to config.swr). */
  safeWithdrawalAmount(swr?: number): number;

  /** FIRE number = annualExpenses / swr. */
  fireNumber(annualExpenses: number, swr?: number): number;
  /** Present value needed today to coast to the FIRE number: fireNumber / (1 + realReturn) ^ yearsToRetire. */
  coastFireNumber(annualExpenses: number, yearsToRetire: number, realReturn?: number, swr?: number): number;
  /** Portfolio needed when part-time income covers part of spending: max(0, annualExpenses - partTimeIncome) / swr. */
  baristaFireGap(annualExpenses: number, partTimeIncome: number, swr?: number): number;
  /**
   * Progress ratio liquidNetWorth / target, from 0 to 1.0+.
   * - "lean":        target = (options.leanExpenses ?? config.fireExpenses.lean ?? 0.7 * annualExpenses) / swr
   * - "full":        target = annualExpenses / swr
   * - "fat":         target = (options.fatExpenses ?? config.fireExpenses.fat ?? 1.5 * annualExpenses) / swr
   * - "coast":       target = coastFireNumber(annualExpenses, yearsToRetire, realReturn, swr)
   * - "barista":     target = baristaFireGap(annualExpenses, partTimeIncome, swr)
   * - "flamingo":    target = coastFireNumber(max(0, annualExpenses - partTimeIncome), yearsToRetire, realReturn, swr)
   */
  fireProgress(mode: FireMode, annualExpenses: number, options?: FireProgressOptions): number;
  /** Years for liquidNetWorth to reach targetBalance at realReturn plus an end-of-year annualContribution. */
  yearsUntil(targetBalance: number, realReturn?: number, annualContribution?: number): number;
  /** Bridge-adjusted FIRE number: steady-state FIRE target + PV of temporary higher-spend years. */
  bridgeFireNumber(longTermSpend: number, swr: number, futureSpends: number[], discountRate?: number): number;
  /** Zero-math bridge-adjusted FIRE target computed automatically from config.stages. */
  stageFireTarget(options?: { taxMargin?: number; discountRate?: number; swr?: number }): number;
  marketReturn(assetClass?: string): number;
  /** Latest peak-to-trough drop for an asset class, from 0 to -1 (for example -0.22). */
  drawdown(assetClass?: string): number;
  /** Annualized return over the trailing N years of realised market history. */
  rollingReturn(years: number, assetClass?: string): number;
  /** Stateful per-run drawdown guardrail multiplier (e.g. returns 0.9 during >15% drops). */
  guardrailMultiplier(options?: GuardrailOptions): number;
  /** True once actions.markMilestone(label) has been called. */
  hasReachedMilestone(label: string): boolean;
}

// ---------------------------------------------------------------------------
// Mutating actions API
// ---------------------------------------------------------------------------

interface ContributeOptions {
  /** When true, amount is nominal and is deflated by inflationFactor. Default: false. */
  nominal?: boolean;
  /** Currency of amount. Default: reporting currency. */
  currency?: string;
}

interface WithdrawOptions {
  /** When true, amount is nominal and is deflated by inflationFactor. Default: false. */
  nominal?: boolean;
  /** Block withdrawals before accountMeta(account).accessibleAge. Default: true. */
  enforceAccessibleAge?: boolean;
}

interface WithdrawOrderedOptions {
  /** Uniform withholding rate for taxable and tax-deferred accounts; tax_free accounts stay tax-free. */
  grossUpTaxRate?: number;
  /** Skip inaccessible accounts. Default: true. */
  enforceAccessibleAge?: boolean;
}

interface WithdrawOrderedAccountResult {
  /** Gross amount removed from the account (net + tax). */
  gross: number;
  /** Tax withheld from this account. */
  tax: number;
  /** Net amount credited to settlement cash. */
  net: number;
}

interface WithdrawOrderedResult {
  /** Gross amount removed from accounts, including withheld tax. */
  withdrawn: number;
  /** Net spending need that could not be funded. */
  remaining: number;
  /** Total tax withheld across accounts. */
  taxPaid: number;
  /** Per-account breakdown keyed by account id. */
  byAccount: Record<string, WithdrawOrderedAccountResult>;
}

interface TransferOptions {
  /** Percentage fee retained when from/to account currencies differ. Default: 0. */
  fxSpreadPct?: number;
}

interface AddAssetOptions {
  liquid?: boolean;
  currency?: string;
  costBasis?: number;
}

interface SellAssetOptions {
  /** Tax rate applied to the gain above cost basis. Default: 0. */
  capitalGainsTaxRate?: number;
  /** Account receiving net proceeds. Default: "taxable". */
  depositTo?: string;
}

interface SellAssetResult {
  grossProceeds: number;
  fees: number;
  taxPaid: number;
  netProceeds: number;
}

interface AddDebtOptions {
  currency?: string;
  paymentType?: PaymentType;
  minimumPayment?: number;
  nominal?: boolean;
  shortTerm?: boolean;
}

interface PayDebtResult {
  principalPaid: number;
  interestPaid: number;
  remainingBalance: number;
}

interface SetIncomeOptions {
  taxable?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
  active?: boolean;
}

interface SetExpenseOptions {
  discretionary?: boolean;
  currency?: string;
  inflationIndexed?: boolean;
}

interface MarkMilestoneOptions {
  phase?: string;
  color?: string;
}

interface LogOptions {
  level?: "info" | "warn";
  /** Only log when running this run index; use 0 for the primary/displayed run. */
  onlyOnRun?: number;
}

/**
 * Mutating API. Actions take effect immediately in the engine and are visible
 * to sim snapshots created for later hooks (and to subsequent steps).
 */
interface FireActions {
  /** Add external money to an account. Does NOT deduct settlement cash; use transfer to invest cash. */
  contribute(account: string, amount: number, options?: ContributeOptions): void;
  /**
   * Withdraw from an account. Unless the account is the settlement account, the
   * withdrawn amount is credited to settlement cash and counted in
   * portfolioWithdrawals. Withdrawing from the settlement account removes cash
   * from liquid assets. Returns the unfulfilled remainder.
   */
  withdraw(account: string, amount: number, options?: WithdrawOptions): number;
  /**
   * Withdraw a net spending need sequentially across accountOrder, grossing up
   * for withholding. taxable and tax_free accounts use a 0% rate unless
   * grossUpTaxRate is provided; tax_deferred uses grossUpTaxRate or progressive
   * effective tax. Net proceeds are credited to settlement cash. Inaccessible
   * accounts are skipped when enforceAccessibleAge is true. Settlement cash, if
   * listed, is used directly without tax.
   */
  withdrawOrdered(accountOrder: string[], amount: number, options?: WithdrawOrderedOptions): WithdrawOrderedResult;
  /** Move up to amount between accounts. A spread fee applies when currencies differ. */
  transfer(fromAccount: string, toAccount: string, amount: number, options?: TransferOptions): void;
  /** Set target weights for invested accounts (same effect as setAllocation plus a log event). */
  rebalance(targetWeights: AllocationWeights): void;

  /** Add an asset. value, costBasis, and later updates are in the asset's currency, real terms. */
  addAsset(assetId: string, value: number, annualAppreciation: number, options?: AddAssetOptions): void;
  /** Replace an asset's value in its own currency (real terms). */
  updateAssetValue(assetId: string, newValue: number): void;
  /** Sell an entire asset, deduct fees and optional capital-gains tax, and deposit net proceeds. */
  sellAsset(assetId: string, feePct?: number, options?: SellAssetOptions): SellAssetResult;

  /**
   * Add a debt. annualRate is nominal when options.nominal is true, otherwise
   * real. Scheduled payments are made automatically each step; the final term
   * period pays any remaining balance. minimumPayment is in debt currency and
   * the same basis; for amortizing debts it acts as a higher payment.
   */
  addDebt(debtId: string, principal: number, annualRate: number, remainingYears: number, options?: AddDebtOptions): void;
  /** Make an extra principal payment from fromAccount; pass { nominal: true } for nominal payments. */
  payDebt(debtId: string, amount: number, fromAccount?: string, options?: PayDebtOptions): PayDebtResult;
  /** Change the rate and remaining term, then recompute the amortizing payment from the current balance. */
  refinanceDebt(debtId: string, newAnnualRate: number, newRemainingYears: number): void;
  /** Forgive debt principal (real reporting amount) without a cash payment. */
  forgiveDebt(debtId: string, amount: number): void;

  /** Upsert an annual income stream in the given currency. Amounts are real when inflationIndexed is true. */
  setIncome(sourceId: string, amount: number, options?: SetIncomeOptions): void;
  /** Set an income stream by interpolating across year/age keyframes. */
  setIncomeSchedule(sourceId: string, keyframes: IncomeKeyframe[], options?: SetIncomeOptions): void;
  removeIncome(sourceId: string): void;
  /** Upsert an annual expense bucket. Amounts are real when inflationIndexed is true. */
  setExpenseBucket(bucketId: string, amount: number, options?: SetExpenseOptions): void;
  removeExpenseBucket(bucketId: string): void;
  /** Add delta (real reporting currency, annual) to a bucket; creates "general" when missing and clamps at zero. */
  adjustAnnualExpense(delta: number, bucketId?: string): void;

  /**
   * Change the phase. Calling in a start hook changes the current step's phase;
   * calling in an end hook changes the next step's phase. Records a phase event.
   */
  setPhase(phaseName: string): void;
  /** Replace the tax config with a flat rate (0 to 1). */
  setTaxRate(rate: number): void;
  /** Replace the tax config with progressive brackets; the final bracket is unlimited. */
  setTaxBrackets(bracketsArray: TaxBracket[]): void;
  /** Scale the active progressive tax brackets by filer count (e.g. 2 for dual-filer). */
  setTaxFilers(count: number): void;
  /** Set units of toCurrency per 1 unit of fromCurrency, allowing scripted FX shocks. */
  setFxRate(fromCurrency: string, toCurrency: string, newRate: number): void;
  /** Set target allocation on all non-cash-equivalent accounts and for fireProgress defaults. */
  setAllocation(weights: AllocationWeights): void;

  /** Execute fn at most once per simulation run when condition is truthy. */
  once(key: string, conditionOrFn: boolean | (() => void), fn?: () => void): boolean;
  /** Sweep surplus above buffer from fromAccount into target accounts in order. */
  sweepSurplus(fromAccount: string, buffer: number, targets: SweepTarget[]): SweepSurplusResult;
  /** One-call retirement transition: removes active incomes, sets phase, allocation & milestone. */
  retire(options?: RetireOptions): void;
  /** Pin a milestone marker; the same label is only recorded once. */
  markMilestone(label: string, options?: MarkMilestoneOptions): void;
  /** Append a timeline event. Use level "warn" for guardrails and funding shortfalls. */
  log(message: string, options?: LogOptions): void;
}

// ---------------------------------------------------------------------------
// Lifecycle hooks: define any of these top-level functions in the scenario.
// Add @param {FireSim} sim and @param {FireActions} actions above each one.
// ---------------------------------------------------------------------------

type FireHook = (sim: FireSim, actions: FireActions, params: Readonly<ParamValues>) => void;
interface FireHooks {
  /** Runs once per run before step 0. Use it to reset script variables during Monte Carlo. */
  onInit?: FireHook;
  /** Start of each annual step (and month 1 of a monthly step), before income, expenses, and debt service. */
  onYearStart?: FireHook;
  /** Start of each monthly step (monthly stepSize only), after onYearStart in month 1. */
  onMonthStart?: FireHook;
  /** End of each annual step (after market returns, compounding, debt service, and inflation accrual). */
  onYearEnd?: FireHook;
  /** End of each monthly step (monthly stepSize only), before onYearEnd in month 12. */
  onMonthEnd?: FireHook;
}

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

interface TimelineEvent {
  type: "log" | "phase";
  level: "info" | "warn";
  message: string;
  stepIndex: number;
  year: number;
  age: number;
  phase: string;
}

interface Milestone {
  label: string;
  stepIndex: number;
  year: number;
  age: number;
  phase: string;
  color?: string;
}

interface SimStep {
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
  /** Gross current-step active income (active: true sources), real reporting currency. */
  activeIncome: number;
  /** Gross current-step passive/rental income (active: false sources), real reporting currency. */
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
}

interface FireAges {
  lean: number | null;
  full: number | null;
  fat: number | null;
  coast: number | null;
  barista: number | null;
  flamingo: number | null;
}

interface SimulationSummary {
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

interface MonteCarloBandPoint {
  year: number;
  age: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

interface MonteCarloSummary {
  runs: number;
  seed: number;
  bands: MonteCarloBandPoint[];
  successRate: number;
  endingNetWorthP10: number;
  endingNetWorthP50: number;
  endingNetWorthP90: number;
}

interface SimulationResult {
  steps: SimStep[];
  summary: SimulationSummary;
  monteCarlo?: MonteCarloSummary;
  paramDefinitions: ParamDefinition[];
  paramValues: ParamValues;
  currency: string;
}
