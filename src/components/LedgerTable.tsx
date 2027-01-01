import { useMemo, useState } from 'react';
import type { SimStep } from '../engine/types';
import { formatAge, formatCurrency } from '../lib/format';
import { scaleStepForDisplay, type DisplayBasis } from '../lib/money';
import { SearchIcon } from './Icons';

interface LedgerTableProps {
  steps: SimStep[];
  currency: string;
  basis: DisplayBasis;
  selectedStepIndex: number | null;
  onSelectStep: (index: number) => void;
}

type TableView = 'summary' | 'accounts';

function humanize(id: string): string {
  const upper = id.toUpperCase();
  if (['TFSA', 'RRSP', 'FHSA', 'LIRA', 'RESP'].includes(upper)) return upper;
  const spaced = id.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : id;
}

export function LedgerTable({
  steps,
  currency,
  basis,
  selectedStepIndex,
  onSelectStep,
}: LedgerTableProps) {
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [view, setView] = useState<TableView>('summary');
  const [query, setQuery] = useState('');

  const phases = useMemo(() => {
    const set = new Set<string>();
    for (const s of steps) set.add(s.phase);
    return Array.from(set);
  }, [steps]);

  const accountKeys = useMemo(() => {
    const set = new Set<string>();
    for (const s of steps) {
      for (const k of Object.keys(s.balances)) set.add(k);
    }
    return Array.from(set);
  }, [steps]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return steps
      .map((step, index) => {
        const s = scaleStepForDisplay(step, basis);
        const income = s.activeIncome + s.passiveIncome;
        const expenses = Object.values(s.expensesByBucket).reduce((a, b) => a + b, 0);
        const milestoneText = step.milestones.map((m) => m.label).join(', ');
        return {
          index,
          raw: step,
          scaled: s,
          income,
          expenses,
          milestoneText,
        };
      })
      .filter((row) => {
        if (phaseFilter !== 'all' && row.raw.phase !== phaseFilter) return false;
        if (!q) return true;
        return (
          String(row.raw.year).includes(q) ||
          String(Math.round(row.raw.age)).includes(q) ||
          row.raw.phase.toLowerCase().includes(q) ||
          row.milestoneText.toLowerCase().includes(q)
        );
      });
  }, [steps, basis, phaseFilter, query]);

  if (steps.length === 0) return null;

  return (
    <section className="chart-card ledger-card" aria-label="Year-by-year financial ledger">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Year-by-year ledger</h2>
          <p className="chart-subtitle">
            {rows.length} of {steps.length} steps ·{' '}
            {basis === 'nominal' ? 'future nominal' : "today's real"} {currency} · click any row to
            inspect the waterfall bridge
          </p>
        </div>
        <div className="ledger-toolbar">
          <div className="segmented" role="group" aria-label="Ledger columns">
            <button
              type="button"
              className={view === 'summary' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setView('summary')}
            >
              Summary
            </button>
            <button
              type="button"
              className={view === 'accounts' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setView('accounts')}
            >
              Accounts
            </button>
          </div>
        </div>
      </div>

      <div className="ledger-filters">
        <div className="ledger-search">
          <SearchIcon size={13} />
          <input
            type="text"
            className="ledger-search-input"
            placeholder="Filter by year, age, phase, or milestone…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter ledger rows"
          />
        </div>
        <div className="filter-group" role="group" aria-label="Filter ledger by phase">
          <button
            type="button"
            className={phaseFilter === 'all' ? 'filter-button active' : 'filter-button'}
            onClick={() => setPhaseFilter('all')}
          >
            All ({steps.length})
          </button>
          {phases.map((phase) => (
            <button
              key={phase}
              type="button"
              className={phaseFilter === phase ? 'filter-button active' : 'filter-button'}
              onClick={() => setPhaseFilter(phase)}
            >
              {phase}
            </button>
          ))}
        </div>
      </div>

      <div className="ledger-scroll">
        <table className="ledger-table">
          <thead>
            <tr>
              <th className="sticky-col sticky-col-1">Year</th>
              <th className="sticky-col sticky-col-2">Age</th>
              <th>Phase</th>
              {view === 'summary' ? (
                <>
                  <th className="num">Income</th>
                  <th className="num">Expenses</th>
                  <th className="num">Taxes</th>
                  <th className="num">Withdrawals</th>
                  <th className="num">Liquid NW</th>
                  <th className="num">Debt</th>
                  <th className="num">Total NW</th>
                  <th>Milestones</th>
                </>
              ) : (
                <>
                  {accountKeys.map((key) => (
                    <th className="num" key={key}>
                      {humanize(key)}
                    </th>
                  ))}
                  <th className="num">Illiquid Assets</th>
                  <th className="num">Total Debt</th>
                  <th className="num">Total NW</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const selected = row.index === selectedStepIndex;
              const illiquidTotal = Object.values(row.scaled.assets).reduce((a, b) => a + b, 0);
              return (
                <tr
                  key={`${row.raw.year}-${row.raw.month}-${row.index}`}
                  className={selected ? 'ledger-row selected' : 'ledger-row'}
                  onClick={() => onSelectStep(row.index)}
                >
                  <td className="sticky-col sticky-col-1 mono">{row.raw.year}</td>
                  <td className="sticky-col sticky-col-2 mono">{formatAge(row.raw.age)}</td>
                  <td>
                    <span className="ledger-phase-pill">{row.raw.phase}</span>
                  </td>
                  {view === 'summary' ? (
                    <>
                      <td className="num mono">{formatCurrency(row.income, currency)}</td>
                      <td className="num mono">{formatCurrency(row.expenses, currency)}</td>
                      <td className="num mono">{formatCurrency(row.scaled.taxesPaid, currency)}</td>
                      <td className="num mono">
                        {formatCurrency(row.scaled.portfolioWithdrawals, currency)}
                      </td>
                      <td className="num mono">
                        {formatCurrency(row.scaled.liquidNetWorth, currency)}
                      </td>
                      <td className="num mono">
                        {row.scaled.totalDebt > 0.5
                          ? formatCurrency(row.scaled.totalDebt, currency)
                          : '—'}
                      </td>
                      <td className="num mono strong">
                        {formatCurrency(row.scaled.totalNetWorth, currency)}
                      </td>
                      <td className="ledger-milestones">{row.milestoneText || '—'}</td>
                    </>
                  ) : (
                    <>
                      {accountKeys.map((key) => (
                        <td className="num mono" key={key}>
                          {formatCurrency(row.scaled.balances[key] ?? 0, currency)}
                        </td>
                      ))}
                      <td className="num mono">
                        {illiquidTotal > 0.5 ? formatCurrency(illiquidTotal, currency) : '—'}
                      </td>
                      <td className="num mono">
                        {row.scaled.totalDebt > 0.5
                          ? formatCurrency(row.scaled.totalDebt, currency)
                          : '—'}
                      </td>
                      <td className="num mono strong">
                        {formatCurrency(row.scaled.totalNetWorth, currency)}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
