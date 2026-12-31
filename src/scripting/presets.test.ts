import { describe, expect, it } from 'vitest';
import { runScenario } from '../engine/runner';
import type { Milestone, SimStep } from '../engine/types';
import { PRESETS } from './presets';

function preset(id: string): string {
  const found = PRESETS.find((item) => item.id === id);
  if (!found) throw new Error(`Missing preset ${id}`);
  return found.code;
}

function stepAtAge(steps: SimStep[], age: number): SimStep {
  const found = steps.find((step) => Math.abs(step.age - age) < 1e-6);
  if (!found) throw new Error(`No step at age ${age}`);
  return found;
}

function allMilestones(steps: SimStep[]): Milestone[] {
  return steps.flatMap((step) => step.milestones);
}

describe('included scenario presets', () => {
  it('runs all four presets successfully in deterministic single-run mode', () => {
    for (const item of PRESETS) {
      const result = runScenario(item.code, { runs: 1 });
      expect(result.steps.length).toBeGreaterThan(0);
      expect(result.summary.totalRuns).toBe(1);
      expect(result.summary.successRate).toBe(1);
      expect(result.summary.endingNetWorth).toBeGreaterThan(0);
    }
  });

  it('Coast -> Barista -> Full FIRE visits all three phases and records FIRE ages', () => {
    const result = runScenario(preset('coast-barista-full'), { runs: 1 });
    const phases = new Set(result.steps.map((step) => step.phase));
    expect(phases.has('accumulating')).toBe(true);
    expect(phases.has('coast')).toBe(true);
    expect(phases.has('barista')).toBe(true);
    expect(phases.has('retired')).toBe(true);

    const labels = allMilestones(result.steps).map((milestone) => milestone.label);
    expect(labels).toEqual(expect.arrayContaining(['Coast FIRE', 'Barista FIRE', 'Full FIRE']));
    expect(result.summary.fireAges.full).not.toBeNull();
    expect(result.summary.fireAges.coast).not.toBeNull();
    expect(result.summary.fireAges.barista).not.toBeNull();
    expect(result.summary.fireAges.lean).not.toBeNull();
    expect(result.summary.fireAges.fat).not.toBeNull();
  });

  it('Mexico property preset buys an illiquid MXN asset, adds debt, and swaps rent for local buckets at age 45', () => {
    const result = runScenario(preset('mexico-property'), { runs: 1 });
    const before = stepAtAge(result.steps, 44);
    expect(before.assets['mexico-property']).toBeUndefined();
    expect(before.debts['mexico-mortgage']).toBeUndefined();
    expect(before.expensesByBucket.rent).toBeCloseTo(22_000, 6);

    const purchase = stepAtAge(result.steps, 45);
    // The property is added at the start of age 45 and appreciates 3.5% during that step.
    expect(purchase.assets['mexico-property']).toBeCloseTo(300_000 * 1.035, 4);
    expect(purchase.debts['mexico-mortgage']).toBeGreaterThan(0);
    expect(purchase.debts['mexico-mortgage']).toBeLessThan(120_000);
    expect(purchase.expensesByBucket.rent).toBeUndefined();
    expect(purchase.expensesByBucket.predial).toBeCloseTo((16_000 / 13.5) / 1, 3);
    expect(purchase.expensesByBucket.hoa_maintenance).toBeCloseTo((60_000 / 13.5) / 1, 3);
    expect(purchase.expensesByBucket.fideicomiso).toBeCloseTo(700 / 0.74, 3);

    // Illiquid property value minus long-term mortgage explains the gap to total net worth.
    expect(purchase.totalNetWorth - purchase.liquidNetWorth).toBeCloseTo(
      purchase.assets['mexico-property'] - purchase.debts['mexico-mortgage'],
      6,
    );

    const purchaseLog = purchase.events.find((event) => event.message.startsWith('Purchased Mexico property'));
    expect(purchaseLog?.message).toContain('CA$300,000');
    expect(purchaseLog?.message).toContain('MX$4,050,000');
    expect(purchaseLog?.message).toContain('13.50 MXN/CAD');
    expect(allMilestones(result.steps).map((m) => m.label)).toContain('Mexico property purchased');

    const paidOff = result.steps.find((step) => step.age >= 45 && step.totalDebt <= 0.01);
    expect(paidOff).toBeDefined();
    expect(paidOff?.age).toBeLessThanOrEqual(60);
    expect(allMilestones(result.steps).map((m) => m.label)).toContain('Mortgage paid off');

    const retirement = stepAtAge(result.steps, 60);
    expect(retirement.phase).toBe('retired');
    expect(retirement.incomeBySource.salary ?? 0).toBe(0);
    expect(allMilestones(result.steps).map((m) => m.label)).toContain('Retire in Mexico');
  });

  it('Sabbatical preset pauses income at 33, resumes at 34, and pays off the 0% loan', () => {
    const result = runScenario(preset('sabbatical-student-loan'), { runs: 1 });
    const before = stepAtAge(result.steps, 32);
    expect(before.phase).toBe('accumulating');
    expect(before.incomeBySource.salary).toBeGreaterThan(0);
    expect(before.debts['student-loan']).toBeGreaterThan(0);
    expect(before.expensesByBucket.sabbatical).toBeUndefined();

    const sabbatical = stepAtAge(result.steps, 33);
    expect(sabbatical.phase).toBe('sabbatical');
    expect(sabbatical.incomeBySource.salary ?? 0).toBe(0);
    expect(sabbatical.expensesByBucket.sabbatical).toBeCloseTo(8000, 6);
    // Spending was funded from cash/taxable while the minimum loan payment continued.
    expect(sabbatical.portfolioWithdrawals).toBeGreaterThan(0);
    expect(sabbatical.debtPayments).toBeCloseTo(1800, 3);

    const back = stepAtAge(result.steps, 34);
    expect(back.phase).toBe('accumulating');
    expect(back.incomeBySource.salary).toBeCloseTo(100_000, 3);
    expect(back.expensesByBucket.sabbatical).toBeUndefined();

    const labels = allMilestones(result.steps);
    expect(labels.map((m) => m.label)).toEqual(
      expect.arrayContaining(['Career sabbatical', 'Student loan paid off', 'Full FIRE']),
    );
    const loanMilestone = labels.find((m) => m.label === 'Student loan paid off');
    expect(loanMilestone?.age).toBeGreaterThan(33);
    expect(stepAtAge(result.steps, 60).phase).toBe('retired');
  });

  it('Tax-aware preset uses withdrawOrdered, a bond tent, and milestone pins', () => {
    const result = runScenario(preset('tax-aware-fire'), { runs: 1 });
    const milestones = allMilestones(result.steps);
    const labels = milestones.map((m) => m.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Bond tent starts',
        'Full FIRE',
        'First RRSP withdrawal',
        'Glidepath complete',
      ]),
    );
    expect(milestones.find((m) => m.label === 'Bond tent starts')?.age).toBe(53);
    expect(milestones.find((m) => m.label === 'Full FIRE')?.age).toBe(55);
    expect(milestones.find((m) => m.label === 'Glidepath complete')?.age).toBe(67);
    const firstRrsp = milestones.find((m) => m.label === 'First RRSP withdrawal');
    expect(firstRrsp).toBeDefined();
    // RRSP withdrawals are gated by accessibleAge 60.
    expect(firstRrsp?.age).toBeGreaterThanOrEqual(60);

    const at54 = stepAtAge(result.steps, 54);
    const at55 = stepAtAge(result.steps, 55);
    expect(at54.phase).toBe('accumulating');
    expect(at55.phase).toBe('retired');
    expect(at55.incomeBySource.salary ?? 0).toBe(0);
    expect(at55.portfolioWithdrawals).toBeGreaterThan(60_000);
    expect(at55.taxesPaid).toBeGreaterThanOrEqual(0);
    expect(at55.events.some((event) => event.message.startsWith('Tax-aware withdrawal'))).toBe(true);

    // The first RRSP withdrawal pays tax and is logged by the script.
    const rrspStep = stepAtAge(result.steps, firstRrsp?.age ?? 60);
    expect(rrspStep.taxesPaid).toBeGreaterThan(5_000);
    expect(rrspStep.events.some((event) => event.message.startsWith('Tax-aware withdrawal'))).toBe(true);
  });
});
