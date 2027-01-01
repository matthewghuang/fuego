import {
  ScriptCompileError,
  ScriptRuntimeError,
  compileScenario,
  wrapHooks,
  type CompiledScenario,
} from './compile';
import { FireEngine, type RunOutcome, type YearPoint } from './engine';
import { percentile } from './finance';
import type {
  AccountSummaryMeta,
  MonteCarloBandPoint,
  MonteCarloSummary,
  ParamDefinition,
  ParamValue,
  ParamValues,
  RepresentativePath,
  RepresentativePathKey,
  ScriptErrorInfo,
  SensitivityPoint,
  SensitivityResult,
  SimulationResult,
  SimulationRunOptions,
  SimulationSummary,
} from './types';

export function errorInfoFromUnknown(error: unknown): ScriptErrorInfo {
  if (error instanceof ScriptCompileError || error instanceof ScriptRuntimeError) {
    return error.info;
  }
  if (error instanceof Error) {
    return {
      name: error.name || 'Error',
      message: error.message || 'Unknown error.',
      ...(error.stack ? { stack: error.stack } : {}),
    };
  }
  return { name: 'Error', message: String(error) };
}

function createEngineOrThrow(
  compiled: CompiledScenario,
  options: {
    runIndex: number;
    totalRuns: number;
    seed: number;
    isMonteCarlo: boolean;
    captureSteps: boolean;
    params?: ParamValues;
  },
): FireEngine {
  try {
    return new FireEngine(compiled.config, {
      runIndex: options.runIndex,
      totalRuns: options.totalRuns,
      seed: options.seed,
      isMonteCarlo: options.isMonteCarlo,
      captureSteps: options.captureSteps,
      ...(options.params !== undefined ? { params: options.params } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ScriptCompileError({ name: 'ConfigError', message });
  }
}

function attachMonteCarloStats(
  summary: SimulationSummary,
  successRate: number,
  successfulRuns: number,
  totalRuns: number,
): SimulationSummary {
  return {
    ...summary,
    successRate,
    successfulRuns,
    totalRuns,
  };
}

/**
 * Runs an already-compiled scenario `runs` times. The script is evaluated once
 * and its hooks share top-level state across runs so onInit can reset variables
 * during Monte Carlo. Each engine instance still receives a fresh normalized
 * copy of the config.
 */
export function runCompiledScenario(
  compiled: CompiledScenario,
  options: SimulationRunOptions,
): SimulationResult {
  if (!Number.isInteger(options.runs) || options.runs < 1 || options.runs > 10_000) {
    throw new Error('runs must be an integer between 1 and 10000.');
  }
  const seedSource: unknown = options.seed ?? compiled.config.seed ?? 42;
  if (typeof seedSource !== 'number' || !Number.isFinite(seedSource)) {
    throw new Error('seed must be a finite number.');
  }
  const seed = Math.trunc(seedSource) >>> 0;
  const runs = options.runs;
  const isMonteCarlo = runs > 1;

  const wrapped = wrapHooks(compiled.hooks, compiled);
  const yearPointSeries: YearPoint[][] = [];
  const indexedEndings: Array<{ runIndex: number; endingNetWorth: number }> = [];
  let primary: RunOutcome | undefined;
  let primaryParamDefinitions: ParamDefinition[] = [];
  let primaryParamValues: ParamValues = {};
  let primaryCurrency = 'CAD';
  let primaryAccountMeta: Record<string, AccountSummaryMeta> = {};
  let successfulRuns = 0;

  for (let runIndex = 0; runIndex < runs; runIndex++) {
    const engine = createEngineOrThrow(compiled, {
      runIndex,
      totalRuns: runs,
      seed,
      isMonteCarlo,
      captureSteps: runIndex === 0,
      ...(options.params !== undefined ? { params: options.params } : {}),
    });

    const outcome = engine.run(wrapped);
    if (runIndex === 0) {
      primary = outcome;
      primaryParamDefinitions = engine.paramDefinitions;
      primaryParamValues = { ...engine.paramValues };
      primaryCurrency = engine.cfg.currency;
      primaryAccountMeta = engine.getAccountSummaryMeta();
    }
    if (!outcome.failed) successfulRuns++;
    yearPointSeries.push(outcome.yearPoints);
    indexedEndings.push({ runIndex, endingNetWorth: outcome.summary.endingNetWorth });
  }

  if (!primary) throw new Error('Simulation produced no runs.');

  const successRate = successfulRuns / runs;
  const summary = attachMonteCarloStats(primary.summary, successRate, successfulRuns, runs);

  let monteCarlo: MonteCarloSummary | undefined;
  if (isMonteCarlo) {
    const reference = yearPointSeries[0];
    const bands: MonteCarloBandPoint[] = reference.map((point, pointIndex) => {
      const values = yearPointSeries
        .map((series) => series[pointIndex]?.liquidNetWorth)
        .filter((value): value is number => value !== undefined)
        .sort((a, b) => a - b);
      return {
        year: point.year,
        age: point.age,
        p10: percentile(values, 0.1),
        p25: percentile(values, 0.25),
        p50: percentile(values, 0.5),
        p75: percentile(values, 0.75),
        p90: percentile(values, 0.9),
      };
    });

    const sortedIndexed = [...indexedEndings].sort((a, b) => a.endingNetWorth - b.endingNetWorth);
    const sortedEndings = sortedIndexed.map((entry) => entry.endingNetWorth);

    const pickIndex = (p: number) =>
      sortedIndexed[Math.min(sortedIndexed.length - 1, Math.max(0, Math.round((sortedIndexed.length - 1) * p)))].runIndex;

    const p10RunIndex = pickIndex(0.1);
    const p50RunIndex = pickIndex(0.5);
    const p90RunIndex = pickIndex(0.9);

    const runCaptured = (runIndex: number, mcFlag: boolean): RunOutcome => {
      if (mcFlag && runIndex === 0) return primary;
      const engine = createEngineOrThrow(compiled, {
        runIndex,
        totalRuns: mcFlag ? runs : 1,
        seed,
        isMonteCarlo: mcFlag,
        captureSteps: true,
        ...(options.params !== undefined ? { params: options.params } : {}),
      });
      return engine.run(wrapped);
    };

    const cachedOutcomes = new Map<string, RunOutcome>();
    const getOutcome = (runIndex: number, mcFlag: boolean): RunOutcome => {
      const cacheKey = `${mcFlag ? 'mc' : 'det'}:${runIndex}`;
      const existing = cachedOutcomes.get(cacheKey);
      if (existing) return existing;
      const outcome = runCaptured(runIndex, mcFlag);
      cachedOutcomes.set(cacheKey, outcome);
      return outcome;
    };

    const buildPath = (
      key: RepresentativePathKey,
      label: string,
      runIndex: number | null,
      outcome: RunOutcome,
    ): RepresentativePath => ({
      key,
      label,
      runIndex,
      steps: outcome.steps,
      summary: attachMonteCarloStats(outcome.summary, successRate, successfulRuns, runs),
    });

    const detOutcome = getOutcome(0, false);
    const p50Outcome = getOutcome(p50RunIndex, true);
    const p10Outcome = getOutcome(p10RunIndex, true);
    const p90Outcome = getOutcome(p90RunIndex, true);

    monteCarlo = {
      runs,
      seed,
      bands,
      successRate,
      endingNetWorthP10: percentile(sortedEndings, 0.1),
      endingNetWorthP50: percentile(sortedEndings, 0.5),
      endingNetWorthP90: percentile(sortedEndings, 0.9),
      representativePaths: {
        deterministic: buildPath('deterministic', 'Deterministic', null, detOutcome),
        p50: buildPath('p50', 'P50 Median', p50RunIndex, p50Outcome),
        p10: buildPath('p10', 'P10 Unlucky', p10RunIndex, p10Outcome),
        p90: buildPath('p90', 'P90 Lucky', p90RunIndex, p90Outcome),
        run0: buildPath('run0', 'Run #0', 0, primary),
      },
    };
  }

  return {
    steps: primary.steps,
    summary,
    ...(monteCarlo ? { monteCarlo } : {}),
    paramDefinitions: primaryParamDefinitions,
    paramValues: primaryParamValues,
    currency: primaryCurrency,
    accountMeta: primaryAccountMeta,
  };
}
/** Compiles and runs a scenario script. Throws typed errors for the caller/worker. */
export function runScenario(code: string, options: SimulationRunOptions): SimulationResult {
  const compiled = compileScenario(code);
  return runCompiledScenario(compiled, options);
}

// ---------------------------------------------------------------------------
// One-at-a-time Sensitivity Sweep (Tornado analysis)
// ---------------------------------------------------------------------------

function effectiveFireAge(outcome: RunOutcome): number | null {
  if (outcome.summary.fireAges.full !== null) return outcome.summary.fireAges.full;
  const retiredStep = outcome.steps.find((step) => step.phase === 'retired');
  if (retiredStep) return retiredStep.age;
  return null;
}

function isParamActive(def: ParamDefinition, values: ParamValues): boolean {
  if (!def.showIf) return true;
  return Object.entries(def.showIf).every(([key, expected]) => values[key] === expected);
}

function formatSweepValue(def: ParamDefinition, value: ParamValue): string {
  if (def.type === 'toggle') return value ? 'On' : 'Off';
  if (def.type === 'select') {
    const match = def.options?.find((opt) => opt.value === value);
    return match ? match.label : String(value);
  }
  if (typeof value === 'number') {
    if (def.type === 'percent') return `${(value * 100).toFixed(1)}%`;
    if (def.type === 'currency') {
      const abs = Math.abs(value);
      const compact =
        abs >= 1_000_000
          ? `${(value / 1_000_000).toFixed(1)}M`
          : abs >= 1_000
            ? `${Math.round(value / 1_000)}k`
            : String(Math.round(value));
      return `$${compact}`;
    }
    return `${Number(value.toFixed(2))}${def.unit ? ` ${def.unit}` : ''}`;
  }
  return String(value);
}

function numericSweepPair(def: ParamDefinition, base: number): [number, number] | null {
  if (def.min !== undefined && def.max !== undefined && def.max > def.min) {
    return [def.min, def.max];
  }
  const delta = Math.abs(base) > 1e-6 ? Math.abs(base) * 0.25 : def.step ?? 1;
  const low = def.min !== undefined ? Math.max(def.min, base - delta) : base - delta;
  const high = def.max !== undefined ? Math.min(def.max, base + delta) : base + delta;
  if (Math.abs(high - low) < 1e-9) return null;
  return [low, high];
}

export function runCompiledSensitivity(
  compiled: CompiledScenario,
  options: { seed?: number; params?: ParamValues } = {},
): SensitivityResult {
  const startedAt = performance.now();
  const seedSource: unknown = options.seed ?? compiled.config.seed ?? 42;
  const seed = typeof seedSource === 'number' && Number.isFinite(seedSource) ? Math.trunc(seedSource) >>> 0 : 42;
  const wrapped = wrapHooks(compiled.hooks, compiled);

  const runDet = (params?: ParamValues): { engine: FireEngine; outcome: RunOutcome } => {
    const engine = createEngineOrThrow(compiled, {
      runIndex: 0,
      totalRuns: 1,
      seed,
      isMonteCarlo: false,
      captureSteps: true,
      ...(params !== undefined ? { params } : {}),
    });
    return { engine, outcome: engine.run(wrapped) };
  };

  const base = runDet(options.params);
  const baseParams = { ...base.engine.paramValues };
  const defs = base.engine.paramDefinitions;
  const baseFireAge = effectiveFireAge(base.outcome);
  const baseEndingNetWorth = base.outcome.summary.endingNetWorth;
  const currency = base.engine.cfg.currency;

  const points: SensitivityPoint[] = [];

  for (const def of defs) {
    if (def.type === 'text') continue;
    if (!isParamActive(def, baseParams)) continue;
    const baseValue = baseParams[def.id];
    if (baseValue === undefined) continue;

    let lowValue: ParamValue;
    let highValue: ParamValue;

    if (def.type === 'toggle') {
      lowValue = false;
      highValue = true;
    } else if (def.type === 'select') {
      const opts = def.options ?? [];
      if (opts.length < 2) continue;
      // Evaluate every option and pick the min/max ending net worth pair.
      const evaluated = opts.map((opt) => {
        const res = runDet({ ...baseParams, [def.id]: opt.value });
        return {
          value: opt.value,
          fireAge: effectiveFireAge(res.outcome),
          endingNetWorth: res.outcome.summary.endingNetWorth,
        };
      });
      evaluated.sort((a, b) => a.endingNetWorth - b.endingNetWorth);
      const lowItem = evaluated[0];
      const highItem = evaluated[evaluated.length - 1];
      const fireAgeSpread =
        lowItem.fireAge !== null && highItem.fireAge !== null
          ? Math.abs(highItem.fireAge - lowItem.fireAge)
          : 0;
      const endingNetWorthSpread = Math.abs(highItem.endingNetWorth - lowItem.endingNetWorth);
      points.push({
        paramId: def.id,
        label: def.label,
        ...(def.group ? { group: def.group } : {}),
        type: def.type,
        baseValue,
        lowValue: lowItem.value,
        highValue: highItem.value,
        lowLabel: formatSweepValue(def, lowItem.value),
        highLabel: formatSweepValue(def, highItem.value),
        lowFireAge: lowItem.fireAge,
        baseFireAge,
        highFireAge: highItem.fireAge,
        lowEndingNetWorth: lowItem.endingNetWorth,
        baseEndingNetWorth,
        highEndingNetWorth: highItem.endingNetWorth,
        fireAgeSpread,
        endingNetWorthSpread,
      });
      continue;
    } else {
      if (typeof baseValue !== 'number') continue;
      const pair = numericSweepPair(def, baseValue);
      if (!pair) continue;
      [lowValue, highValue] = pair;
    }

    const lowRun = runDet({ ...baseParams, [def.id]: lowValue });
    const highRun = runDet({ ...baseParams, [def.id]: highValue });
    const lowFireAge = effectiveFireAge(lowRun.outcome);
    const highFireAge = effectiveFireAge(highRun.outcome);
    const lowEndingNetWorth = lowRun.outcome.summary.endingNetWorth;
    const highEndingNetWorth = highRun.outcome.summary.endingNetWorth;
    const fireAgeSpread =
      lowFireAge !== null && highFireAge !== null ? Math.abs(highFireAge - lowFireAge) : 0;
    const endingNetWorthSpread = Math.abs(highEndingNetWorth - lowEndingNetWorth);

    points.push({
      paramId: def.id,
      label: def.label,
      ...(def.group ? { group: def.group } : {}),
      type: def.type,
      baseValue,
      lowValue,
      highValue,
      lowLabel: formatSweepValue(def, lowValue),
      highLabel: formatSweepValue(def, highValue),
      lowFireAge,
      baseFireAge,
      highFireAge,
      lowEndingNetWorth,
      baseEndingNetWorth,
      highEndingNetWorth,
      fireAgeSpread,
      endingNetWorthSpread,
    });
  }

  points.sort((a, b) => {
    if (b.fireAgeSpread !== a.fireAgeSpread) return b.fireAgeSpread - a.fireAgeSpread;
    return b.endingNetWorthSpread - a.endingNetWorthSpread;
  });

  return {
    baseFireAge,
    baseEndingNetWorth,
    currency,
    points,
    elapsedMs: performance.now() - startedAt,
  };
}

export function runScenarioSensitivity(
  code: string,
  options: { seed?: number; params?: ParamValues } = {},
): SensitivityResult {
  const compiled = compileScenario(code);
  return runCompiledSensitivity(compiled, options);
}
