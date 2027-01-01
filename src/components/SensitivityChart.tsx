import { useMemo, useState } from 'react';
import type { ParamDefinition, SensitivityResult } from '../engine/types';
import { formatAge, formatCompactMoney, formatDuration } from '../lib/format';
import { ActivityIcon, PlayIcon } from './Icons';

interface SensitivityChartProps {
  sensitivity: SensitivityResult | null;
  running: boolean;
  paramDefinitions: ParamDefinition[];
  currency: string;
  onRunSweep: () => void;
}

type RankMetric = 'fireAge' | 'endingNetWorth';

export function SensitivityChart({
  sensitivity,
  running,
  paramDefinitions,
  currency,
  onRunSweep,
}: SensitivityChartProps) {
  const [metric, setMetric] = useState<RankMetric>('fireAge');

  const sweepableCount = paramDefinitions.filter((d) => d.type !== 'text').length;

  const ranked = useMemo(() => {
    if (!sensitivity) return [];
    const copy = [...sensitivity.points];
    if (metric === 'fireAge') {
      copy.sort((a, b) => {
        if (b.fireAgeSpread !== a.fireAgeSpread) return b.fireAgeSpread - a.fireAgeSpread;
        return b.endingNetWorthSpread - a.endingNetWorthSpread;
      });
    } else {
      copy.sort((a, b) => b.endingNetWorthSpread - a.endingNetWorthSpread);
    }
    return copy;
  }, [sensitivity, metric]);

  const maxAbsDelta = useMemo(() => {
    if (!sensitivity || ranked.length === 0) return 1;
    let max = 0;
    for (const pt of ranked) {
      if (metric === 'fireAge') {
        if (pt.baseFireAge !== null && pt.lowFireAge !== null) {
          max = Math.max(max, Math.abs(pt.lowFireAge - pt.baseFireAge));
        }
        if (pt.baseFireAge !== null && pt.highFireAge !== null) {
          max = Math.max(max, Math.abs(pt.highFireAge - pt.baseFireAge));
        }
      } else {
        max = Math.max(
          max,
          Math.abs(pt.lowEndingNetWorth - pt.baseEndingNetWorth),
          Math.abs(pt.highEndingNetWorth - pt.baseEndingNetWorth),
        );
      }
    }
    return Math.max(max, metric === 'fireAge' ? 1 : 1000);
  }, [sensitivity, ranked, metric]);

  if (sweepableCount === 0) {
    return (
      <section className="chart-card" aria-label="Sensitivity tornado chart">
        <div className="empty-state compact-empty">
          <ActivityIcon size={22} />
          <h2>No parameters to sweep</h2>
          <p>
            Define interactive controls in <code>config.params</code> to automatically rank which
            levers move your FIRE age and ending net worth the most.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="chart-card" aria-label="Sensitivity tornado chart">
      <div className="chart-header">
        <div>
          <h2 className="chart-title">Sensitivity analysis (“What moves the needle?”)</h2>
          <p className="chart-subtitle">
            {sensitivity
              ? `Swept ${sensitivity.points.length} active controls in ${formatDuration(sensitivity.elapsedMs)} · Baseline: ${
                  sensitivity.baseFireAge !== null ? `FIRE age ${formatAge(sensitivity.baseFireAge)}` : 'No FIRE age'
                }, ${formatCompactMoney(sensitivity.baseEndingNetWorth, currency)} ending NW`
              : `One-at-a-time Web Worker sweep across ${sweepableCount} scenario controls`}
          </p>
        </div>

        <div className="sensitivity-actions">
          {sensitivity ? (
            <div className="segmented" role="group" aria-label="Sensitivity ranking metric">
              <button
                type="button"
                className={metric === 'fireAge' ? 'segmented-btn active' : 'segmented-btn'}
                onClick={() => setMetric('fireAge')}
              >
                FIRE age
              </button>
              <button
                type="button"
                className={metric === 'endingNetWorth' ? 'segmented-btn active' : 'segmented-btn'}
                onClick={() => setMetric('endingNetWorth')}
              >
                Ending NW
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className="run-button compact-run"
            onClick={onRunSweep}
            disabled={running}
          >
            <PlayIcon size={12} />
            {running ? 'Sweeping…' : sensitivity ? 'Re-run sweep' : 'Run sensitivity sweep'}
          </button>
        </div>
      </div>

      {!sensitivity ? (
        <div className="empty-state compact-empty">
          <ActivityIcon size={22} />
          <h3>Rank your highest-leverage financial decisions</h3>
          <p>
            Click <strong>Run sensitivity sweep</strong> to automatically vary every active slider,
            currency input, select, and toggle in <code>config.params</code> across its range and
            rank them in a tornado chart.
          </p>
        </div>
      ) : ranked.length === 0 ? (
        <p className="timeline-empty">No numeric, select, or toggle parameters produced measurable spread.</p>
      ) : (
        <>
          <div className="tornado-legend">
            <span className="tornado-legend-item">
              <span className="cf-swatch" style={{ background: 'var(--positive)' }} />
              {metric === 'fireAge' ? 'Earlier FIRE age (better)' : 'Higher ending NW (better)'}
            </span>
            <span className="tornado-legend-item">
              <span className="cf-swatch" style={{ background: 'var(--negative)' }} />
              {metric === 'fireAge' ? 'Later FIRE age (worse)' : 'Lower ending NW (worse)'}
            </span>
          </div>

          <div className="tornado-list">
            {ranked.map((pt) => {
              let lowDelta = 0;
              let highDelta = 0;
              let spreadText = '';

              if (metric === 'fireAge') {
                lowDelta =
                  pt.baseFireAge !== null && pt.lowFireAge !== null
                    ? pt.lowFireAge - pt.baseFireAge
                    : 0;
                highDelta =
                  pt.baseFireAge !== null && pt.highFireAge !== null
                    ? pt.highFireAge - pt.baseFireAge
                    : 0;
                spreadText =
                  pt.fireAgeSpread > 0.05
                    ? `${pt.fireAgeSpread.toFixed(pt.fireAgeSpread < 10 && !Number.isInteger(pt.fireAgeSpread) ? 1 : 0)} yr spread`
                    : '0 yr impact';
              } else {
                lowDelta = pt.lowEndingNetWorth - pt.baseEndingNetWorth;
                highDelta = pt.highEndingNetWorth - pt.baseEndingNetWorth;
                spreadText = `${formatCompactMoney(pt.endingNetWorthSpread, currency)} spread`;
              }

              // For fireAge, negative delta = earlier = good (left side = negative/worse, right side = positive/better).
              // Normalize "goodness" so right of center is always BETTER, left of center is always WORSE!
              const lowGoodness = metric === 'fireAge' ? -lowDelta : lowDelta;
              const highGoodness = metric === 'fireAge' ? -highDelta : highDelta;

              const leftExtent = Math.min(0, lowGoodness, highGoodness);
              const rightExtent = Math.max(0, lowGoodness, highGoodness);
              const leftWidthPct = (Math.abs(leftExtent) / maxAbsDelta) * 50;
              const rightWidthPct = (rightExtent / maxAbsDelta) * 50;

              const formatDelta = (d: number) => {
                if (Math.abs(d) < (metric === 'fireAge' ? 0.05 : 100)) return '0';
                const sign = d > 0 ? '+' : '';
                if (metric === 'fireAge') return `${sign}${d.toFixed(1).replace(/\.0$/, '')}y`;
                return `${sign}${formatCompactMoney(d, currency)}`;
              };

              return (
                <div className="tornado-row" key={pt.paramId}>
                  <div className="tornado-meta">
                    <div className="tornado-label">
                      <span>{pt.label}</span>
                      {pt.group ? <span className="tornado-group">{pt.group}</span> : null}
                    </div>
                    <div className="tornado-range-text">
                      <span>
                        {pt.lowLabel} ({formatDelta(lowDelta)})
                      </span>
                      <span className="tornado-spread-pill">{spreadText}</span>
                      <span>
                        {pt.highLabel} ({formatDelta(highDelta)})
                      </span>
                    </div>
                  </div>
                  <div className="tornado-track" aria-hidden="true">
                    <div className="tornado-center-line" />
                    {leftWidthPct > 0.4 ? (
                      <div
                        className="tornado-bar tornado-bar-worse"
                        style={{
                          left: `${50 - leftWidthPct}%`,
                          width: `${leftWidthPct}%`,
                        }}
                      />
                    ) : null}
                    {rightWidthPct > 0.4 ? (
                      <div
                        className="tornado-bar tornado-bar-better"
                        style={{
                          left: '50%',
                          width: `${rightWidthPct}%`,
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
