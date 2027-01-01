import type { SimStep } from '../engine/types';

export type DisplayBasis = 'real' | 'nominal';

export function stepInflation(step: SimStep): number {
  const f = step.inflationFactor;
  return typeof f === 'number' && Number.isFinite(f) && f > 0 ? f : 1;
}

export function scaleMoney(amount: number, step: SimStep, basis: DisplayBasis): number {
  return basis === 'nominal' ? amount * stepInflation(step) : amount;
}

export function scaleRecord(
  record: Record<string, number>,
  step: SimStep,
  basis: DisplayBasis,
): Record<string, number> {
  if (basis === 'real') return record;
  const factor = stepInflation(step);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = value * factor;
  }
  return out;
}

export function scaleStepForDisplay(step: SimStep, basis: DisplayBasis): SimStep {
  if (basis === 'real') return step;
  const factor = stepInflation(step);
  return {
    ...step,
    balances: scaleRecord(step.balances, step, basis),
    assets: scaleRecord(step.assets, step, basis),
    debts: scaleRecord(step.debts, step, basis),
    liquidNetWorth: step.liquidNetWorth * factor,
    totalAssets: step.totalAssets * factor,
    totalDebt: step.totalDebt * factor,
    totalNetWorth: step.totalNetWorth * factor,
    incomeBySource: scaleRecord(step.incomeBySource, step, basis),
    activeIncome: step.activeIncome * factor,
    passiveIncome: step.passiveIncome * factor,
    expensesByBucket: scaleRecord(step.expensesByBucket, step, basis),
    taxesPaid: step.taxesPaid * factor,
    debtPayments: step.debtPayments * factor,
    portfolioWithdrawals: step.portfolioWithdrawals * factor,
  };
}

export interface YearBridgeItem {
  id: string;
  label: string;
  amount: number;
  tone: 'start' | 'positive' | 'negative' | 'neutral' | 'end';
  detail?: string;
}

export interface YearWaterfall {
  startNetWorth: number;
  endNetWorth: number;
  totalChange: number;
  totalIncome: number;
  totalExpenses: number;
  taxesPaid: number;
  debtPayments: number;
  netCashFlow: number;
  investmentAndOther: number;
  items: YearBridgeItem[];
}

/**
 * Computes a clean net-worth accounting bridge from prevStep -> step in the chosen basis.
 */
export function computeYearWaterfall(
  prevStep: SimStep | undefined,
  step: SimStep,
  basis: DisplayBasis,
): YearWaterfall {
  const s = scaleStepForDisplay(step, basis);
  const p = prevStep ? scaleStepForDisplay(prevStep, basis) : undefined;

  const totalIncome = s.activeIncome + s.passiveIncome;
  const totalExpenses = Object.values(s.expensesByBucket).reduce((sum, v) => sum + v, 0);
  const taxesPaid = s.taxesPaid;
  const debtPayments = s.debtPayments;
  const netCashFlow = totalIncome - taxesPaid - totalExpenses;

  const startNetWorth = p ? p.totalNetWorth : s.totalNetWorth - netCashFlow;
  const endNetWorth = s.totalNetWorth;
  const totalChange = endNetWorth - startNetWorth;

  // Residual captures market returns, asset appreciation/purchases, real debt erosion,
  // and any scripted contributions/windfalls.
  const investmentAndOther = totalChange - netCashFlow;

  const items: YearBridgeItem[] = [];
  if (p) {
    items.push({
      id: 'start',
      label: `Starting net worth (end of ${p.year})`,
      amount: startNetWorth,
      tone: 'start',
    });
  }
  if (totalIncome > 0.01) {
    items.push({
      id: 'income',
      label: 'Gross income',
      amount: totalIncome,
      tone: 'positive',
      detail:
        s.passiveIncome > 0.01
          ? `Active ${Math.round(s.activeIncome).toLocaleString()} + Passive ${Math.round(s.passiveIncome).toLocaleString()}`
          : undefined,
    });
  }
  if (taxesPaid > 0.01) {
    items.push({
      id: 'taxes',
      label: 'Taxes paid',
      amount: -taxesPaid,
      tone: 'negative',
    });
  }
  if (totalExpenses > 0.01) {
    items.push({
      id: 'expenses',
      label: 'Living expenses',
      amount: -totalExpenses,
      tone: 'negative',
    });
  }
  if (Math.abs(investmentAndOther) > 0.5) {
    items.push({
      id: 'growth',
      label:
        investmentAndOther >= 0
          ? 'Market growth, asset changes & real debt erosion'
          : 'Market drawdown & asset adjustments',
      amount: investmentAndOther,
      tone: investmentAndOther >= 0 ? 'positive' : 'negative',
      detail:
        debtPayments > 0.01
          ? `Includes ${Math.round(debtPayments).toLocaleString()} debt service (principal paydown is net-worth neutral)`
          : undefined,
    });
  }
  items.push({
    id: 'end',
    label: `Ending net worth (${s.year})`,
    amount: endNetWorth,
    tone: 'end',
  });

  return {
    startNetWorth,
    endNetWorth,
    totalChange,
    totalIncome,
    totalExpenses,
    taxesPaid,
    debtPayments,
    netCashFlow,
    investmentAndOther,
    items,
  };
}
