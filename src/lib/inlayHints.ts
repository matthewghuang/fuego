import type { ParamValues, SimStep } from '../engine/types';
import { formatCompactMoney } from './format';

export interface GhostHintDecoration {
  line: number;
  text: string;
}

export function buildGhostHintDecorations(
  code: string,
  step: SimStep | null | undefined,
  currency: string,
  paramValues: ParamValues,
): GhostHintDecoration[] {
  if (!code || !step) return [];
  const lines = code.split(/\r?\n/);
  const hints: GhostHintDecoration[] = [];

  const totalIncome = Object.values(step.incomeBySource).reduce((sum, v) => sum + v, 0);
  const totalExpense = Object.values(step.expensesByBucket).reduce((sum, v) => sum + v, 0);
  const netLiquid = step.liquidNetWorth - step.totalDebt;
  const fmtMoney = (val: number) => formatCompactMoney(val, currency);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
      continue;
    }

    const parts: string[] = [];

    if (/\bsim\.netWorth\s*\(\s*\)/.test(line)) {
      parts.push(`netWorth = ${fmtMoney(step.totalNetWorth)}`);
    }
    if (/\bsim\.liquidNetWorth\s*\(\s*\)/.test(line)) {
      parts.push(`liquid = ${fmtMoney(step.liquidNetWorth)}`);
    }
    if (/\bsim\.netLiquidWorth\s*\(\s*\)/.test(line)) {
      parts.push(`netLiquid = ${fmtMoney(netLiquid)}`);
    }
    if (/\bsim\.totalDebt\s*\(\s*\)/.test(line)) {
      parts.push(`debt = ${fmtMoney(step.totalDebt)}`);
    }
    if (/\bsim\.income\s*\(\s*\)/.test(line)) {
      parts.push(`income = ${fmtMoney(totalIncome)}`);
    }
    if (/\bsim\.expense\s*\(\s*\)/.test(line)) {
      parts.push(`expense = ${fmtMoney(totalExpense)}`);
    }
    if (/\bsim\.phase\s*\(\s*\)/.test(line)) {
      parts.push(`phase = "${step.phase}"`);
    }

    const balanceMatch = /\bsim\.balance\s*\(\s*['"]([A-Za-z0-9_$-]+)['"]\s*\)/.exec(line);
    if (balanceMatch && balanceMatch[1] in step.balances) {
      parts.push(`${balanceMatch[1]} = ${fmtMoney(step.balances[balanceMatch[1]])}`);
    }

    const debtMatch = /\bsim\.debtBalance\s*\(\s*['"]([A-Za-z0-9_$-]+)['"]\s*\)/.exec(line);
    if (debtMatch && debtMatch[1] in step.debts) {
      parts.push(`${debtMatch[1]} = ${fmtMoney(step.debts[debtMatch[1]])}`);
    }

    const paramMatch = /\bsim\.param\s*\(\s*['"]([A-Za-z0-9_$-]+)['"]\s*\)/.exec(line);
    if (paramMatch && paramMatch[1] in paramValues) {
      const val = paramValues[paramMatch[1]];
      parts.push(`${paramMatch[1]} = ${JSON.stringify(val)}`);
    }

    if (parts.length > 0) {
      hints.push({
        line: i + 1,
        text: `  // ${parts.slice(0, 2).join(' · ')} @ age ${Math.round(step.age)}`,
      });
    }
  }

  return hints;
}
