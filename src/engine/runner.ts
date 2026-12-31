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
  MonteCarloBandPoint,
  MonteCarloSummary,
  ParamDefinition,
  ParamValues,
  ScriptErrorInfo,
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
  const endingNetWorths: number[] = [];
  let primary: RunOutcome | undefined;
  let primaryParamDefinitions: ParamDefinition[] = [];
  let primaryParamValues: ParamValues = {};
  let primaryCurrency = 'CAD';
  let successfulRuns = 0;

  for (let runIndex = 0; runIndex < runs; runIndex++) {
    let engine: FireEngine;
    try {
      engine = new FireEngine(compiled.config, {
        runIndex,
        totalRuns: runs,
        seed,
        isMonteCarlo,
        captureSteps: runIndex === 0,
        ...(options.params !== undefined ? { params: options.params } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ScriptCompileError({ name: 'ConfigError', message });
    }

    const outcome = engine.run(wrapped);
    if (runIndex === 0) {
      primary = outcome;
      primaryParamDefinitions = engine.paramDefinitions;
      primaryParamValues = { ...engine.paramValues };
      primaryCurrency = engine.cfg.currency;
    }
    if (!outcome.failed) successfulRuns++;
    yearPointSeries.push(outcome.yearPoints);
    endingNetWorths.push(outcome.summary.endingNetWorth);
  }

  if (!primary) throw new Error('Simulation produced no runs.');

  const successRate = successfulRuns / runs;
  const summary: SimulationSummary = {
    ...primary.summary,
    successRate,
    successfulRuns,
    totalRuns: runs,
  };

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
    const sortedEndings = [...endingNetWorths].sort((a, b) => a - b);
    monteCarlo = {
      runs,
      seed,
      bands,
      successRate,
      endingNetWorthP10: percentile(sortedEndings, 0.1),
      endingNetWorthP50: percentile(sortedEndings, 0.5),
      endingNetWorthP90: percentile(sortedEndings, 0.9),
    };
  }

  return {
    steps: primary.steps,
    summary,
    ...(monteCarlo ? { monteCarlo } : {}),
    paramDefinitions: primaryParamDefinitions,
    paramValues: primaryParamValues,
    currency: primaryCurrency,
  };
}

/** Compiles and runs a scenario script. Throws typed errors for the caller/worker. */
export function runScenario(source: string, options: SimulationRunOptions): SimulationResult {
  const compiled = compileScenario(source);
  return runCompiledScenario(compiled, options);
}
