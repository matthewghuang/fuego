import { useMemo } from 'react';
import type { SimStep } from '../engine/types';
import { formatAge, formatCompactMoney } from '../lib/format';
import { extractTimelineMilestones } from '../lib/insights';
import { scaleStepForDisplay, type DisplayBasis } from '../lib/money';
import { SlidersIcon } from './Icons';

interface TimelineScrubberProps {
  steps: SimStep[];
  scrubIndex: number;
  inspectorOpen: boolean;
  currency: string;
  basis: DisplayBasis;
  onScrub: (index: number) => void;
  onToggleInspector: () => void;
}

export function TimelineScrubber({
  steps,
  scrubIndex,
  inspectorOpen,
  currency,
  basis,
  onScrub,
  onToggleInspector,
}: TimelineScrubberProps) {
  const milestones = useMemo(() => extractTimelineMilestones(steps), [steps]);

  if (steps.length < 2) return null;

  const maxIdx = steps.length - 1;
  const safeIdx = Math.min(maxIdx, Math.max(0, scrubIndex));
  const raw = steps[safeIdx];
  const s = scaleStepForDisplay(raw, basis);
  const income = s.activeIncome + s.passiveIncome;
  const expenses = Object.values(s.expensesByBucket).reduce((sum, v) => sum + v, 0);

  return (
    <section className="timeline-scrubber" aria-label="Interactive age and year timeline scrubber">
      <div className="scrubber-top">
        <div className="scrubber-identity">
          <span className="scrubber-year">{raw.year}</span>
          <span className="scrubber-age">Age {formatAge(raw.age)}</span>
          <span className="chart-tooltip-phase">{raw.phase}</span>
          {raw.milestones.length > 0 ? (
            <span className="scrubber-milestone-tag">
              {raw.milestones.map((m) => m.label).join(' · ')}
            </span>
          ) : null}
        </div>

        <div className="scrubber-metrics">
          <span className="scrubber-stat">
            <span>Income</span>
            <strong>{formatCompactMoney(income, currency)}</strong>
          </span>
          <span className="scrubber-stat">
            <span>Spend</span>
            <strong>{formatCompactMoney(expenses, currency)}</strong>
          </span>
          <span className="scrubber-stat">
            <span>Liquid</span>
            <strong>{formatCompactMoney(s.liquidNetWorth, currency)}</strong>
          </span>
          <span className="scrubber-stat">
            <span>Net Worth</span>
            <strong>{formatCompactMoney(s.totalNetWorth, currency)}</strong>
          </span>
          {s.totalDebt > 1 ? (
            <span className="scrubber-stat scrubber-stat-debt">
              <span>Debt</span>
              <strong>{formatCompactMoney(s.totalDebt, currency)}</strong>
            </span>
          ) : null}
        </div>

        <div className="scrubber-controls">
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => onScrub(Math.max(0, safeIdx - 1))}
            disabled={safeIdx <= 0}
            aria-label="Previous year"
            title="Previous year"
          >
            ←
          </button>
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => onScrub(Math.min(maxIdx, safeIdx + 1))}
            disabled={safeIdx >= maxIdx}
            aria-label="Next year"
            title="Next year"
          >
            →
          </button>
          <button
            type="button"
            className={
              inspectorOpen
                ? 'ghost-button compact-button active-toggle'
                : 'ghost-button compact-button'
            }
            onClick={onToggleInspector}
            title="Toggle full Year Waterfall Inspector for this year"
          >
            <SlidersIcon size={12} />
            {inspectorOpen ? 'Hide bridge' : 'Waterfall'}
          </button>
        </div>
      </div>

      <div className="scrubber-rail-wrap">
        <span className="scrubber-bound">{steps[0].year}</span>
        <div className="scrubber-slider-box">
          <input
            type="range"
            className="scrubber-range"
            min={0}
            max={maxIdx}
            step={1}
            value={safeIdx}
            onChange={(event) => onScrub(Number(event.target.value))}
            aria-label="Scrub simulation year"
          />
          <div className="scrubber-markers" aria-hidden="true">
            {milestones.map((m) => {
              const pct = maxIdx > 0 ? (m.stepIndex / maxIdx) * 100 : 0;
              return (
                <button
                  key={`${m.label}-${m.stepIndex}`}
                  type="button"
                  tabIndex={-1}
                  className="scrubber-dot"
                  style={{
                    left: `${pct}%`,
                    background: m.color ?? 'var(--accent)',
                  }}
                  title={`${m.label} (${m.year}, age ${formatAge(m.age)})`}
                  onClick={() => onScrub(m.stepIndex)}
                />
              );
            })}
          </div>
        </div>
        <span className="scrubber-bound">{steps[maxIdx].year}</span>
      </div>
    </section>
  );
}
