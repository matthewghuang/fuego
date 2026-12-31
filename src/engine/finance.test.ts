import { describe, expect, it } from 'vitest';
import {
  baristaFireGap,
  coastFireNumber,
  effectiveTaxRateFor,
  fireNumber,
  percentile,
  taxForIncome,
  yearsUntilBalance,
} from './finance';

describe('FIRE target formulas', () => {
  it('computes the standard FIRE number as expenses / SWR', () => {
    expect(fireNumber(60000, 0.04)).toBe(1_500_000);
    expect(fireNumber(45000, 0.03)).toBe(1_500_000);
  });

  it('discounts the FIRE number to a Coast FIRE present value', () => {
    const expected = 1_500_000 / Math.pow(1.05, 20);
    expect(coastFireNumber(60000, 20, 0.05, 0.04)).toBeCloseTo(expected, 6);
    // At retirement, the coast number equals the full FIRE number.
    expect(coastFireNumber(60000, 0, 0.05, 0.04)).toBeCloseTo(1_500_000, 6);
    // A negative horizon is treated as zero years.
    expect(coastFireNumber(60000, -5, 0.05, 0.04)).toBeCloseTo(1_500_000, 6);
  });

  it('computes the Barista FIRE portfolio as the unfunded gap / SWR', () => {
    expect(baristaFireGap(60000, 30000, 0.04)).toBe(750_000);
    expect(baristaFireGap(60000, 20000, 0.05)).toBe(800_000);
    // Part-time income above spending removes the portfolio requirement.
    expect(baristaFireGap(60000, 70000, 0.04)).toBe(0);
  });

  it('rejects a non-positive safe withdrawal rate', () => {
    expect(() => fireNumber(60000, 0)).toThrow(/swr/);
    expect(() => coastFireNumber(60000, 10, 0.05, -0.01)).toThrow(/swr/);
    expect(() => baristaFireGap(60000, 20000, 0)).toThrow(/swr/);
  });
});

describe('tax helpers', () => {
  const brackets = {
    brackets: [
      { upTo: 55_000, rate: 0.2 },
      { upTo: 110_000, rate: 0.3 },
      { upTo: null, rate: 0.4 },
    ],
  };

  it('applies progressive brackets and computes the effective rate', () => {
    expect(taxForIncome(brackets, 55_000)).toBe(11_000);
    expect(taxForIncome(brackets, 100_000)).toBeCloseTo(11_000 + 45_000 * 0.3, 9);
    expect(taxForIncome(brackets, 150_000)).toBeCloseTo(11_000 + 16_500 + 40_000 * 0.4, 9);
    expect(effectiveTaxRateFor(brackets, 150_000)).toBeCloseTo(
      (11_000 + 16_500 + 16_000) / 150_000,
      9,
    );
  });

  it('uses a flat rate when configured', () => {
    const flat = { flatRate: 0.25 };
    expect(taxForIncome(flat, 80_000)).toBe(20_000);
    expect(effectiveTaxRateFor(flat, 80_000)).toBe(0.25);
    expect(effectiveTaxRateFor(flat, 0)).toBe(0.25);
  });
});

describe('yearsUntil', () => {
  it('uses annual compounding plus an end-of-year contribution', () => {
    // 100,000 grows at 5% to 105,000, then a 10,000 contribution makes 115,000.
    expect(yearsUntilBalance(100_000, 115_000, 0.05, 10_000)).toBe(1);
    // Zero return: straight-line contributions.
    expect(yearsUntilBalance(0, 30_000, 0, 10_000)).toBe(3);
    expect(yearsUntilBalance(500_000, 400_000, 0.05, 0)).toBe(0);
    expect(yearsUntilBalance(0, 100_000, 0, 0)).toBe(Infinity);
  });
});

describe('percentile', () => {
  it('interpolates linearly between sorted samples', () => {
    const values = [10, 20, 30, 40, 50];
    expect(percentile(values, 0.1)).toBeCloseTo(14, 9);
    expect(percentile(values, 0.25)).toBeCloseTo(20, 9);
    expect(percentile(values, 0.5)).toBe(30);
    expect(percentile(values, 0.9)).toBeCloseTo(46, 9);
    expect(percentile([], 0.5)).toBe(0);
  });
});
