import { describe, expect, it } from 'vitest';
import { compileScenario } from './compile';
import { runCompiledScenario, runScenario } from './runner';

function parseFirstLog(steps: { events: { message: string }[] }[], stepIndex: number): Record<string, unknown> {
  const event = steps[stepIndex]?.events.find((item) => item.message.startsWith('{'));
  if (!event) throw new Error(`No JSON log found on step ${stepIndex}`);
  return JSON.parse(event.message) as Record<string, unknown>;
}

describe('compounding and time steps', () => {
  it('compounds a liquid account at the deterministic expected annual real return', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 30,
        endAge: 33,
        startYear: 2026,
        accounts: [{ id: "taxable", balance: 100000 }],
        allocation: { equities: 1 },
        market: { equities: { expectedReturn: 0.10, volatility: 0.20 } },
        tax: { flatRate: 0 },
        seed: 7
      };
    `;
    const result = runScenario(source, { runs: 1 });
    expect(result.steps).toHaveLength(3);
    expect(result.steps[0].balances.taxable).toBeCloseTo(110_000, 6);
    expect(result.steps[1].balances.taxable).toBeCloseTo(121_000, 6);
    expect(result.steps[2].balances.taxable).toBeCloseTo(133_100, 6);
    expect(result.steps[2].totalNetWorth).toBeCloseTo(133_100, 6);
    expect(result.steps[0].age).toBe(30);
    expect(result.steps[0].marketReturn.equities).toBeCloseTo(0.1, 12);
    expect(result.steps[0].drawdown.equities).toBe(0);
  });

  it('runs monthly steps with prorated incomes, expenses, and annual-equivalent compounding', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 30,
        endAge: 31,
        stepSize: "month",
        accounts: [
          { id: "cash", balance: 0, cashEquivalent: true },
          { id: "taxable", balance: 100000 }
        ],
        cashAccount: "cash",
        allocation: { equities: 1 },
        market: {
          equities: { expectedReturn: 0.12, volatility: 0.2 },
          cash: { expectedReturn: 0, volatility: 0 }
        },
        tax: { flatRate: 0.2 },
        incomes: [{ id: "salary", amount: 12000 }],
        expenseBuckets: [{ id: "living", amount: 6000 }]
      };
    `;
    const result = runScenario(source, { runs: 1 });
    expect(result.steps).toHaveLength(12);
    expect(result.steps[0].month).toBe(1);
    expect(result.steps[11].month).toBe(12);
    expect(result.steps[0].incomeBySource.salary).toBeCloseTo(1000, 9);
    expect(result.steps[0].expensesByBucket.living).toBeCloseTo(500, 9);
    expect(result.steps[0].taxesPaid).toBeCloseTo(200, 9);
    // Each month: 1000 gross - 200 tax - 500 expense = 300 net cash.
    expect(result.steps[0].balances.cash).toBeCloseTo(300, 9);
    expect(result.steps[11].balances.cash).toBeCloseTo(3600, 9);
    expect(result.steps[11].balances.taxable).toBeCloseTo(100_000 * 1.12, 5);
    expect(result.steps[11].totalNetWorth).toBeCloseTo(100_000 * 1.12 + 3600, 5);
  });

  it('is deterministic for a given Monte Carlo seed and produces ordered percentile bands', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 30,
        endAge: 40,
        seed: 99,
        accounts: [{ id: "taxable", balance: 100000 }],
        allocation: { equities: 0.8, bonds: 0.2 },
        tax: { flatRate: 0 },
        expenseBuckets: [{ id: "living", amount: 2000 }]
      };
    `;
    const compiled = compileScenario(source);
    const first = runCompiledScenario(compiled, { runs: 25, seed: 1234 });
    const second = runCompiledScenario(compileScenario(source), { runs: 25, seed: 1234 });
    expect(first.monteCarlo).toBeDefined();
    expect(JSON.stringify(first.monteCarlo)).toBe(JSON.stringify(second.monteCarlo));
    expect(first.summary.totalRuns).toBe(25);
    expect(first.monteCarlo?.bands.length).toBe(10);
    for (const band of first.monteCarlo?.bands ?? []) {
      expect(band.p10).toBeLessThanOrEqual(band.p25);
      expect(band.p25).toBeLessThanOrEqual(band.p50);
      expect(band.p50).toBeLessThanOrEqual(band.p75);
      expect(band.p75).toBeLessThanOrEqual(band.p90);
    }
  });
});

describe('net worth separation', () => {
  it('distinguishes liquid net worth, total assets, and total debt using read-only sim snapshots', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 40,
        endAge: 42,
        accounts: [
          { id: "cash", balance: 100000, cashEquivalent: true },
          { id: "taxable", balance: 50000 }
        ],
        cashAccount: "cash",
        assets: [
          { id: "condo", value: 300000, appreciation: 0, liquid: false },
          { id: "brokerage", value: 20000, appreciation: 0, liquid: true }
        ],
        debts: [
          { id: "mortgage", principal: 80000, annualRate: 0, remainingYears: 10, paymentType: "deferred_zero_interest" },
          { id: "card", principal: 10000, annualRate: 0, remainingYears: 10, paymentType: "deferred_zero_interest", shortTerm: true }
        ],
        allocation: { equities: 1 },
        market: {
          equities: { expectedReturn: 0, volatility: 0 },
          cash: { expectedReturn: 0, volatility: 0 }
        },
        tax: { flatRate: 0 }
      };
      function onYearStart(sim, actions) {
        const snapshot = {
          liquid: sim.liquidNetWorth(),
          netWorth: sim.netWorth(),
          totalDebt: sim.totalDebt(),
          cash: sim.balance("cash"),
          taxable: sim.balance("taxable"),
          condo: sim.assetValue("condo"),
          brokerage: sim.assetValue("brokerage"),
          card: sim.debtBalance("card"),
          meta: sim.assetMeta("condo"),
          accountMeta: sim.accountMeta("taxable"),
          allBalances: sim.allBalances()
        };
        actions.log(JSON.stringify(snapshot));
      }
    `;
    const result = runScenario(source, { runs: 1 });
    const snapshot = parseFirstLog(result.steps, 0);
    expect(snapshot.liquid).toBe(160_000);
    expect(snapshot.netWorth).toBe(380_000);
    expect(snapshot.totalDebt).toBe(90_000);
    expect(snapshot.cash).toBe(100_000);
    expect(snapshot.taxable).toBe(50_000);
    expect(snapshot.condo).toBe(300_000);
    expect(snapshot.brokerage).toBe(20_000);
    expect(snapshot.card).toBe(10_000);
    expect(snapshot.meta).toEqual({
      liquid: false,
      currency: 'CAD',
      appreciation: 0,
      costBasis: 300_000,
    });
    expect(snapshot.accountMeta).toEqual({
      taxTreatment: 'taxable',
      accessibleAge: 0,
      currency: 'CAD',
    });

    const step = result.steps[0];
    expect(step.totalAssets).toBe(470_000);
    expect(step.totalDebt).toBe(90_000);
    expect(step.liquidNetWorth).toBe(160_000);
    expect(step.totalNetWorth).toBe(380_000);
    expect(step.assets).toEqual({ condo: 300_000, brokerage: 20_000 });
    expect(step.debts).toEqual({ mortgage: 80_000, card: 10_000 });
  });
});

describe('withdrawOrdered', () => {
  it('withdraws sequentially, grosses up the tax-deferred account, and funds settlement cash', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 60,
        endAge: 62,
        accounts: [
          { id: "cash", balance: 0, cashEquivalent: true },
          { id: "taxable", balance: 100000 },
          { id: "tfsa", balance: 50000, taxTreatment: "tax_free" },
          { id: "rrsp", balance: 100000, taxTreatment: "tax_deferred" }
        ],
        cashAccount: "cash",
        allocation: { equities: 1 },
        market: {
          equities: { expectedReturn: 0, volatility: 0 },
          cash: { expectedReturn: 0, volatility: 0 }
        },
        tax: { flatRate: 0.25 }
      };
      function onYearStart(sim, actions) {
        const result = actions.withdrawOrdered(["taxable", "tfsa", "rrsp"], 200000, {
          enforceAccessibleAge: true
        });
        actions.log(JSON.stringify(result));
      }
    `;
    const result = runScenario(source, { runs: 1 });
    const withdrawal = parseFirstLog(result.steps, 0) as {
      withdrawn: number;
      remaining: number;
      taxPaid: number;
      byAccount: Record<string, { gross: number; tax: number; net: number }>;
    };
    expect(withdrawal.remaining).toBeCloseTo(0, 9);
    expect(withdrawal.taxPaid).toBeCloseTo(16_666.6667, 3);
    expect(withdrawal.withdrawn).toBeCloseTo(216_666.6667, 3);
    expect(withdrawal.byAccount.taxable.gross).toBeCloseTo(100_000, 9);
    expect(withdrawal.byAccount.tfsa.gross).toBeCloseTo(50_000, 9);
    expect(withdrawal.byAccount.rrsp.gross).toBeCloseTo(66_666.6667, 3);
    expect(withdrawal.byAccount.rrsp.tax).toBeCloseTo(16_666.6667, 3);
    expect(withdrawal.byAccount.rrsp.net).toBeCloseTo(50_000, 6);

    const step = result.steps[0];
    expect(step.balances.taxable).toBeCloseTo(0, 9);
    expect(step.balances.tfsa).toBeCloseTo(0, 9);
    expect(step.balances.rrsp).toBeCloseTo(33_333.3333, 3);
    expect(step.balances.cash).toBeCloseTo(200_000, 6);
    expect(step.taxesPaid).toBeCloseTo(16_666.6667, 3);
    expect(step.portfolioWithdrawals).toBeCloseTo(200_000, 6);
    expect(step.totalNetWorth).toBeCloseTo(233_333.3333, 3);
  });

  it('respects accessibleAge unless it is explicitly disabled', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 59,
        endAge: 61,
        accounts: [
          { id: "cash", balance: 0, cashEquivalent: true },
          { id: "rrsp", balance: 100000, taxTreatment: "tax_deferred", accessibleAge: 60 }
        ],
        cashAccount: "cash",
        allocation: { equities: 1 },
        market: {
          equities: { expectedReturn: 0, volatility: 0 },
          cash: { expectedReturn: 0, volatility: 0 }
        },
        tax: { flatRate: 0.2 }
      };
      function onYearStart(sim, actions) {
        const blocked = actions.withdrawOrdered(["rrsp"], 10000, { enforceAccessibleAge: true });
        const forced = actions.withdrawOrdered(["rrsp"], 10000, { enforceAccessibleAge: false });
        actions.log(JSON.stringify({ blocked: blocked, forced: forced }));
      }
    `;
    const result = runScenario(source, { runs: 1 });
    const first = parseFirstLog(result.steps, 0) as {
      blocked: { remaining: number; withdrawn: number };
      forced: { remaining: number; withdrawn: number; taxPaid: number };
    };
    expect(first.blocked.remaining).toBe(10_000);
    expect(first.blocked.withdrawn).toBe(0);
    expect(first.forced.remaining).toBe(0);
    expect(first.forced.withdrawn).toBeCloseTo(12_500, 9);
    expect(first.forced.taxPaid).toBeCloseTo(2_500, 9);

    const second = parseFirstLog(result.steps, 1) as {
      blocked: { remaining: number; withdrawn: number; taxPaid: number };
    };
    expect(second.blocked.remaining).toBe(0);
    expect(second.blocked.withdrawn).toBeCloseTo(12_500, 9);
    expect(second.blocked.taxPaid).toBeCloseTo(2_500, 9);
  });
});

describe('nominal debt', () => {
  it('treats a nominal fixed-rate loan payment as fixed nominal cash and reports real debt', () => {
    const source = `
      /** @type {FireConfig} */
      const config = {
        startAge: 40,
        endAge: 42,
        inflationRate: 0.05,
        accounts: [{ id: "cash", balance: 100000, cashEquivalent: true }],
        cashAccount: "cash",
        allocation: { equities: 1 },
        market: {
          equities: { expectedReturn: 0, volatility: 0 },
          cash: { expectedReturn: 0, volatility: 0 }
        },
        tax: { flatRate: 0 },
        debts: [
          {
            id: "mortgage",
            principal: 100000,
            annualRate: 0,
            remainingYears: 2,
            currency: "CAD",
            nominal: true,
            paymentType: "amortizing"
          }
        ]
      };
    `;
    const result = runScenario(source, { runs: 1 });
    // 100,000 nominal at 0% over two years => 50,000 nominal per year.
    expect(result.steps[0].debtPayments).toBeCloseTo(50_000, 6);
    // Real value at end of year 1: 50,000 / 1.05.
    expect(result.steps[0].debts.mortgage).toBeCloseTo(50_000 / 1.05, 6);
    expect(result.steps[1].debtPayments).toBeCloseTo(50_000 / 1.05, 6);
    expect(result.steps[1].debts.mortgage).toBeCloseTo(0, 9);
    expect(result.summary.debtFreeAge).toBe(41);
    expect(result.steps[1].balances.cash).toBeCloseTo(100_000 - 50_000 - 50_000 / 1.05, 6);
  });
});
