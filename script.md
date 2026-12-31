# Fuego Scripting API Reference

Fuego scenarios are plain JavaScript programs executed inside a dedicated Web Worker. A script defines a top-level `config` object and any combination of lifecycle hooks (`onInit`, `onYearStart`, `onMonthStart`, `onYearEnd`, `onMonthEnd`).

All monetary values, balances, targets, and chart outputs are in **real (today's) reporting-currency dollars** unless explicitly marked `{ nominal: true }` or denominated in another `currency`.

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Lifecycle Hooks & Step Order](#lifecycle-hooks--step-order)
3. [Core Accounting Rules](#core-accounting-rules)
4. [`config` Schema](#config-schema)
5. [Interactive Controls (`config.params`)](#interactive-controls-configparams)
6. [Read-Only `sim` API](#read-only-sim-api)
7. [Mutating `actions` API](#mutating-actions-api)
8. [Output Schema](#output-schema)
9. [Monaco IntelliSense, Snippets & Sandbox](#monaco-intellisense-snippets--sandbox)
10. [Common Patterns](#common-patterns)

---

## Quick Start

Define a top-level `const config = { ... }` (ESM-style `export const config` and `export function ...` are also accepted) and add JSDoc comments to get full autocomplete, hover docs, parameter hints, and type checking in Monaco:

```js
/** @type {FireConfig} */
const config = {
  startAge: 32,
  endAge: 90,
  startYear: 2026,
  currency: "CAD",
  inflationRate: 0.025,
  swr: 0.04,
  accounts: [
    { id: "cash", balance: 25000, taxTreatment: "taxable", cashEquivalent: true },
    { id: "taxable", balance: 80000, taxTreatment: "taxable" },
    { id: "tfsa", balance: 60000, taxTreatment: "tax_free" },
    { id: "rrsp", balance: 75000, taxTreatment: "tax_deferred", accessibleAge: 60 },
  ],
  incomes: [{ id: "salary", amount: 110000, taxable: true, active: true }],
  expenseBuckets: [{ id: "living", amount: 52000 }],
  withdrawalOrder: ["taxable", "tfsa", "rrsp"],
};

let retired = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  // Always reset module-level variables here so Monte Carlo runs stay isolated.
  retired = false;
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const annualSpend = sim.expense();
  if (!retired && sim.liquidNetWorth() >= sim.fireNumber(annualSpend)) {
    retired = true;
    actions.removeIncome("salary");
    actions.setPhase("retired");
    actions.markMilestone("Full FIRE", { color: "#22c55e" });
    actions.log("Reached Full FIRE at age " + sim.age.toFixed(0), { onlyOnRun: 0 });
  }

  // Invest surplus settlement cash above a 25k emergency buffer.
  const excessCash = sim.balance("cash") - 25000;
  if (!retired && excessCash > 0) {
    actions.transfer("cash", "taxable", excessCash);
  }
}
```

---

## Lifecycle Hooks & Step Order

All five hooks are optional and share the signature `(sim: FireSim, actions: FireActions) => void`:

| Hook | When it runs |
| --- | --- |
| `onInit(sim, actions)` | Once per simulation run, before step `0`. Reset top-level script variables here for Monte Carlo runs. |
| `onYearStart(sim, actions)` | Start of each annual step (`stepSize: "year"`), or month `1` of each year in monthly mode (`stepSize: "month"`). Runs before income, debt service, and expenses. |
| `onMonthStart(sim, actions)` | Start of every monthly step (`stepSize: "month"` only), after `onYearStart` in month `1`. |
| `onMonthEnd(sim, actions)` | End of every monthly step (`stepSize: "month"` only), after market returns, compounding, and inflation accrual, before `onYearEnd` in month `12`. |
| `onYearEnd(sim, actions)` | End of each annual step, or month `12` in monthly mode, after market returns, compounding, debt service, and inflation accrual. |

### Exact Per-Step Execution Order

1. Initialize step context (`year`, `month`, `age`, `stepIndex`, current `inflationFactor`, and `phase`).
2. Run start hooks: `onYearStart` (if annual or month 1), then `onMonthStart` (if monthly).
3. Credit income streams to the settlement account (`config.cashAccount`), withholding estimated income tax on `taxable: true` sources.
4. Service scheduled debt payments from the settlement account, pulling from `config.withdrawalOrder` if cash is insufficient.
5. Pay expense buckets from the settlement account, pulling from `config.withdrawalOrder` if cash is insufficient.
6. Compute step market returns per asset class, apply blended returns to accounts, and appreciate assets.
7. Advance the cumulative inflation index by one step.
8. Run end hooks: `onMonthEnd` (if monthly), then `onYearEnd` (if annual or month 12).
9. Record the `SimStep` snapshot and update summary KPIs.

### Snapshot Immutability

Every hook receives a **frozen `sim` snapshot** cloned at hook entry:
- Querying `sim.*` never mutates internal engine state.
- Calls to `actions.*` mutate live engine state immediately, and those changes become visible to `sim.*` in **subsequent hooks and steps** (not retroactively inside the same hook's `sim` snapshot).

---

## Core Accounting Rules

### Real vs. Nominal Values

- **Default:** Every balance, income, expense, contribution, withdrawal, and chart value is in **real (today's) reporting-currency dollars**.
- `sim.inflationFactor()` equals `(1 + inflationRate) ^ yearsElapsed`.
- `actions.contribute(..., { nominal: true })` and `actions.withdraw(..., { nominal: true })` divide the supplied amount by `sim.inflationFactor()` before applying it.
- Income streams or expense buckets with `inflationIndexed: false` keep a fixed nominal cash flow, so their real value shrinks by `sim.inflationFactor()` each year.
- Debts with `nominal: true` (such as fixed-rate mortgages) accrue nominal interest and make fixed nominal scheduled payments; `sim.debtBalance(id)` reports their real value (`nominalBalance / inflationFactor`).

### Settlement Account, Contributions & Transfers

- One liquid account acts as the **settlement account** (`config.cashAccount`, defaulting to `"cash"` if present, else the first `cashEquivalent` account, else the first account).
- Net income is deposited into the settlement account; scheduled debt payments and expenses are paid out of it automatically (falling back to `config.withdrawalOrder` when cash runs short).
- `actions.contribute(account, amount)` adds **external money** (e.g., an employer match or windfall); it does **not** deduct settlement cash.
- To invest accumulated cash from income, use `actions.transfer("cash", "taxable", amount)`.
- `actions.withdraw(account, amount)` moves funds from an investment account into the settlement account and records it in `portfolioWithdrawals`. Calling `actions.withdraw` on the settlement account itself removes cash from liquid assets (e.g., paying for a down payment or lump-sum purchase).

### Multi-Currency & FX Rates

- `config.fx` maps currency codes to **units of that currency per 1 unit of reporting currency** (e.g., for `currency: "CAD"`, `{ CAD: 1, USD: 0.74, MXN: 13.5 }`).
- `sim.fxRate(from, to)` returns units of `to` per 1 unit of `from` (e.g., `sim.fxRate("CAD", "MXN")` → `13.5`).
- Liquid account balances are stored in reporting currency (initial balances and foreign-currency `contribute` calls are converted at the active FX rate).
- Foreign-currency assets and debts track their native value and convert at the current FX rate each step, so calling `actions.setFxRate(...)` immediately affects their reporting-currency valuation and net worth.

### Net Worth Separation

- **`sim.liquidNetWorth()`** = liquid accounts + assets with `liquid: true` − debts with `shortTerm: true`.
- **`totalAssets`** = liquid accounts + all assets (liquid and illiquid).
- **`sim.netWorth()` / `totalNetWorth`** = `totalAssets − sim.totalDebt()`.

---

## `config` Schema

### Top-Level `FireConfig`

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `startAge` | `number` | **Required** | Starting age in years. |
| `endAge` | `number` | **Required** | Ending age (exclusive). Must be `> startAge`; total steps capped at `1,500`. |
| `accounts` | `AccountConfig[]` | **Required** | Non-empty list of liquid accounts. |
| `startYear` | `number` | `2026` | Starting calendar year. |
| `stepSize` | `"year" \| "month"` | `"year"` | Discrete time step granularity. |
| `currency` | `string` | `"CAD"` | Three-letter reporting currency code. |
| `inflationRate` | `number` | `0.025` | Annual inflation rate (`> -1`). |
| `swr` | `number` | `0.04` | Default safe withdrawal rate used by FIRE helpers. |
| `retirementAge` | `number` | `65` | Default target retirement age for `fireProgress` coast/flamingo calculations. |
| `baristaIncome` | `number` | `30%` of expenses | Default annual part-time income for `fireProgress("barista" \| "flamingo")`. |
| `fireExpenses` | `FireExpenseTargets` | Derived | Custom `{ lean?, standard?, fat? }` annual expense targets. Defaults: `standard` = initial expense total, `lean` = `0.7 × standard`, `fat` = `1.5 × standard`. |
| `initialPhase` | `string` | `"accumulating"` | Starting phase label. Built-in chart colors exist for `"accumulating"`, `"coast"`, `"barista"`, `"retired"`; custom strings are supported. |
| `allocation` | `Record<string, number>` | `{ equities: 0.8, bonds: 0.2 }` | Default target asset-class weights for invested (non-cash-equivalent) accounts. |
| `market` | `MarketConfig` | See below | Expected annual real return and volatility per asset class. |
| `tax` | `TaxConfig` | `{ flatRate: 0.2 }` | Flat rate (`flatRate`) or progressive `brackets`. |
| `fx` | `Record<string, number>` | `{ [currency]: 1 }` | Exchange rates per 1 unit of reporting currency. |
| `assets` | `AssetConfig[]` | `[]` | Initial illiquid or liquid non-account assets (real estate, vehicles, private equity). |
| `debts` | `DebtConfig[]` | `[]` | Initial liabilities. |
| `incomes` | `IncomeConfig[]` | `[]` | Initial active and passive income streams. |
| `expenseBuckets` | `ExpenseConfig[]` | `[]` | Initial annual spending buckets. |
| `withdrawalOrder` | `string[]` | Non-settlement accounts in config order | Automatic fallback withdrawal order when settlement cash runs short. |
| `cashAccount` | `string` | `"cash"` or first cash-equivalent / first account | Account ID used for income deposits, expenses, and scheduled debt payments. |
| `seed` | `number` | `42` | Base deterministic PRNG seed for Monte Carlo runs. |
| `params` | `ParamDefinition[]` | `[]` | Interactive UI controls rendered in the Controls panel. |

### Nested Config Objects

#### `AccountConfig`

```ts
{
  id: string;                            // Unique account ID
  balance: number;                       // Initial real balance in account currency
  taxTreatment?: "taxable" | "tax_free" | "tax_deferred"; // Default: "taxable"
  accessibleAge?: number;                // Earliest withdrawal age when enforced. Default: 0
  currency?: string;                     // Default: config.currency
  allocation?: Record<string, number>;   // Account-level override; defaults to config.allocation
  cashEquivalent?: boolean;              // Default: true if id is "cash", else false. Earns cash return & ignores setAllocation.
}
```

#### `AssetConfig`

```ts
{
  id: string;                // Unique asset ID
  value: number;             // Initial real value in asset currency
  appreciation?: number;     // Annual real appreciation rate. Default: 0
  liquid?: boolean;          // Counts toward liquidNetWorth() if true. Default: false
  currency?: string;         // Default: config.currency
  costBasis?: number;        // Real cost basis in asset currency. Default: value
}
```

#### `DebtConfig`

```ts
{
  id: string;                // Unique debt ID
  principal: number;         // Initial principal in debt currency
  annualRate: number;        // Nominal rate when nominal: true, else real. Must be 0 for deferred_zero_interest
  remainingYears: number;    // Term in years; remaining balance is due as a balloon in the final period
  currency?: string;         // Default: config.currency
  paymentType?: "amortizing" | "interest_only" | "deferred_zero_interest"; // Default: "amortizing"
  minimumPayment?: number;   // Optional per-period minimum/extra payment in debt currency & same real/nominal basis
  nominal?: boolean;         // Fixed nominal rate & payments (e.g., fixed-rate mortgage). Default: false
  shortTerm?: boolean;       // Subtracted from liquidNetWorth() when true. Default: false
}
```

#### `IncomeConfig`

```ts
{
  id: string;                // Unique income source ID
  amount: number;            // Annual amount in source currency (prorated for monthly steps)
  taxable?: boolean;         // Withhold tax via config.tax. Default: true
  currency?: string;         // Default: config.currency
  inflationIndexed?: boolean;// Real if true; fixed nominal if false. Default: true
  active?: boolean;          // true = active income (salary); false = passive/rental. Default: true
}
```

#### `ExpenseConfig`

```ts
{
  id: string;                // Unique bucket ID
  amount: number;            // Annual amount in bucket currency (prorated for monthly steps)
  discretionary?: boolean;   // Metadata flag for scripts. Default: false
  currency?: string;         // Default: config.currency
  inflationIndexed?: boolean;// Real if true; fixed nominal if false. Default: true
}
```

#### `MarketConfig`

Default real assumptions (you may override any class or add custom asset classes referenced by `allocation`):

| Asset class | Default `expectedReturn` (real) | Default `volatility` |
| --- | --- | --- |
| `equities` | `0.065` (6.5%) | `0.17` (17%) |
| `bonds` | `0.025` (2.5%) | `0.06` (6%) |
| `cash` | `0.01` (1.0%) | `0.01` (1%) |

- Single deterministic runs compound each asset class at its `expectedReturn`.
- Monte Carlo runs draw deterministic lognormal returns: `(1 + μ)^(1/p) × exp(σ√(1/p)·z − 0.5σ²/p)` keyed by `(seed, runIndex, stepIndex, assetClass)`.

#### `TaxConfig`

Provide either a flat rate or progressive brackets (in real annual reporting-currency income; the last bracket is unlimited):

```js
// Flat rate (takes precedence if both are supplied)
tax: { flatRate: 0.22 }

// Progressive brackets
tax: {
  brackets: [
    { upTo: 55000, rate: 0.15 },
    { upTo: 110000, rate: 0.24 },
    { upTo: null, rate: 0.33 }, // unlimited top bracket
  ],
}
```

---

## Interactive Controls (`config.params`)

Declare interactive controls in `config.params` to render a collapsible **Scenario controls** panel above the charts. Edits are saved per script in `localStorage`, exported inside `.json` scenario bundles, and debounced (~200 ms) to auto-run the simulation without editing code.

### Supported Control Types

| `type` | UI Control | Value returned by `sim.param(id)` | Notes |
| --- | --- | --- | --- |
| `"toggle"` | Boolean switch | `boolean` | `default` must be boolean. |
| `"number"` | Numeric input | `number` | Optional `min`, `max`, `step`, `unit`. |
| `"slider"` | Range slider + numeric readout | `number` | `min` (default `0`), `max` (default `100`), `step`, `unit`. |
| `"currency"` | Formatted money input with currency tag | `number` | Optional `currency` (defaults to `config.currency`), `min`, `max`, `step`. |
| `"percent"` | Percentage input (displays `4.0%`) | `number` (fraction, e.g. `0.04`) | `default`, `min`, `max`, `step` are **fractions** (`0.04` = 4%). |
| `"select"` | Dropdown menu | `boolean \| number \| string` | Requires `options: [{ label, value }, ...]`; `default` must match an option's `value`. |
| `"text"` | Text input | `string` | Short string value. |

### `ParamDefinition` Fields

```ts
{
  id: string;                            // Unique ID queried via sim.param(id)
  type: "toggle" | "number" | "slider" | "currency" | "percent" | "select" | "text";
  label: string;                         // Display label
  default: boolean | number | string;    // Default value (also restored by Reset to Defaults)
  description?: string;                  // Helper text below the control
  group?: string;                        // Accordion section name (controls with same group collapse together)
  min?: number;                          // Lower clamp (fraction for percent)
  max?: number;                          // Upper clamp (fraction for percent)
  step?: number;                         // Increment step (fraction for percent; slider snaps to step)
  unit?: string;                         // Display suffix, e.g. "yrs"
  currency?: string;                     // Three-letter code for currency inputs
  options?: Array<{ label: string; value: boolean | number | string }>; // Required for select
  showIf?: Record<string, boolean | number | string>; // Strict-equality map; hides control when unmatched
}
```

### Example

```js
params: [
  { id: "buyMexico", type: "toggle", label: "Buy Mexico property", default: true, group: "Mexico Property" },
  { id: "purchaseAge", type: "slider", label: "Purchase age", default: 45, min: 38, max: 55, step: 1, unit: "yrs", group: "Mexico Property", showIf: { buyMexico: true } },
  { id: "propertyPrice", type: "currency", label: "Purchase price", default: 300000, currency: "CAD", min: 100000, max: 800000, step: 10000, group: "Mexico Property", showIf: { buyMexico: true } },
  { id: "closingPct", type: "percent", label: "Closing costs", default: 0.06, min: 0.02, max: 0.12, step: 0.005, group: "Mexico Property", showIf: { buyMexico: true } },
]
```

> **Tip:** Read parameters inside `onInit`, `onYearStart`, etc. using `sim.param(id)` (e.g., `const age = Number(sim.param("purchaseAge"));`). Calling `sim.param()` with an undeclared ID throws an error.

---

## Read-Only `sim` API

### Time, Meta & Parameters

| Member | Returns | Description |
| --- | --- | --- |
| `sim.year` | `number` | Current calendar year. |
| `sim.month` | `number` | Current month (`1`–`12` in monthly mode; `1` in annual mode). |
| `sim.age` | `number` | Current age (fractional in monthly mode). |
| `sim.stepIndex` | `number` | Zero-based step counter. |
| `sim.param(id)` | `boolean \| number \| string` | Current value of a declared `config.params` control (or its default). Throws if `id` is undeclared. |
| `sim.allParams()` | `Record<string, ParamValue>` | Frozen map of all declared parameter IDs and values. |
| `sim.runMeta()` | `{ runIndex, totalRuns, seed, isMonteCarlo }` | Metadata for the active run. Use `onlyOnRun: 0` in `actions.log` to avoid spamming logs across Monte Carlo runs. |
| `sim.phase()` | `string` | Current phase string (e.g., `"accumulating"`, `"coast"`, `"barista"`, `"retired"`, or custom). |
| `sim.inflationFactor()` | `number` | Cumulative inflation multiplier `(1 + inflationRate) ^ yearsElapsed`. |
| `sim.fxRate(fromCurrency, toCurrency)` | `number` | Units of `toCurrency` per 1 unit of `fromCurrency`. |

### Balances, Assets & Liabilities

| Method | Returns | Description |
| --- | --- | --- |
| `sim.balance(accountName)` | `number` | Real reporting-currency balance of a liquid account (`0` if absent). |
| `sim.allBalances()` | `Record<string, number>` | Cloned map of all liquid account balances. |
| `sim.accountMeta(accountName)` | `{ taxTreatment, accessibleAge, currency }` | Metadata for an account. |
| `sim.assetValue(assetId)` | `number` | Real reporting-currency value of an asset (converted at current FX). |
| `sim.assetMeta(assetId)` | `{ liquid, currency, appreciation, costBasis }` | Metadata for an asset (`costBasis` and `appreciation` in asset currency). |
| `sim.debtBalance(debtId)` | `number` | Real reporting-currency balance of a debt (nominal debts deflated by `inflationFactor`). |
| `sim.totalDebt()` | `number` | Sum of all debt balances in real reporting currency. |
| `sim.liquidNetWorth()` | `number` | Liquid accounts + `liquid: true` assets − `shortTerm: true` debts. |
| `sim.netWorth()` | `number` | Liquid accounts + all assets (liquid & illiquid) − `totalDebt()`. |

### Cash Flow & Budgeting

| Method | Returns | Description |
| --- | --- | --- |
| `sim.income(sourceId?)` | `number` | Current-step real reporting-currency income for one source, or total across all sources (prorated for monthly steps). |
| `sim.expense(bucketId?)` | `number` | Current-step real reporting-currency expense for one bucket, or total across all buckets (prorated for monthly steps). |
| `sim.annualSurplusOrDeficit()` | `number` | Annualized `totalIncome − totalExpenses` for the current step (before investment contributions/withdrawals). |
| `sim.effectiveTaxRate(grossAmount?)` | `number` | Estimated effective tax rate (`0`–`1`) from `config.tax`. Defaults to current annualized taxable income when `grossAmount` is omitted. |
| `sim.safeWithdrawalAmount(swr?)` | `number` | `sim.liquidNetWorth() * swr` (`swr` defaults to `config.swr`). |

### FIRE Mode & Target Calculators

| Method | Formula / Behavior |
| --- | --- |
| `sim.fireNumber(annualExpenses, swr = config.swr)` | `annualExpenses / swr` |
| `sim.coastFireNumber(annualExpenses, yearsToRetire, realReturn = 0.05, swr = config.swr)` | `(annualExpenses / swr) / (1 + realReturn) ^ max(0, yearsToRetire)` |
| `sim.baristaFireGap(annualExpenses, partTimeIncome, swr = config.swr)` | `max(0, annualExpenses - partTimeIncome) / swr` |
| `sim.fireProgress(mode, annualExpenses, options?)` | `max(0, liquidNetWorth / target)` (can exceed `1.0`). See modes below. |
| `sim.yearsUntil(targetBalance, realReturn = 0.05, annualContribution = 0)` | Estimated years for `liquidNetWorth()` to reach `targetBalance` with end-of-year `annualContribution`. Returns `0` if already reached, `Infinity` if unreachable. |

#### `sim.fireProgress(mode, annualExpenses, options?)` Modes

| `mode` | Target Portfolio Formula |
| --- | --- |
| `"lean"` | `(options.leanExpenses ?? config.fireExpenses.lean ?? 0.7 * annualExpenses) / swr` |
| `"full"` | `annualExpenses / swr` |
| `"fat"` | `(options.fatExpenses ?? config.fireExpenses.fat ?? 1.5 * annualExpenses) / swr` |
| `"coast"` | `coastFireNumber(annualExpenses, yearsToRetire, realReturn, swr)` |
| `"barista"` | `baristaFireGap(annualExpenses, partTimeIncome, swr)` |
| `"flamingo"` | `coastFireNumber(max(0, annualExpenses - partTimeIncome), yearsToRetire, realReturn, swr)` |

Optional `FireProgressOptions`: `{ swr?, leanExpenses?, fatExpenses?, yearsToRetire?, retirementAge?, realReturn?, partTimeIncome? }`.
Defaults: `yearsToRetire = max(0, retirementAge - sim.age)`, `partTimeIncome = config.baristaIncome ?? 0.3 * annualExpenses`, `realReturn` = expected real return of `config.allocation`.

### Market & Risk Metrics

| Method | Returns | Description |
| --- | --- | --- |
| `sim.marketReturn(assetClass = "equities")` | `number` | Latest completed/current step return for `assetClass`. (In start hooks: prior step; in end hooks: current step.) |
| `sim.drawdown(assetClass = "equities")` | `number` | Peak-to-trough drop from `0` to `-1` (e.g., `-0.18` = 18% below peak). |
| `sim.rollingReturn(years, assetClass = "equities")` | `number` | Annualized realized return over the trailing `years` of history. |
| `sim.hasReachedMilestone(label)` | `boolean` | `true` once `actions.markMilestone(label)` has been called in this run. |

---

## Mutating `actions` API

### Account Transfers & Cash Flows

#### `actions.contribute(account, amount, options?)`
Adds external money to `account` (does **not** deduct settlement cash).
- `options`: `{ nominal?: false, currency?: config.currency }`

#### `actions.withdraw(account, amount, options?)` → `number`
Withdraws up to `amount` from `account` and returns the **unfulfilled remainder** (`0` if fully satisfied).
- Non-settlement accounts credit net proceeds to settlement cash and add to `portfolioWithdrawals`.
- Calling on the settlement account itself removes cash from liquid assets.
- `options`: `{ nominal?: false, enforceAccessibleAge?: true }`

#### `actions.withdrawOrdered(accountOrder, amount, options?)` → `WithdrawOrderedResult`
Treats `amount` as a **net spending need** and draws sequentially across `accountOrder`, grossing up for tax withholding:
- `tax_free` accounts (e.g., TFSA, Roth IRA): always `0%` tax.
- `taxable` accounts: `0%` unless `grossUpTaxRate` is supplied.
- `tax_deferred` accounts (e.g., RRSP, 401k): uses `grossUpTaxRate` if supplied, otherwise the effective tax rate from `config.tax` on the gross withdrawal.
- Settlement cash (if listed in `accountOrder`): used directly without tax.
- Accounts with `sim.age < accessibleAge` are skipped when `enforceAccessibleAge: true` (default).
- Net proceeds are credited to settlement cash.

```ts
// Options
{ grossUpTaxRate?: number, enforceAccessibleAge?: true }

// Return value
{
  withdrawn: number,  // Total gross removed (net + tax)
  remaining: number,  // Unmet net need (0 if fully funded)
  taxPaid: number,    // Total tax withheld
  byAccount: {
    [accountId: string]: { gross: number, tax: number, net: number }
  }
}
```

#### `actions.transfer(fromAccount, toAccount, amount, options?)`
Moves up to `amount` from `fromAccount` to `toAccount`.
- `options`: `{ fxSpreadPct?: 0 }` — percentage fee retained when the two accounts have different currencies.

#### `actions.rebalance(targetWeights)`
Sets target asset-class weights for invested accounts (same effect as `setAllocation` plus records an info log event). Example: `actions.rebalance({ equities: 0.7, bonds: 0.3 })`.

---

### Assets

#### `actions.addAsset(assetId, value, annualAppreciation, options?)`
Creates a tracked asset (real estate, vehicle, private equity). `value` and `costBasis` are in real `options.currency` terms.
- `options`: `{ liquid?: false, currency?: config.currency, costBasis?: value }`

#### `actions.updateAssetValue(assetId, newValue)`
Replaces an existing asset's value in its own currency (real terms).

#### `actions.sellAsset(assetId, feePct = 0, options?)` → `SellAssetResult`
Sells the entire asset, deducts `feePct` selling fees and optional capital-gains tax on `(grossProceeds - costBasis)`, removes the asset, and deposits net proceeds into `depositTo`.
- `options`: `{ capitalGainsTaxRate?: 0, depositTo?: "taxable" }`
- Returns `{ grossProceeds, fees, taxPaid, netProceeds }` (in real reporting currency).

---

### Debts & Liabilities

#### `actions.addDebt(debtId, principal, annualRate, remainingYears, options?)`
Adds a liability serviced automatically each step.
- `options`: `{ currency?: config.currency, paymentType?: "amortizing" | "interest_only" | "deferred_zero_interest", minimumPayment?: number, nominal?: false, shortTerm?: false }`
- Payment models:
  - `"amortizing"`: fixed scheduled payment computed from principal, rate, and remaining term (`minimumPayment` acts as a higher floor if larger). Final period pays any remaining balance.
  - `"interest_only"`: pays periodic interest plus optional `minimumPayment` toward principal; remaining balance is due as a balloon at term end.
  - `"deferred_zero_interest"`: requires `annualRate === 0`; pays `minimumPayment` (default `0`) each period; remaining balance due at term end.

#### `actions.payDebt(debtId, amount, fromAccount = "taxable")` → `PayDebtResult`
Makes an extra principal payment (real reporting currency) from `fromAccount`.
- Returns `{ principalPaid, interestPaid: 0, remainingBalance }`.

#### `actions.refinanceDebt(debtId, newAnnualRate, newRemainingYears)`
Updates rate and remaining term and recomputes the amortizing payment from the current balance.

#### `actions.forgiveDebt(debtId, amount)`
Reduces debt principal (real reporting currency) without spending cash.

---

### Income Streams & Expense Buckets

#### `actions.setIncome(sourceId, amount, options?)`
Creates or updates an annual income stream (prorated automatically on monthly steps).
- `options`: `{ taxable?: true, currency?: config.currency, inflationIndexed?: true, active?: true }`

#### `actions.removeIncome(sourceId)`
Removes an income stream.

#### `actions.setExpenseBucket(bucketId, amount, options?)`
Creates or updates an annual expense bucket (prorated automatically on monthly steps).
- `options`: `{ discretionary?: false, currency?: config.currency, inflationIndexed?: true }`

#### `actions.removeExpenseBucket(bucketId)`
Removes an expense bucket.

#### `actions.adjustAnnualExpense(delta, bucketId = "general")`
Adds `delta` (real annual reporting currency; positive or negative) to `bucketId`, creating `"general"` if missing and clamping at `0`.

---

### Phase, Tax, FX & Allocation Overrides

| Method | Description |
| --- | --- |
| `actions.setPhase(phaseName)` | Sets phase (`"accumulating"`, `"coast"`, `"barista"`, `"retired"`, or custom) and records a phase timeline event. Calling in a start hook applies to the current step; calling in an end hook applies to the next step. |
| `actions.setTaxRate(rate)` | Replaces `config.tax` with a flat rate (`0`–`1`). |
| `actions.setTaxBrackets(bracketsArray)` | Replaces `config.tax` with progressive `TaxBracket[]`. |
| `actions.setFxRate(fromCurrency, toCurrency, newRate)` | Updates units of `toCurrency` per 1 `fromCurrency`, letting scripts model currency shocks. |
| `actions.setAllocation(weights)` | Updates target allocation on all non-cash-equivalent accounts and for `fireProgress` defaults (e.g., a pre-retirement bond tent). |

---

### Annotations & Logging

#### `actions.markMilestone(label, options?)`
Pins a vertical milestone marker on the **Net worth trajectory** chart and logs it in the timeline. Each `label` is recorded only once per run (check with `sim.hasReachedMilestone(label)`).
- `options`: `{ phase?: sim.phase(), color?: string }` (e.g. `"#22c55e"`, `"#f59e0b"`, `"#2dd4bf"`).

#### `actions.log(message, options?)`
Appends an entry to the chronological timeline log.
- `options`: `{ level?: "info" | "warn", onlyOnRun?: number }`
- Pass `{ onlyOnRun: 0 }` when logging inside scenarios you intend to stress-test with 100 or 1,000 Monte Carlo runs.

---

## Output Schema

Each simulation produces a `SimulationResult` (available in exported `.json` bundles and driving the charts, KPIs, and `.csv` export):

- **`steps: SimStep[]`** (primary run):
  `year`, `month`, `age`, `phase`, `balances`, `assets`, `debts`, `liquidNetWorth`, `totalAssets`, `totalDebt`, `totalNetWorth`, `incomeBySource`, `activeIncome`, `passiveIncome`, `expensesByBucket`, `taxesPaid`, `debtPayments`, `portfolioWithdrawals`, `marketReturn`, `drawdown`, `fxRates`, `events`, `milestones`.
- **`summary: SimulationSummary`**:
  `fireAges` (`{ lean, full, fat, coast, barista, flamingo }`), `peakLiquidNetWorth`, `peakLiquidAge`, `lowestLiquidNetWorth`, `lowestLiquidAge`, `debtFreeAge`, `endingLiquidNetWorth`, `endingNetWorth`, `endingTotalDebt`, `successRate`, `successfulRuns`, `totalRuns`.
  *(A run succeeds if no expense or scheduled debt payment is unfunded by more than `0.01`.)*
- **`monteCarlo?: MonteCarloSummary`** (when runs > 1):
  `runs`, `seed`, `bands` (`{ year, age, p10, p25, p50, p75, p90 }[]`), `successRate`, `endingNetWorthP10`, `endingNetWorthP50`, `endingNetWorthP90`.
- **`paramDefinitions`**, **`paramValues`**, **`currency`**.

---

## Monaco IntelliSense, Snippets & Sandbox

### Enabling Full Type Checking & Autocomplete

Monaco loads `src/scripting/fire-api.d.ts` locally (no CDN). Annotate `config` and each hook with JSDoc:

```js
/** @type {FireConfig} */
const config = { /* ... */ };

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  // Typing `sim.` or `actions.` shows full autocomplete, parameter hints, and docs.
}
```

### Built-In Snippets

Type `fire:` in the editor to expand ready-to-edit blocks:

| Prefix | Inserts |
| --- | --- |
| `fire:coast` | `onYearStart` Coast FIRE check using `sim.coastFireNumber()` |
| `fire:barista` | `onYearStart` Barista FIRE transition using `sim.baristaFireGap()` |
| `fire:mexico` | International property purchase with `withdrawOrdered`, `addAsset`, `addDebt`, FX, and local expense buckets |
| `fire:debt` | `addDebt` in `onInit` + payoff milestone in `onYearEnd` |
| `fire:params` | `config.params` array with slider, toggle, currency, percent, `showIf`, and `sim.param()` usage |

### Sandbox & Timeouts

- Scripts compile and execute strictly inside a dedicated Web Worker (`simulation.worker.ts`), never on the main UI thread.
- Syntax errors are caught by Acorn with exact line and column numbers; runtime errors report the hook name, step index, and user-script line/column.
- Network, DOM, timer, storage, and global-escape identifiers (`fetch`, `XMLHttpRequest`, `WebSocket`, `window`, `document`, `globalThis`, `self`, `setTimeout`, `localStorage`, `Function`, etc.) are shadowed as `undefined`.
- Runaway loops are terminated via `worker.terminate()` when the configurable timeout expires (default `3s` for 1 run, `15s` for 100 runs, `60s` for 1,000 runs) or when clicking **Cancel**.

---

## Common Patterns

### 1. Drawdown Spending Guardrail

Cut discretionary spending during deep market drawdowns and restore it after recovery:

```js
let guardrailActive = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit() {
  guardrailActive = false;
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  if (sim.phase() !== "retired") return;
  const dd = sim.drawdown("equities");

  if (!guardrailActive && dd < -0.15) {
    guardrailActive = true;
    actions.setExpenseBucket("travel", 5000, { discretionary: true });
    actions.log("Drawdown guardrail triggered (" + (dd * 100).toFixed(1) + "%)", {
      level: "warn",
      onlyOnRun: 0,
    });
  } else if (guardrailActive && dd > -0.05) {
    guardrailActive = false;
    actions.setExpenseBucket("travel", 12000, { discretionary: true });
    actions.log("Drawdown guardrail lifted", { onlyOnRun: 0 });
  }
}
```

### 2. Pre-Retirement Bond Tent + Tax-Aware Withdrawal Order

```js
/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const retireAge = 55;

  // Build a 5-year bond tent before retirement, then glide back up to 80/20.
  if (sim.age === retireAge - 5) {
    actions.setAllocation({ equities: 0.6, bonds: 0.4 });
    actions.markMilestone("Bond tent starts", { color: "#5aa9ff" });
  } else if (sim.age === retireAge + 10) {
    actions.setAllocation({ equities: 0.8, bonds: 0.2 });
    actions.markMilestone("Glidepath complete", { color: "#5aa9ff" });
  }

  // Fund retirement spending sequentially across taxable -> TFSA -> RRSP.
  if (sim.age >= retireAge) {
    const need = Math.max(0, sim.expense() - sim.balance("cash"));
    if (need > 0) {
      actions.withdrawOrdered(["taxable", "tfsa", "rrsp"], need, {
        enforceAccessibleAge: true,
      });
    }
  }
}
```

### 3. Lump-Sum Real Estate Purchase with Mortgage & FX

```js
let bought = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit() {
  bought = false;
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  if (bought || sim.age < 45) return;
  bought = true;

  const fx = sim.fxRate("CAD", "MXN");
  const priceCad = 300000;
  const mortgageCad = 120000;
  const cashNeededCad = priceCad - mortgageCad + priceCad * 0.06 + 2500;

  const shortCash = Math.max(0, cashNeededCad - sim.balance("cash"));
  if (shortCash > 0) {
    actions.withdrawOrdered(["taxable", "tfsa", "rrsp"], shortCash);
  }
  actions.withdraw("cash", cashNeededCad);

  actions.addAsset("mexico-home", priceCad * fx, 0.035, {
    liquid: false,
    currency: "MXN",
    costBasis: (priceCad + priceCad * 0.06) * fx,
  });
  actions.addDebt("mexico-mortgage", mortgageCad, 0.065, 15, {
    currency: "CAD",
    paymentType: "amortizing",
    nominal: true,
  });

  actions.removeExpenseBucket("rent");
  actions.setExpenseBucket("predial", 16000, { currency: "MXN" });
  actions.markMilestone("Mexico property purchased", { color: "#f59e0b" });
}
```
