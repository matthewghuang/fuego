import { describe, expect, it } from 'vitest';
import { runScenario } from '../engine/runner';
import { exportStepsToCsv } from './csv';
import { createScenarioBundle, hashCode, parseScenarioBundle } from './storage';

const source = `
  /** @type {FireConfig} */
  const config = {
    startAge: 30,
    endAge: 32,
    accounts: [
      { id: "cash", balance: 10000, cashEquivalent: true },
      { id: "taxable", balance: 50000 }
    ],
    cashAccount: "cash",
    allocation: { equities: 1 },
    market: {
      equities: { expectedReturn: 0.06, volatility: 0.1 },
      cash: { expectedReturn: 0, volatility: 0 }
    },
    tax: { flatRate: 0.2 },
    incomes: [{ id: "salary", amount: 60000 }],
    expenseBuckets: [{ id: "living", amount: 30000 }],
    params: [{ id: "note", type: "text", label: "Note", default: "hello" }]
  };
`;

describe('CSV time-series export', () => {
  it('flattens dynamic accounts, income, expense, market, drawdown, and fx columns', () => {
    const result = runScenario(source, { runs: 1, params: { note: 'x' } });
    const csv = exportStepsToCsv(result.steps);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(
      'year,month,age,phase,account_cash,account_taxable,liquidNetWorth,totalAssets,totalDebt,totalNetWorth',
    );
    expect(lines[0]).toContain('income_salary');
    expect(lines[0]).toContain('expense_living');
    expect(lines[0]).toContain('taxesPaid,debtPayments,portfolioWithdrawals');
    expect(lines[0]).toContain('marketReturn_equities');
    expect(lines[0]).toContain('drawdown_equities');
    expect(lines[0]).toContain('fx_CAD');
    const first = lines[1].split(',');
    const header = lines[0].split(',');
    const get = (column: string) => first[header.indexOf(column)];
    expect(get('year')).toBe('2026');
    expect(get('age')).toBe('30');
    expect(get('phase')).toBe('accumulating');
    expect(Number(get('income_salary'))).toBeCloseTo(60000, 6);
    expect(Number(get('expense_living'))).toBeCloseTo(30000, 6);
    expect(Number(get('taxesPaid'))).toBeCloseTo(12000, 6);
    // 60,000 gross - 12,000 tax - 30,000 expense = 18,000 net cash before investing.
    expect(Number(get('account_cash'))).toBeCloseTo(28000, 6);
    expect(exportStepsToCsv([])).toBe('');
  });
});

describe('scenario bundle export/import', () => {
  it('round-trips code, parameter values, and editor settings', () => {
    const bundle = createScenarioBundle({
      name: 'My Plan',
      code: source,
      params: { note: 'from bundle', count: 42 },
      settings: { theme: 'light', fontSize: 15 },
    });
    expect(bundle.app).toBe('fuego');
    expect(bundle.params).toEqual({ note: 'from bundle', count: 42 });
    expect(bundle.settings).toEqual({ theme: 'light', fontSize: 15 });
    const parsed = parseScenarioBundle(JSON.stringify(bundle));
    expect(parsed?.code).toBe(source);
    expect(parsed?.name).toBe('My Plan');
    expect(parsed?.params).toEqual({ note: 'from bundle', count: 42 });
    expect(parsed?.settings).toEqual({ theme: 'light', fontSize: 15 });
  });

  it('rejects JSON that is not a scenario bundle and hashes script identity stably', () => {
    expect(parseScenarioBundle('{"hello":"world"}')).toBeNull();
    expect(parseScenarioBundle('not json')).toBeNull();
    expect(parseScenarioBundle('{"code":"const config = {};"}')?.code).toBe('const config = {};');
    expect(hashCode('const config = {};')).toBe(hashCode('const config = {};'));
    expect(hashCode('a')).not.toBe(hashCode('b'));
  });
});
