import type { ResolvedConfig } from './config';
import type { ParamDefinition, ParamValues } from './types';

function niceTitle(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Synthesizes interactive UI controls directly from a declarative FireConfig
 * when the script does not declare manual `config.params` (or opts into `autoControls: true`).
 */
export function deriveAutoParamDefinitions(cfg: ResolvedConfig): ParamDefinition[] {
  const defs: ParamDefinition[] = [];
  const currency = cfg.currency;

  // 1. Core FIRE assumptions
  defs.push(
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

  // 2. Declarative incomes
  for (const [id, inc] of Object.entries(cfg.incomes)) {
    const label = niceTitle(id);
    if (inc.schedule && inc.schedule.length > 0) {
      const last = inc.schedule[inc.schedule.length - 1];
      defs.push({
        id: `__auto.income.${id}.target`,
        type: 'currency',
        label: `${label} target`,
        default: last.amount,
        min: 0,
        max: Math.max(200000, Math.round(last.amount * 2.5)),
        step: 2500,
        currency: inc.currency,
        group: 'Income',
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

  // 3. Declarative life stages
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

  // 4. Declarative events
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

  // 5. AutoFire settings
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

  return defs;
}

/** Applies user overrides for `__auto.*` controls onto a freshly normalized ResolvedConfig. */
export function applyAutoParamOverrides(cfg: ResolvedConfig, values: ParamValues): void {
  if (typeof values['__auto.swr'] === 'number') cfg.swr = values['__auto.swr'];
  if (typeof values['__auto.inflationRate'] === 'number') {
    cfg.inflationRate = values['__auto.inflationRate'];
  }
  if (typeof values['__auto.retirementAge'] === 'number') {
    cfg.retirementAge = values['__auto.retirementAge'];
  }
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

  for (const [id, inc] of Object.entries(cfg.incomes)) {
    const targetVal = values[`__auto.income.${id}.target`];
    if (typeof targetVal === 'number' && inc.schedule && inc.schedule.length > 0) {
      inc.schedule = inc.schedule.map((kf, idx) =>
        idx === inc.schedule!.length - 1 ? { ...kf, amount: targetVal } : { ...kf },
      );
    }
    const amtVal = values[`__auto.income.${id}`];
    if (typeof amtVal === 'number') {
      inc.amount = amtVal;
    }
    const fromAgeVal = values[`__auto.income.${id}.fromAge`];
    if (typeof fromAgeVal === 'number') {
      inc.fromAge = fromAgeVal;
    }
  }

  cfg.stages = cfg.stages.map((stage) => {
    const next = { ...stage };
    const fromAgeVal = values[`__auto.stage.${stage.id}.fromAge`];
    if (typeof fromAgeVal === 'number') {
      next.fromAge = fromAgeVal;
    }
    if (next.expenses && typeof next.expenses === 'object') {
      const nextExp = { ...next.expenses };
      for (const bucket of Object.keys(nextExp)) {
        const expVal = values[`__auto.stage.${stage.id}.exp.${bucket}`];
        if (typeof expVal === 'number') {
          nextExp[bucket] = expVal;
        }
      }
      next.expenses = nextExp;
    }
    return next;
  });

  cfg.events = cfg.events.map((evt, idx) => {
    const key = evt.id ?? String(idx);
    const atAgeVal = values[`__auto.event.${key}.atAge`];
    if (typeof atAgeVal === 'number') {
      return { ...evt, atAge: atAgeVal };
    }
    return evt;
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
