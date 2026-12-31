import type { SimStep } from '../engine/types';

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function collectKeys(steps: SimStep[], pick: (step: SimStep) => Record<string, number>): string[] {
  const keys = new Set<string>();
  for (const step of steps) {
    for (const key of Object.keys(pick(step))) keys.add(key);
  }
  return [...keys];
}

/** Serializes the primary time series to a flat CSV with dynamic account/asset/bucket columns. */
export function exportStepsToCsv(steps: SimStep[]): string {
  if (steps.length === 0) return '';
  const accounts = collectKeys(steps, (step) => step.balances);
  const assets = collectKeys(steps, (step) => step.assets);
  const debts = collectKeys(steps, (step) => step.debts);
  const incomes = collectKeys(steps, (step) => step.incomeBySource);
  const expenses = collectKeys(steps, (step) => step.expensesByBucket);
  const returns = collectKeys(steps, (step) => step.marketReturn);
  const drawdowns = collectKeys(steps, (step) => step.drawdown);
  const fx = collectKeys(steps, (step) => step.fxRates);

  const header = [
    'year',
    'month',
    'age',
    'phase',
    ...accounts.map((id) => `account_${id}`),
    ...assets.map((id) => `asset_${id}`),
    ...debts.map((id) => `debt_${id}`),
    'liquidNetWorth',
    'totalAssets',
    'totalDebt',
    'totalNetWorth',
    ...incomes.map((id) => `income_${id}`),
    ...expenses.map((id) => `expense_${id}`),
    'taxesPaid',
    'debtPayments',
    'portfolioWithdrawals',
    ...returns.map((id) => `marketReturn_${id}`),
    ...drawdowns.map((id) => `drawdown_${id}`),
    ...fx.map((code) => `fx_${code}`),
  ];

  const lines = [header.map(csvCell).join(',')];
  for (const step of steps) {
    const row: unknown[] = [
      step.year,
      step.month,
      step.age,
      step.phase,
      ...accounts.map((id) => step.balances[id] ?? ''),
      ...assets.map((id) => step.assets[id] ?? ''),
      ...debts.map((id) => step.debts[id] ?? ''),
      step.liquidNetWorth,
      step.totalAssets,
      step.totalDebt,
      step.totalNetWorth,
      ...incomes.map((id) => step.incomeBySource[id] ?? ''),
      ...expenses.map((id) => step.expensesByBucket[id] ?? ''),
      step.taxesPaid,
      step.debtPayments,
      step.portfolioWithdrawals,
      ...returns.map((id) => step.marketReturn[id] ?? ''),
      ...drawdowns.map((id) => step.drawdown[id] ?? ''),
      ...fx.map((code) => step.fxRates[code] ?? ''),
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\r\n');
}
