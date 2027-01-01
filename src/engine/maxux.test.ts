import { describe, expect, it } from 'vitest';
import { buildGhostHintDecorations } from '../lib/inlayHints';
import { extractAgeRangeFromLine } from '../scripting/codeActions';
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

  it('supports declarative config.incomes (schedule/fromAge/growth) and sim.stageFireTarget()', () => {
    const script = `
      const config = {
        startAge: 22, endAge: 88, startYear: 2027, currency: 'CAD', swr: 0.04,
        tax: { preset: 'CA', filers: 1 },
        accounts: [
          { id: 'cash', balance: 10000, cashEquivalent: true },
          { id: 'tfsa', balance: 25000, taxTreatment: 'tax_free' }
        ],
        incomes: [
          { id: 'my_income', schedule: [{ year: 2027, amount: 20000 }, { year: 2028, amount: 60000 }, { year: 2032, amount: 100000, growthAfter: 0.01 }] },
          { id: 'partner', amount: 80000, fromAge: 28, growth: 0.01 }
        ],
        expenseBuckets: [{ id: 'rent', amount: 12000 }, { id: 'living', amount: 15000 }],
        stages: [
          { id: 'family', fromAge: 32, toAge: 52, expenses: { rent: 36000, living: 44000 } },
          { id: 'empty', fromAge: 52, expenses: { rent: 10000, living: 40000 } }
        ]
      };
      function onYearStart(sim, actions) {
        const target = sim.stageFireTarget({ taxMargin: 0.08 });
        actions.once('retire', sim.year >= 2028 && sim.netLiquidWorth() >= target, () => actions.retire());
      }
      function onYearEnd(sim, actions) {
        if (sim.phase() !== 'retired') actions.sweepSurplus('cash', 10000, ['tfsa']);
      }
    `;
    const res = runScenario(script, { runs: 1, seed: 42 });
    expect(Math.round(res.steps[0].activeIncome)).toBe(20000);
    expect(Math.round(res.steps[1].activeIncome)).toBe(60000);
    // At age 28 (index 6), partner income joins
    expect(res.steps[6].incomeBySource.partner).toBeCloseTo(80000, 0);
    // Retired automatically via stageFireTarget
    expect(res.steps.some((s) => s.phase === 'retired')).toBe(true);
  });

  it('extractAgeRangeFromLine parses stage, event, and conditional age expressions', () => {
    expect(extractAgeRangeFromLine('{ id: "family", fromAge: 32, toAge: 52 }')).toEqual({ fromAge: 32, toAge: 52 });
    expect(extractAgeRangeFromLine('{ id: "inherit", atAge: 52 }')).toEqual({ fromAge: 52, toAge: 52 });
    expect(extractAgeRangeFromLine('if (sim.age >= 28 && sim.age < 32)')).toEqual({ fromAge: 28, toAge: 32 });
    expect(extractAgeRangeFromLine('const x = 42;')).toBeNull();
  });

  it('runs a zero-hook 4-member household scenario with config.autoFire and debt annualPayment', () => {
    const script = `
      const config = {
        startAge: 23, endAge: 88, startYear: 2027, currency: "CAD", swr: 0.0375,
        tax: { preset: "CA", filers: 1 },
        accounts: [
          { id: "chequing", balance: 6607, cashEquivalent: true }, { id: "cash", balance: 1200, cashEquivalent: true },
          { id: "tfsa", balance: 23450, taxTreatment: "tax_free", accessibleAge: 18 },
          { id: "rrsp", balance: 0, taxTreatment: "tax_deferred" }, { id: "taxable", balance: 0 }
        ],
        incomes: [
          { id: "my_income", schedule: [{ year: 2027, amount: 20000 }, { year: 2028, amount: 60000, growthAfter: 0.005 }, { year: 2032, amount: 100000, growthAfter: 0.005 }] },
          { id: "partner_income", amount: 80000, fromAge: 28, growth: 0.01 }
        ],
        expenseBuckets: [{ id: "rent", amount: 730 * 12 }, { id: "living", amount: 12000 }],
        debts: [{ id: "student-loan", principal: 40654.44, annualRate: 0, remainingYears: 16, paymentType: "deferred_zero_interest", nominal: true, annualPayment: 2804, startYear: 2028 }],
        cashAccount: "chequing", withdrawalOrder: ["taxable", "rrsp", "tfsa", "cash"],
        stages: [
          { id: "solo", fromAge: 23, toAge: 28, milestone: "Graduated", expenses: { rent: 730 * 12, living: 15000 } },
          { id: "married", fromAge: 28, toAge: 32, expenses: { rent: 2400 * 12, living: 24000 } },
          { id: "family", fromAge: 32, toAge: 52, milestone: "Kids arrive", expenses: { rent: 3500 * 12, living: 23000, kids: 15000 } },
          { id: "emptyNest", fromAge: 52, expenses: { living: 45000, home_upkeep: 10000 } }
        ],
        events: [
          { id: "combine", atAge: 28, milestone: "Combined finances", run: (sim, actions) => actions.setTaxFilers(2) },
          { id: "inherit", atAge: 52, milestone: "Inherited home", run: (sim, actions) => actions.addAsset("inherited-home", 1000000, 0.015, { liquid: false }) }
        ],
        autoFire: {
          buffer: 12000,
          taxMargin: 0.08,
          minRetireYear: 2028,
          retiredAllocation: { equities: 0.75, bonds: 0.25 },
          sweep: (sim) => [
            { account: "tfsa", maxAnnual: sim.age >= 28 ? 14000 : 7000 },
            { account: "rrsp", maxAnnual: sim.year >= 2028 ? Math.min(sim.age >= 28 ? 63120 : 31560, sim.income() * 0.18) : 0 },
            { account: "taxable" }
          ]
        }
      };
    `;
    const res = runScenario(script, { runs: 1, seed: 42 });
    expect(res.steps.some((s) => s.phase === 'retired')).toBe(true);
    expect(res.summary.debtFreeAge).toBe(38);
    expect(res.steps.some((s) => s.milestones.some((m) => m.label === 'Full FIRE'))).toBe(true);
    expect(res.steps.some((s) => s.milestones.some((m) => m.label === 'Loans paid off'))).toBe(true);
    // Automatically synthesized Controls from declarative config!
    expect(res.paramDefinitions.some((d) => d.id === '__auto.swr')).toBe(true);
    expect(res.paramDefinitions.some((d) => d.id === '__auto.stage.family.fromAge')).toBe(true);
    expect(res.paramDefinitions.some((d) => d.id === '__auto.event.inherit.atAge')).toBe(true);
    // Overriding an auto-generated control updates the simulation dynamically
    const resEarlier = runScenario(script, {
      runs: 1,
      seed: 42,
      params: { '__auto.swr': 0.05 },
    });
    expect(resEarlier.summary.fireAges.full!).toBeLessThanOrEqual(res.summary.fireAges.full!);
  });
});
