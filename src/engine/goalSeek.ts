import { compileScenario } from './compile';
import { runCompiledScenario } from './runner';
import type { ParamDefinition, ParamValues, SimulationResult } from './types';

export interface GoalSeekSuggestion {
  paramId: string;
  label: string;
  group?: string;
  type: ParamDefinition['type'];
  currentValue: number;
  suggestedValue: number;
  resultingFireAge: number;
  feasible: boolean;
}

export interface GoalSeekResult {
  targetFireAge: number;
  currentFireAge: number | null;
  suggestions: GoalSeekSuggestion[];
  elapsedMs: number;
}

function getEffectiveFireAge(res: SimulationResult): number | null {
  if (res.summary.fireAges.full !== null) return res.summary.fireAges.full;
  const retiredStep = res.steps.find((s) => s.phase === 'retired');
  return retiredStep ? retiredStep.age : null;
}

function isParamActive(def: ParamDefinition, values: ParamValues): boolean {
  if (!def.showIf) return true;
  return Object.entries(def.showIf).every(([k, expected]) => values[k] === expected);
}

function roundToStep(val: number, step?: number): number {
  if (!step || step <= 0) return Math.round(val * 1000) / 1000;
  return Math.round(val / step) * step;
}

export function solveGoalSeek(
  code: string,
  baseParams: ParamValues,
  targetFireAge: number,
  seed: number = 42,
): GoalSeekResult {
  const start = performance.now();
  const compiled = compileScenario(code);
  const baseRes = runCompiledScenario(compiled, { runs: 1, seed, params: baseParams });
  const currentFireAge = getEffectiveFireAge(baseRes);

  const evalAge = (paramId: string, value: number): number | null => {
    const res = runCompiledScenario(compiled, {
      runs: 1,
      seed,
      params: { ...baseParams, [paramId]: value },
    });
    return getEffectiveFireAge(res);
  };

  const candidates = baseRes.paramDefinitions
    .filter(
      (def) =>
        (def.type === 'currency' ||
          def.type === 'percent' ||
          def.type === 'number' ||
          def.type === 'slider') &&
        isParamActive(def, baseRes.paramValues),
    )
    .slice(0, 8);

  const suggestions: GoalSeekSuggestion[] = [];

  for (const def of candidates) {
    const curr = Number(baseRes.paramValues[def.id] ?? def.default);
    if (!Number.isFinite(curr)) continue;

    const minBound = def.min ?? (def.type === 'percent' ? 0.01 : Math.max(0, curr * 0.25));
    const maxBound = def.max ?? (def.type === 'percent' ? Math.min(0.95, curr * 2.5) : Math.max(curr * 2.5, curr + 100000));
    if (maxBound <= minBound) continue;

    const ageAtMin = evalAge(def.id, minBound);
    const ageAtMax = evalAge(def.id, maxBound);

    const minHits = ageAtMin !== null && ageAtMin <= targetFireAge;
    const maxHits = ageAtMax !== null && ageAtMax <= targetFireAge;

    if (!minHits && !maxHits) continue;

    // Determine which direction improves (lowers) FIRE age toward target
    // If current is already <= target, we might still offer relaxing, or skip if identical
    let goodBound: number;
    let badBound: number;
    if (minHits && maxHits) {
      // Both hit; pick the one closer to current
      goodBound = Math.abs(minBound - curr) <= Math.abs(maxBound - curr) ? minBound : maxBound;
      badBound = curr;
    } else if (minHits) {
      goodBound = minBound;
      badBound = curr;
    } else {
      goodBound = maxBound;
      badBound = curr;
    }

    let bestVal = goodBound;
    let bestAge = goodBound === minBound ? ageAtMin! : ageAtMax!;

    let lo = badBound;
    let hi = goodBound;
    for (let iter = 0; iter < 9; iter += 1) {
      const mid = roundToStep((lo + hi) / 2, def.step);
      if (Math.abs(mid - lo) < 1e-6 || Math.abs(mid - hi) < 1e-6) break;
      const midAge = evalAge(def.id, mid);
      if (midAge !== null && midAge <= targetFireAge) {
        bestVal = mid;
        bestAge = midAge;
        hi = mid;
      } else {
        lo = mid;
      }
    }

    if (Math.abs(bestVal - curr) < (def.step ?? 1e-4) * 0.5) continue;

    suggestions.push({
      paramId: def.id,
      label: def.label,
      ...(def.group ? { group: def.group } : {}),
      type: def.type,
      currentValue: curr,
      suggestedValue: bestVal,
      resultingFireAge: bestAge,
      feasible: true,
    });
  }

  suggestions.sort(
    (a, b) =>
      Math.abs((a.suggestedValue - a.currentValue) / Math.max(1e-6, Math.abs(a.currentValue))) -
      Math.abs((b.suggestedValue - b.currentValue) / Math.max(1e-6, Math.abs(b.currentValue))),
  );

  return {
    targetFireAge,
    currentFireAge,
    suggestions: suggestions.slice(0, 6),
    elapsedMs: Math.round(performance.now() - start),
  };
}
