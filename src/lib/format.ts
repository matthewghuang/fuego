export function formatCurrency(
  value: number,
  currency: string = 'CAD',
  options: { compact?: boolean; maximumFractionDigits?: number } = {},
): string {
  if (!Number.isFinite(value)) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      notation: options.compact ? 'compact' : 'standard',
      maximumFractionDigits:
        options.maximumFractionDigits ?? (options.compact ? 1 : 0),
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString()}`;
  }
}

export function formatCompactMoney(value: number, currency: string = 'CAD'): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1000) return formatCurrency(value, currency, { maximumFractionDigits: 0 });
  return formatCurrency(value, currency, { compact: true, maximumFractionDigits: 1 });
}

export function formatCurrencyInput(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString()}`;
  }
}

export function formatNumber(value: number, maximumFractionDigits: number = 2): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(value);
}

export function formatPercent(value: number, digits: number = 1): string {
  if (!Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatAge(age: number | null | undefined): string {
  if (age === null || age === undefined || !Number.isFinite(age)) return '—';
  return Number.isInteger(age) ? String(age) : age.toFixed(1);
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0.00s';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}
