const PHASE_COLOR_MAP: Record<string, string> = {
  accumulating: 'var(--phase-accumulating)',
  coast: 'var(--phase-coast)',
  barista: 'var(--phase-barista)',
  retired: 'var(--phase-retired)',
};

export const PHASE_LEGEND: Array<{ phase: string; label: string; color: string }> = [
  { phase: 'accumulating', label: 'Accumulating', color: PHASE_COLOR_MAP.accumulating },
  { phase: 'coast', label: 'Coast', color: PHASE_COLOR_MAP.coast },
  { phase: 'barista', label: 'Barista', color: PHASE_COLOR_MAP.barista },
  { phase: 'retired', label: 'Retired', color: PHASE_COLOR_MAP.retired },
];

export function phaseColor(phase: string): string {
  return PHASE_COLOR_MAP[phase] ?? 'var(--phase-custom)';
}

export const SERIES_COLORS = [
  'var(--c1)',
  'var(--c2)',
  'var(--c3)',
  'var(--c4)',
  'var(--c5)',
  'var(--c6)',
  'var(--c7)',
  'var(--c8)',
];

export const CHART_COLORS = {
  liquid: 'var(--c1)',
  total: 'var(--c2)',
  debt: 'var(--c3)',
  activeIncome: 'var(--c1)',
  passiveIncome: 'var(--c4)',
  withdrawals: 'var(--c6)',
  taxes: 'var(--c3)',
  debtService: 'var(--c5)',
  net: 'var(--fg)',
  grid: 'var(--border)',
  muted: 'var(--muted)',
  accent: 'var(--accent)',
};
