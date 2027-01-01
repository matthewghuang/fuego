import { describe, expect, it } from 'vitest';
import { runScenario, runScenarioSensitivity } from '../engine/runner';
import { coastBaristaFullCode } from '../scripting/presets/coastBaristaFull';
import { mexicoPropertyCode } from '../scripting/presets/mexicoProperty';
import { buildScenarioInsights, extractTimelineMilestones } from './insights';
import { computeYearWaterfall, scaleStepForDisplay } from './money';
import { decodeSharedScenario, encodeSharedScenario } from './share';
import { DEFAULT_WIZARD_INPUTS, generateWizardScript } from './wizard';
describe('Studio UX Engine & Utilities', () => {
  it('captures deterministic, P10, P50, P90, and run0 representative paths in Monte Carlo mode', () => {
    const result = runScenario(coastBaristaFullCode, { runs: 25, seed: 42 });
    expect(result.monteCarlo).toBeDefined();
    const paths = result.monteCarlo?.representativePaths;
    expect(paths).toBeDefined();
    expect(paths?.deterministic?.steps.length).toBeGreaterThan(10);
    expect(paths?.p50?.steps.length).toBe(result.steps.length);
    expect(paths?.p10?.steps.length).toBe(result.steps.length);
    expect(paths?.p90?.steps.length).toBe(result.steps.length);
    expect(paths?.p10!.summary.endingNetWorth).toBeLessThanOrEqual(
      paths!.p50!.summary.endingNetWorth,
    );
    expect(paths?.p50!.summary.endingNetWorth).toBeLessThanOrEqual(
      paths!.p90!.summary.endingNetWorth,
    );
    expect(result.accountMeta).toBeDefined();
    expect(result.steps[0].inflationFactor).toBeGreaterThan(1);
  });

  it('sweeps active config.params and ranks sensitivity points', () => {
    const sweep = runScenarioSensitivity(mexicoPropertyCode, { seed: 42 });
    expect(sweep.points.length).toBeGreaterThan(0);
    expect(sweep.currency).toBe('CAD');
    // Points should be sorted descending by fireAgeSpread then endingNetWorthSpread
    for (let i = 1; i < sweep.points.length; i++) {
      const prev = sweep.points[i - 1];
      const curr = sweep.points[i];
      if (prev.fireAgeSpread === curr.fireAgeSpread) {
        expect(prev.endingNetWorthSpread).toBeGreaterThanOrEqual(curr.endingNetWorthSpread);
      } else {
        expect(prev.fireAgeSpread).toBeGreaterThanOrEqual(curr.fireAgeSpread);
      }
    }
  });

  it('computes exact year-over-year net worth waterfall bridge in real and nominal bases', () => {
    const result = runScenario(coastBaristaFullCode, { runs: 1, seed: 42 });
    const step0 = result.steps[0];
    const step1 = result.steps[1];

    const realBridge = computeYearWaterfall(step0, step1, 'real');
    expect(realBridge.startNetWorth).toBeCloseTo(step0.totalNetWorth, 6);
    expect(realBridge.endNetWorth).toBeCloseTo(step1.totalNetWorth, 6);
    expect(
      realBridge.startNetWorth + realBridge.netCashFlow + realBridge.investmentAndOther,
    ).toBeCloseTo(realBridge.endNetWorth, 4);

    const nomStep1 = scaleStepForDisplay(step1, 'nominal');
    expect(nomStep1.totalNetWorth).toBeGreaterThan(step1.totalNetWorth);
    const nomBridge = computeYearWaterfall(step0, step1, 'nominal');
    expect(nomBridge.endNetWorth).toBeCloseTo(nomStep1.totalNetWorth, 4);
  });

  it('round-trips shareable URL hashes with script, params, and runs', async () => {
    const hash = await encodeSharedScenario({
      v: 1,
      name: 'Test Scenario',
      code: 'const config = { startAge: 30, endAge: 40, startYear: 2026 };',
      params: { swr: 0.035, buyHome: true },
      runs: 100,
    });
    expect(hash.startsWith('#s=')).toBe(true);

    const decoded = await decodeSharedScenario(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Test Scenario');
    expect(decoded?.params).toEqual({ swr: 0.035, buyHome: true });
    expect(decoded?.runs).toBe(100);
    expect(decoded?.code).toContain('startAge: 30');
  });

  it('generates a valid, runnable script from Quick Start Wizard inputs', () => {
    const script = generateWizardScript({
      ...DEFAULT_WIZARD_INPUTS,
      includePartner: true,
      debtBalance: 25000,
      debtRatePct: 0,
    });
    const result = runScenario(script, { runs: 1, seed: 42 });
    expect(result.steps.length).toBeGreaterThan(40);
    expect(result.paramDefinitions.length).toBeGreaterThanOrEqual(6);
    expect(result.summary.endingNetWorth).toBeGreaterThan(0);
  });

  it('extracts milestones and synthesizes plain-English scenario insights', () => {
    const result = runScenario(coastBaristaFullCode, { runs: 25, seed: 42 });
    const p50 = result.monteCarlo!.representativePaths!.p50!;
    const milestones = extractTimelineMilestones(p50.steps);
    expect(milestones.length).toBeGreaterThanOrEqual(2);
    expect(milestones.some((m) => m.label.toLowerCase().includes('coast'))).toBe(true);

    const insights = buildScenarioInsights({
      steps: p50.steps,
      summary: p50.summary,
      monteCarlo: result.monteCarlo,
      currency: result.currency,
      basis: 'real',
    });
    expect(insights.length).toBeGreaterThanOrEqual(2);
    expect(insights.some((item) => item.id === 'mc-resilience')).toBe(true);
  });
});
