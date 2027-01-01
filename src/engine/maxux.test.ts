import { describe, expect, it } from 'vitest';
import { buildGhostHintDecorations } from '../lib/inlayHints';
import { lintFireScript } from '../scripting/linter';
import { coastBaristaFullCode } from '../scripting/presets/coastBaristaFull';
import { solveGoalSeek } from './goalSeek';
import { runScenario } from './runner';

describe('100x/1000x Scripting API & MAX UX', () => {
  it('supports sim.params, 3rd hook arg, actions.once, sweepSurplus with carryforward, setIncomeSchedule, and retire', () => {
    const script = `
      const config = {
        startAge: 25,
        endAge: 45,
        startYear: 2027,
        currency: 'CAD',
        inflationRate: 0.02,
        swr: 0.04,
        tax: { preset: 'CA', filers: 1 },
        accounts: [
          { id: 'cash', balance: 10000, cashEquivalent: true },
          { id: 'tfsa', balance: 0, taxTreatment: 'tax_free' },
          { id: 'taxable', balance: 0, taxTreatment: 'taxable' }
        ],
        expenseBuckets: [{ id: 'living', amount: 30000 }],
        params: [
          { id: 'buffer', type: 'currency', label: 'Buffer', default: 10000 },
          { id: 'raise', type: 'percent', label: 'Raise', default: 0.02 }
        ]
      };

      function onYearStart(sim, actions, params) {
        actions.setIncomeSchedule('salary', [
          { year: 2027, amount: 60000 },
          { year: 2029, amount: 90000, growthAfter: params.raise }
        ]);
        actions.once('marry', sim.age >= 28, () => {
          actions.setTaxFilers(2);
          actions.markMilestone('Married');
        });
        actions.once('retire', sim.netLiquidWorth() >= 600000, () => {
          actions.retire({ allocation: { equities: 0.7, bonds: 0.3 } });
        });
      }

      function onYearEnd(sim, actions, params) {
        if (sim.phase() === 'retired') return;
        actions.sweepSurplus('cash', params.buffer, [
          { account: 'tfsa', maxAnnual: 7000, carryforwardKey: 'tfsa_room' },
          { account: 'taxable' }
        ]);
      }
    `;

    const res = runScenario(script, { runs: 1, seed: 42 });
    expect(res.steps.length).toBeGreaterThan(15);
    expect(res.steps.some((s) => s.milestones.some((m) => m.label === 'Married'))).toBe(true);
    // Salary schedule ramped from 60k in 2027 to 90k in 2029
    expect(Math.round(res.steps[0].activeIncome)).toBe(60000);
    expect(Math.round(res.steps[2].activeIncome)).toBe(90000);
    // TFSA received contributions via sweepSurplus
    expect(res.steps[3].balances.tfsa).toBeGreaterThan(0);
  });

  it('supports declarative config.stages, config.events, bridgeFireNumber, and guardrailMultiplier', () => {
    const script = `
      const config = {
        startAge: 30,
        endAge: 40,
        startYear: 2027,
        currency: 'CAD',
        accounts: [{ id: 'cash', balance: 500000, cashEquivalent: true }],
        expenseBuckets: [{ id: 'base', amount: 30000 }],
        stages: [
          {
            id: 'kids',
            fromAge: 32,
            toAge: 35,
            milestone: 'Kids Stage',
            expenses: { kids: 15000 }
          }
        ],
        events: [
          {
            id: 'windfall',
            atAge: 34,
            milestone: 'Windfall',
            run: (sim, actions) => {
              actions.contribute('cash', 50000);
            }
          }
        ]
      };

      function onYearStart(sim, actions) {
        const g = sim.guardrailMultiplier({ trigger: -0.15, recover: -0.05, cut: 0.1 });
        expectMultiplier = g;
        const bridge = sim.bridgeFireNumber(30000, 0.04, [45000, 45000]);
        if (bridge < 750000) throw new Error('Expected bridge >= base');
      }
      let expectMultiplier = 1;
    `;

    const res = runScenario(script, { runs: 1, seed: 42 });
    const age32 = res.steps.find((s) => Math.round(s.age) === 32)!;
    const age35 = res.steps.find((s) => Math.round(s.age) === 35)!;
    expect(age32.expensesByBucket.kids).toBe(15000);
    // Stage cleaned up automatically at age 35
    expect(age35.expensesByBucket.kids).toBeUndefined();
    expect(res.steps.some((s) => s.milestones.some((m) => m.label === 'Windfall'))).toBe(true);
  });

  it('lintFireScript detects un-reset Monte Carlo let variables and unused params', () => {
    const buggy = `
      const config = {
        startAge: 30,
        endAge: 40,
        accounts: [{ id: 'cash', balance: 1000 }],
        params: [{ id: 'unusedParam', type: 'number', label: 'Unused', default: 5 }]
      };
      let retired = false;
      function onYearStart(sim, actions) {
        if (!retired && sim.age >= 35) retired = true;
      }
    `;
    const issues = lintFireScript(buggy);
    expect(issues.some((i) => i.id === 'mc-leak-retired')).toBe(true);
    expect(issues.some((i) => i.id === 'unused-param-unusedParam')).toBe(true);
  });

  it('buildGhostHintDecorations produces live inline readouts for scrubbed step', () => {
    const res = runScenario(coastBaristaFullCode, { runs: 1, seed: 42 });
    const hints = buildGhostHintDecorations(
      coastBaristaFullCode,
      res.steps[5],
      res.currency,
      res.paramValues,
    );
    expect(hints.length).toBeGreaterThan(0);
    expect(hints[0].text).toContain(`@ age ${Math.round(res.steps[5].age)}`);
  });

  it('solveGoalSeek finds parameter adjustments to retire earlier', () => {
    const res = runScenario(coastBaristaFullCode, { runs: 1, seed: 42 });
    const baseFireAge = res.summary.fireAges.full!;
    const goal = solveGoalSeek(coastBaristaFullCode, res.paramValues, Math.max(30, baseFireAge - 2), 42);
    expect(goal.suggestions.length).toBeGreaterThan(0);
    expect(goal.suggestions[0].resultingFireAge).toBeLessThanOrEqual(Math.max(30, baseFireAge - 2));
  });
});
