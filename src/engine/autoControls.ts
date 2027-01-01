import type { ResolvedConfig } from './config';
import type { ParamDefinition, ParamValues } from './types';

function niceTitle(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Synthesizes interactive UI controls directly from every declarative config section
 * when the script does not declare manual `config.params` (or opts into `autoControls: true`).
 */
export function deriveAutoParamDefinitions(cfg: ResolvedConfig): ParamDefinition[] {
  const defs: ParamDefinition[] = [];
  const currency = cfg.currency;

  // 1. Core FIRE & Market assumptions
  defs.push(
    {
      id: '__auto.startAge',
      type: 'number',
      label: 'Starting age',
      default: cfg.startAge,
      min: 18,
      max: Math.max(19, Math.round(cfg.endAge - 5)),
      step: 1,
      unit: 'yrs',
      group: 'FIRE Assumptions',
    },
    {
      id: '__auto.endAge',
      type: 'number',
      label: 'Plan end age',
      default: cfg.endAge,
      min: Math.round(cfg.startAge + 5),
      max: 110,
      step: 1,
      unit: 'yrs',
      group: 'FIRE Assumptions',
    },
    {
      id: '__auto.swr',
      type: 'percent',
      label: 'Safe withdrawal rate',
      default: cfg.swr,
      min: 0.025,
      max: 0.06,
      step: 0.0025,
      group: 'FIRE Assumptions',
    },
    {
      id: '__auto.inflationRate',
      type: 'percent',
      label: 'Inflation rate',
      default: cfg.inflationRate,
      min: 0,
      max: 0.06,
      step: 0.0025,
      group: 'FIRE Assumptions',
    },
    {
      id: '__auto.retirementAge',
      type: 'slider',
      label: 'Target retirement age',
      default: cfg.retirementAge,
      min: Math.round(cfg.startAge + 1),
      max: Math.round(cfg.endAge),
      step: 1,
      unit: 'yrs',
      group: 'FIRE Assumptions',
    },
  );

  if (typeof cfg.allocation.equities === 'number') {
    defs.push({
      id: '__auto.equities',
      type: 'percent',
      label: 'Equity allocation',
      default: cfg.allocation.equities,
      min: 0.2,
      max: 1.0,
      step: 0.05,
      group: 'FIRE Assumptions',
    });
  }
  if (cfg.market.equities) {
    defs.push({
      id: '__auto.market.equitiesReturn',
      type: 'percent',
      label: 'Equities expected real return',
      default: cfg.market.equities.expectedReturn,
      min: 0.02,
      max: 0.12,
      step: 0.005,
      group: 'FIRE Assumptions',
    });
  }
  if (cfg.market.bonds) {
    defs.push({
      id: '__auto.market.bondsReturn',
      type: 'percent',
      label: 'Bonds expected real return',
      default: cfg.market.bonds.expectedReturn,
      min: 0,
      group: 'FIRE Assumptions',
    });
  }

  // 1b. FIRE Expense Targets (Lean / Standard / Fat)
  const stdExp = cfg.fireExpenses.standard ?? cfg.standardAnnualExpenses;
  const leanExp = cfg.fireExpenses.lean ?? Math.round(stdExp * 0.7);
  const fatExp = cfg.fireExpenses.fat ?? Math.round(stdExp * 1.5);
  defs.push(
    {
      id: '__auto.fireExpenses.lean',
      type: 'currency',
      label: 'Lean FIRE annual spend',
      default: leanExp,
      min: 10000,
      max: Math.max(120000, Math.round(leanExp * 2.5)),
      step: 2500,
      currency,
      group: 'FIRE Targets',
    },
    {
      id: '__auto.fireExpenses.standard',
      type: 'currency',
      label: 'Full FIRE annual spend',
      default: stdExp,
      min: 15000,
      max: Math.max(180000, Math.round(stdExp * 2.5)),
      step: 2500,
      currency,
      group: 'FIRE Targets',
    },
    {
      id: '__auto.fireExpenses.fat',
      type: 'currency',
      label: 'Fat FIRE annual spend',
      default: fatExp,
      min: 25000,
      max: Math.max(250000, Math.round(fatExp * 2.5)),
      step: 5000,
      currency,
      group: 'FIRE Targets',
    },
  );

  // 2. AutoFire settings
  if (cfg.autoFire) {
    if (cfg.autoFire.buffer !== undefined) {
      defs.push({
        id: '__auto.autoFire.buffer',
        type: 'currency',
        label: 'Emergency cash buffer',
        default: cfg.autoFire.buffer,
        min: 0,
        max: Math.max(50000, Math.round(cfg.autoFire.buffer * 3)),
        step: 1000,
        currency,
        group: 'FIRE Assumptions',
      });
    }
    if (cfg.autoFire.taxMargin !== undefined) {
      defs.push({
        id: '__auto.autoFire.taxMargin',
        type: 'percent',
        label: 'Retirement tax margin',
        default: cfg.autoFire.taxMargin,
        min: 0,
        max: 0.35,
        step: 0.01,
        group: 'FIRE Assumptions',
      });
    }
  }

  // 3. Declarative incomes (every job keyframe + raise + window)
  for (const [id, inc] of Object.entries(cfg.incomes)) {
    const label = niceTitle(id);
    if (inc.schedule && inc.schedule.length > 0) {
      inc.schedule.forEach((kf, idx) => {
        const whenTag = kf.year !== undefined ? `${kf.year}` : kf.age !== undefined ? `age ${kf.age}` : `#${idx + 1}`;
        defs.push({
          id: `__auto.income.${id}.kf.${idx}.amount`,
          type: 'currency',
          label: `${label} (${whenTag})`,
          default: kf.amount,
          min: 0,
          max: Math.max(200000, Math.round(kf.amount * 2.5)),
          step: 2500,
          currency: inc.currency,
          group: 'Income',
        });
        if (kf.year !== undefined) {
          defs.push({
            id: `__auto.income.${id}.kf.${idx}.year`,
            type: 'number',
            label: `${label} job #${idx + 1} year`,
            default: kf.year,
            min: cfg.startYear,
            max: cfg.startYear + Math.round(cfg.endAge - cfg.startAge),
            step: 1,
            group: 'Income',
          });
        } else if (kf.age !== undefined) {
          defs.push({
            id: `__auto.income.${id}.kf.${idx}.age`,
            type: 'slider',
            label: `${label} job #${idx + 1} age`,
            default: kf.age,
            min: Math.round(cfg.startAge),
            max: Math.round(cfg.endAge),
            step: 1,
            unit: 'yrs',
            group: 'Income',
          });
        }
        if (kf.growthAfter !== undefined) {
          defs.push({
            id: `__auto.income.${id}.kf.${idx}.growthAfter`,
            type: 'percent',
            label: `${label} (${whenTag}) annual raise`,
            default: kf.growthAfter,
            min: 0,
            max: 0.08,
            step: 0.0025,
            group: 'Income',
          });
        }
      });
    } else {
      defs.push({
        id: `__auto.income.${id}`,
        type: 'currency',
        label,
        default: inc.amount,
        min: 0,
        max: Math.max(200000, Math.round(inc.amount * 2.5)),
        step: 2500,
        currency: inc.currency,
        group: 'Income',
      });
      if (inc.growth !== undefined) {
        defs.push({
          id: `__auto.income.${id}.growth`,
          type: 'percent',
          label: `${label} annual raise`,
          default: inc.growth,
          min: 0,
          max: 0.08,
          step: 0.0025,
          group: 'Income',
        });
      }
    }
    if (inc.fromAge !== undefined) {
      defs.push({
        id: `__auto.income.${id}.fromAge`,
        type: 'slider',
        label: `${label} start age`,
        default: inc.fromAge,
        min: Math.round(cfg.startAge),
        max: Math.round(cfg.endAge - 10),
        step: 1,
        unit: 'yrs',
        group: 'Income',
      });
    }
  }

  // 4. Starting Accounts
  for (const acc of cfg.accounts) {
    defs.push({
      id: `__auto.account.${acc.id}`,
      type: 'currency',
      label: `Starting ${niceTitle(acc.id)}`,
      default: acc.balanceReporting,
      min: 0,
      max: Math.max(100000, Math.round(acc.balanceReporting * 4)),
      step: 500,
      currency,
      group: 'Starting Balances & Debts',
    });
  }

  // 5. Starting Debts
  for (const debt of cfg.debts) {
    const label = niceTitle(debt.id);
    defs.push({
      id: `__auto.debt.${debt.id}.principal`,
      type: 'currency',
      label: `${label} principal`,
      default: debt.principalNative,
      min: 0,
      max: Math.max(100000, Math.round(debt.principalNative * 2)),
      step: 1000,
      currency: debt.currency,
      group: 'Starting Balances & Debts',
    });
    if (debt.annualPayment !== undefined) {
      defs.push({
        id: `__auto.debt.${debt.id}.annualPayment`,
        type: 'currency',
        label: `${label} annual payment`,
        default: debt.annualPayment,
        min: 0,
        max: Math.max(25000, Math.round(debt.annualPayment * 3)),
        step: 250,
        currency: debt.currency,
        group: 'Starting Balances & Debts',
      });
    }
    if (debt.startYear !== undefined) {
      defs.push({
        id: `__auto.debt.${debt.id}.startYear`,
        type: 'number',
        label: `${label} payoff start year`,
        default: debt.startYear,
        min: cfg.startYear,
        max: cfg.startYear + 15,
        step: 1,
        group: 'Starting Balances & Debts',
      });
    }
  }

  // 6. Initial Expense Buckets
  for (const [bucket, exp] of Object.entries(cfg.expenseBuckets)) {
    defs.push({
      id: `__auto.expense.${bucket}`,
      type: 'currency',
      label: `Initial ${niceTitle(bucket)} (annual)`,
      default: exp.amount,
      min: 0,
      max: Math.max(60000, Math.round(exp.amount * 3)),
      step: 500,
      currency: exp.currency,
      group: 'Initial Spending',
    });
  }

  // 7. Declarative life stages
  for (const stage of cfg.stages) {
    const stageLabel = niceTitle(stage.id);
    if (typeof stage.fromAge === 'number') {
      defs.push({
        id: `__auto.stage.${stage.id}.fromAge`,
        type: 'slider',
        label: `${stageLabel} start age`,
        default: stage.fromAge,
        min: Math.round(cfg.startAge),
        max: Math.round(cfg.endAge - 5),
        step: 1,
        unit: 'yrs',
        group: `Stage: ${stageLabel}`,
      });
    }
    if (typeof stage.toAge === 'number') {
      defs.push({
        id: `__auto.stage.${stage.id}.toAge`,
        type: 'slider',
        label: `${stageLabel} end age`,
        default: stage.toAge,
        min: Math.round(cfg.startAge + 1),
        max: Math.round(cfg.endAge),
        step: 1,
        unit: 'yrs',
        group: `Stage: ${stageLabel}`,
      });
    }
    if (stage.expenses && typeof stage.expenses === 'object') {
      for (const [bucket, amt] of Object.entries(stage.expenses)) {
        if (typeof amt !== 'number') continue;
        defs.push({
          id: `__auto.stage.${stage.id}.exp.${bucket}`,
          type: 'currency',
          label: `${niceTitle(bucket)} (annual)`,
          default: amt,
          min: 0,
          max: Math.max(80000, Math.round(amt * 2.5)),
          step: 1000,
          currency,
          group: `Stage: ${stageLabel}`,
        });
      }
    }
  }

  // 8. Declarative events
  for (let i = 0; i < cfg.events.length; i += 1) {
    const evt = cfg.events[i];
    const key = evt.id ?? String(i);
    if (typeof evt.atAge === 'number') {
      defs.push({
        id: `__auto.event.${key}.atAge`,
        type: 'slider',
        label: `${evt.milestone ?? niceTitle(key)} age`,
        default: evt.atAge,
        min: Math.round(cfg.startAge),
        max: Math.round(cfg.endAge - 5),
        step: 1,
        unit: 'yrs',
        group: 'Life Events',
      });
    }
  }

  return defs;
}

/** Applies user overrides for `__auto.*` controls onto a freshly normalized ResolvedConfig. */
export function applyAutoParamOverrides(cfg: ResolvedConfig, values: ParamValues): void {
  if (typeof values['__auto.startAge'] === 'number') {
    cfg.startAge = values['__auto.startAge'];
    cfg.totalSteps = Math.max(1, Math.round((cfg.endAge - cfg.startAge) * cfg.periodsPerYear));
  }
  if (typeof values['__auto.endAge'] === 'number') {
    cfg.endAge = Math.max(cfg.startAge + 1, values['__auto.endAge']);
    cfg.totalSteps = Math.max(1, Math.round((cfg.endAge - cfg.startAge) * cfg.periodsPerYear));
  }
  if (typeof values['__auto.swr'] === 'number') cfg.swr = values['__auto.swr'];
  if (typeof values['__auto.inflationRate'] === 'number') cfg.inflationRate = values['__auto.inflationRate'];
  if (typeof values['__auto.retirementAge'] === 'number') cfg.retirementAge = values['__auto.retirementAge'];

  if (typeof values['__auto.equities'] === 'number' && 'equities' in cfg.allocation) {
    const eq = Math.max(0, Math.min(1, values['__auto.equities']));
    const rest = Math.max(0, 1 - eq);
    const otherKeys = Object.keys(cfg.allocation).filter((k) => k !== 'equities');
    cfg.allocation.equities = eq;
    if (otherKeys.length === 1) {
      cfg.allocation[otherKeys[0]] = rest;
    } else if (otherKeys.length > 1) {
      const prevRest = otherKeys.reduce((s, k) => s + cfg.allocation[k], 0);
      for (const k of otherKeys) {
        cfg.allocation[k] = prevRest > 0 ? (cfg.allocation[k] / prevRest) * rest : rest / otherKeys.length;
      }
    }
    for (const acc of cfg.accounts) {
      if (!acc.cashEquivalent) acc.allocation = { ...cfg.allocation };
    }
  }

  if (cfg.market.equities && typeof values['__auto.market.equitiesReturn'] === 'number') {
    cfg.market.equities = { ...cfg.market.equities, expectedReturn: values['__auto.market.equitiesReturn'] };
  }
  if (cfg.market.bonds && typeof values['__auto.market.bondsReturn'] === 'number') {
    cfg.market.bonds = { ...cfg.market.bonds, expectedReturn: values['__auto.market.bondsReturn'] };
  }
  if (typeof values['__auto.swr'] === 'number') cfg.swr = values['__auto.swr'];
  if (typeof values['__auto.inflationRate'] === 'number') cfg.inflationRate = values['__auto.inflationRate'];
  if (typeof values['__auto.retirementAge'] === 'number') cfg.retirementAge = values['__auto.retirementAge'];

  if (typeof values['__auto.fireExpenses.lean'] === 'number') {
    cfg.fireExpenses.lean = values['__auto.fireExpenses.lean'];
  }
  if (typeof values['__auto.fireExpenses.standard'] === 'number') {
    cfg.fireExpenses.standard = values['__auto.fireExpenses.standard'];
    cfg.standardAnnualExpenses = values['__auto.fireExpenses.standard'];
  }
  if (typeof values['__auto.fireExpenses.fat'] === 'number') {
    cfg.fireExpenses.fat = values['__auto.fireExpenses.fat'];
  }

  for (const [id, inc] of Object.entries(cfg.incomes)) {
    if (inc.schedule && inc.schedule.length > 0) {
      inc.schedule = inc.schedule.map((kf, idx) => {
        const next = { ...kf };
        const amt = values[`__auto.income.${id}.kf.${idx}.amount`];
        if (typeof amt === 'number') next.amount = amt;
        const yr = values[`__auto.income.${id}.kf.${idx}.year`];
        if (typeof yr === 'number') next.year = yr;
        const age = values[`__auto.income.${id}.kf.${idx}.age`];
        if (typeof age === 'number') next.age = age;
        const gr = values[`__auto.income.${id}.kf.${idx}.growthAfter`];
        if (typeof gr === 'number') next.growthAfter = gr;
        return next;
      });
    } else {
      const amtVal = values[`__auto.income.${id}`];
      if (typeof amtVal === 'number') inc.amount = amtVal;
      const grVal = values[`__auto.income.${id}.growth`];
      if (typeof grVal === 'number') inc.growth = grVal;
    }
    const fromAgeVal = values[`__auto.income.${id}.fromAge`];
    if (typeof fromAgeVal === 'number') inc.fromAge = fromAgeVal;
  }

  for (const acc of cfg.accounts) {
    const bal = values[`__auto.account.${acc.id}`];
    if (typeof bal === 'number') acc.balanceReporting = bal;
  }

  for (const debt of cfg.debts) {
    const p = values[`__auto.debt.${debt.id}.principal`];
    if (typeof p === 'number') debt.principalNative = p;
    const ap = values[`__auto.debt.${debt.id}.annualPayment`];
    if (typeof ap === 'number') debt.annualPayment = ap;
    const sy = values[`__auto.debt.${debt.id}.startYear`];
    if (typeof sy === 'number') debt.startYear = sy;
  }

  for (const [bucket, exp] of Object.entries(cfg.expenseBuckets)) {
    const amt = values[`__auto.expense.${bucket}`];
    if (typeof amt === 'number') exp.amount = amt;
  }

  cfg.stages = cfg.stages.map((stage) => {
    const next = { ...stage };
    const fromAgeVal = values[`__auto.stage.${stage.id}.fromAge`];
    if (typeof fromAgeVal === 'number') next.fromAge = fromAgeVal;
    const toAgeVal = values[`__auto.stage.${stage.id}.toAge`];
    if (typeof toAgeVal === 'number') next.toAge = toAgeVal;
    if (next.expenses && typeof next.expenses === 'object') {
      const nextExp = { ...next.expenses };
      for (const bucket of Object.keys(nextExp)) {
        const expVal = values[`__auto.stage.${stage.id}.exp.${bucket}`];
        if (typeof expVal === 'number') nextExp[bucket] = expVal;
      }
      next.expenses = nextExp;
    }
    return next;
  });

  cfg.events = cfg.events.map((evt, idx) => {
    const key = evt.id ?? String(idx);
    const atAgeVal = values[`__auto.event.${key}.atAge`];
    return typeof atAgeVal === 'number' ? { ...evt, atAge: atAgeVal } : evt;
  });

  if (cfg.autoFire) {
    cfg.autoFire = { ...cfg.autoFire };
    if (typeof values['__auto.autoFire.buffer'] === 'number') {
      cfg.autoFire.buffer = values['__auto.autoFire.buffer'];
    }
    if (typeof values['__auto.autoFire.taxMargin'] === 'number') {
      cfg.autoFire.taxMargin = values['__auto.autoFire.taxMargin'];
    }
  }
}
