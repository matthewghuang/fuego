import type { SimStep } from '../engine/types';
import { formatAge, formatCurrency, formatPercent } from '../lib/format';
import {
  computeYearWaterfall,
  scaleStepForDisplay,
  stepInflation,
  type DisplayBasis,
} from '../lib/money';
import { FlagIcon, XIcon } from './Icons';

interface YearInspectorProps {
  steps: SimStep[];
  stepIndex: number | null;
  currency: string;
  basis: DisplayBasis;
  onSelectStep: (index: number) => void;
  onClose: () => void;
}

function humanize(id: string): string {
  const upper = id.toUpperCase();
  if (['TFSA', 'RRSP', 'FHSA', 'LIRA', 'RESP'].includes(upper)) return upper;
  const spaced = id.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : id;
}

export function YearInspector({
  steps,
  stepIndex,
  currency,
  basis,
  onSelectStep,
  onClose,
}: YearInspectorProps) {
  if (stepIndex === null || stepIndex < 0 || stepIndex >= steps.length) return null;

  const rawStep = steps[stepIndex];
  const prevStep = stepIndex > 0 ? steps[stepIndex - 1] : undefined;
  const scaled = scaleStepForDisplay(rawStep, basis);
  const waterfall = computeYearWaterfall(prevStep, rawStep, basis);
  const maxBar = Math.max(
    1,
    ...waterfall.items
      .filter((item) => item.tone !== 'start' && item.tone !== 'end')
      .map((item) => Math.abs(item.amount)),
  );
  const inflation = stepInflation(rawStep);

  const accountEntries = Object.entries(scaled.balances);
  const assetEntries = Object.entries(scaled.assets);
  const debtEntries = Object.entries(scaled.debts).filter(([, v]) => Math.abs(v) > 0.01);
  const incomeEntries = Object.entries(scaled.incomeBySource).filter(([, v]) => Math.abs(v) > 0.01);
  const expenseEntries = Object.entries(scaled.expensesByBucket).filter(
    ([, v]) => Math.abs(v) > 0.01,
  );
  const marketEntries = Object.entries(rawStep.marketReturn);

  return (
    <aside className="year-inspector" aria-label={`Year ${rawStep.year} breakdown inspector`}>
      <header className="inspector-header">
        <div>
          <div className="inspector-kicker">Year Waterfall Inspector</div>
          <h3 className="inspector-title">
            {rawStep.year} · Age {formatAge(rawStep.age)}
            <span className="chart-tooltip-phase">{rawStep.phase}</span>
          </h3>
        </div>
        <div className="inspector-nav">
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => onSelectStep(Math.max(0, stepIndex - 1))}
            disabled={stepIndex <= 0}
          >
            ← Prev
          </button>
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => onSelectStep(Math.min(steps.length - 1, stepIndex + 1))}
            disabled={stepIndex >= steps.length - 1}
          >
            Next →
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close Year Inspector"
          >
            <XIcon size={15} />
          </button>
        </div>
      </header>

      <div className="inspector-body">
        <section className="inspector-section">
          <div className="inspector-section-title">
            Net Worth Bridge ({basis === 'nominal' ? 'Future nominal' : "Today's real"} {currency})
            <span
              className={`inspector-change ${waterfall.totalChange >= 0 ? 'tone-positive' : 'tone-negative'}`}
            >
              {waterfall.totalChange >= 0 ? '+' : ''}
              {formatCurrency(waterfall.totalChange, currency)} YoY
            </span>
          </div>
          <div className="waterfall-list">
            {waterfall.items.map((item) => {
              const isEndpoint = item.tone === 'start' || item.tone === 'end';
              const widthPct = isEndpoint
                ? 0
                : Math.max(4, Math.min(100, (Math.abs(item.amount) / maxBar) * 100));
              return (
                <div
                  className={isEndpoint ? 'waterfall-row waterfall-endpoint' : 'waterfall-row'}
                  key={item.id}
                >
                  <div className="waterfall-row-head">
                    <span className="waterfall-label">{item.label}</span>
                    <strong
                      className={
                        isEndpoint
                          ? 'waterfall-amount'
                          : item.amount >= 0
                            ? 'waterfall-amount tone-positive'
                            : 'waterfall-amount tone-negative'
                      }
                    >
                      {!isEndpoint && item.amount > 0 ? '+' : ''}
                      {formatCurrency(item.amount, currency)}
                    </strong>
                  </div>
                  {!isEndpoint ? (
                    <div className="waterfall-bar-track">
                      <div
                        className={`waterfall-bar waterfall-bar-${item.tone}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  ) : null}
                  {item.detail ? <div className="waterfall-detail">{item.detail}</div> : null}
                </div>
              );
            })}
          </div>
        </section>

        <div className="inspector-columns">
          <section className="inspector-section">
            <div className="inspector-section-title">Accounts &amp; Assets</div>
            <div className="inspector-kv-list">
              {accountEntries.map(([id, val]) => (
                <div className="inspector-kv" key={id}>
                  <span>{humanize(id)}</span>
                  <strong>{formatCurrency(val, currency)}</strong>
                </div>
              ))}
              {assetEntries.map(([id, val]) => (
                <div className="inspector-kv" key={`asset-${id}`}>
                  <span>{humanize(id)} (asset)</span>
                  <strong>{formatCurrency(val, currency)}</strong>
                </div>
              ))}
              <div className="inspector-kv inspector-kv-total">
                <span>Liquid Net Worth</span>
                <strong>{formatCurrency(scaled.liquidNetWorth, currency)}</strong>
              </div>
            </div>
          </section>

          <section className="inspector-section">
            <div className="inspector-section-title">Debts &amp; Market Returns</div>
            <div className="inspector-kv-list">
              {debtEntries.length === 0 ? (
                <div className="inspector-kv">
                  <span>Total debt</span>
                  <strong>{formatCurrency(0, currency)}</strong>
                </div>
              ) : (
                debtEntries.map(([id, val]) => (
                  <div className="inspector-kv" key={id}>
                    <span>{humanize(id)}</span>
                    <strong className="tone-negative">-{formatCurrency(val, currency)}</strong>
                  </div>
                ))
              )}
              {marketEntries.map(([cls, ret]) => (
                <div className="inspector-kv" key={cls}>
                  <span>{humanize(cls)} return</span>
                  <strong className={ret >= 0 ? 'tone-positive' : 'tone-negative'}>
                    {ret >= 0 ? '+' : ''}
                    {formatPercent(ret, 1)}
                  </strong>
                </div>
              ))}
              <div className="inspector-kv">
                <span>Cumulative inflation</span>
                <strong>{inflation.toFixed(3)}×</strong>
              </div>
            </div>
          </section>
        </div>

        {(incomeEntries.length > 0 || expenseEntries.length > 0) ? (
          <div className="inspector-columns">
            <section className="inspector-section">
              <div className="inspector-section-title">Income Sources</div>
              <div className="inspector-kv-list">
                {incomeEntries.length === 0 ? (
                  <div className="inspector-kv">
                    <span>None (retired / sabbatical)</span>
                    <strong>{formatCurrency(0, currency)}</strong>
                  </div>
                ) : (
                  incomeEntries.map(([id, val]) => (
                    <div className="inspector-kv" key={id}>
                      <span>{humanize(id)}</span>
                      <strong className="tone-positive">{formatCurrency(val, currency)}</strong>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="inspector-section">
              <div className="inspector-section-title">Expense Buckets</div>
              <div className="inspector-kv-list">
                {expenseEntries.map(([id, val]) => (
                  <div className="inspector-kv" key={id}>
                    <span>{humanize(id)}</span>
                    <strong>{formatCurrency(val, currency)}</strong>
                  </div>
                ))}
                {scaled.taxesPaid > 0.01 ? (
                  <div className="inspector-kv">
                    <span>Taxes paid</span>
                    <strong className="tone-negative">{formatCurrency(scaled.taxesPaid, currency)}</strong>
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}

        {rawStep.milestones.length > 0 || rawStep.events.length > 0 ? (
          <section className="inspector-section">
            <div className="inspector-section-title">Milestones &amp; Events</div>
            <div className="inspector-events">
              {rawStep.milestones.map((m, idx) => (
                <div className="inspector-event-pill" key={`m-${idx}`}>
                  <FlagIcon size={12} />
                  <span>{m.label}</span>
                </div>
              ))}
              {rawStep.events.map((ev, idx) => (
                <div
                  className={`inspector-event-note inspector-event-${ev.level}`}
                  key={`e-${idx}`}
                >
                  {ev.message}
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
