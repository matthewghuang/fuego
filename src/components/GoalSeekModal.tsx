import { useEffect, useMemo, useState } from 'react';
import { solveGoalSeek, type GoalSeekResult } from '../engine/goalSeek';
import type { ParamValue, ParamValues } from '../engine/types';
import { formatAge, formatCompactMoney, formatPercent } from '../lib/format';
import { XIcon } from './Icons';

interface GoalSeekModalProps {
  open: boolean;
  code: string;
  paramValues: ParamValues;
  currency: string;
  currentFireAge: number | null;
  seed: number;
  onApplyParam: (id: string, value: ParamValue) => void;
  onClose: () => void;
}

function formatGoalValue(
  type: 'toggle' | 'number' | 'slider' | 'currency' | 'percent' | 'select' | 'text',
  value: number,
  currency: string,
): string {
  if (type === 'currency') return formatCompactMoney(value, currency);
  if (type === 'percent') return formatPercent(value, 2);
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function GoalSeekModal({
  open,
  code,
  paramValues,
  currency,
  currentFireAge,
  seed,
  onApplyParam,
  onClose,
}: GoalSeekModalProps) {
  const defaultTarget = currentFireAge !== null ? Math.max(25, Math.round(currentFireAge - 3)) : 45;
  const [targetAge, setTargetAge] = useState(defaultTarget);

  useEffect(() => {
    if (open) {
      setTargetAge(currentFireAge !== null ? Math.max(25, Math.round(currentFireAge - 3)) : 45);
    }
  }, [open, currentFireAge]);

  const result: GoalSeekResult | null = useMemo(() => {
    if (!open) return null;
    try {
      return solveGoalSeek(code, paramValues, targetAge, seed);
    } catch {
      return null;
    }
  }, [open, code, paramValues, targetAge, seed]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Goal-Seek FIRE Age">
      <div className="modal-card goalseek-modal">
        <div className="modal-header">
          <div>
            <h2>Goal-Seek Full FIRE Age</h2>
            <p className="modal-subtitle">
              Current Full FIRE age:{' '}
              <strong>{currentFireAge !== null ? formatAge(currentFireAge) : 'Not reached'}</strong>. Pick a target age
              to solve exact parameter adjustments.
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close Goal-Seek">
            <XIcon size={16} />
          </button>
        </div>

        <div className="goalseek-target-bar">
          <label className="goalseek-slider-label">
            <span>Target Full FIRE Age</span>
            <strong>{targetAge}</strong>
          </label>
          <input
            type="range"
            min={25}
            max={75}
            step={1}
            value={targetAge}
            onChange={(e) => setTargetAge(Number(e.target.value))}
          />
          {currentFireAge !== null ? (
            <div className="goalseek-presets">
              {[-1, -3, -5, -8].map((delta) => {
                const age = Math.max(25, Math.round(currentFireAge + delta));
                return (
                  <button
                    key={delta}
                    type="button"
                    className={targetAge === age ? 'ghost-button compact-button active-toggle' : 'ghost-button compact-button'}
                    onClick={() => setTargetAge(age)}
                  >
                    {delta} yrs ({age})
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="goalseek-results">
          {!result ? (
            <div className="goalseek-empty">Could not solve parameters for this script.</div>
          ) : result.suggestions.length === 0 ? (
            <div className="goalseek-empty">
              No single parameter within its min/max bounds reaches Full FIRE by age {targetAge}. Try a slightly higher
              target age or widen parameter bounds.
            </div>
          ) : (
            <table className="goalseek-table">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th className="num">Current</th>
                  <th className="num">Needed</th>
                  <th className="num">New FIRE Age</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {result.suggestions.map((s) => (
                  <tr key={s.paramId}>
                    <td>
                      <div className="goalseek-param-label">{s.label}</div>
                      {s.group ? <div className="goalseek-param-group">{s.group}</div> : null}
                    </td>
                    <td className="num">{formatGoalValue(s.type, s.currentValue, currency)}</td>
                    <td className="num goalseek-needed">
                      {formatGoalValue(s.type, s.suggestedValue, currency)}
                    </td>
                    <td className="num">{formatAge(s.resultingFireAge)}</td>
                    <td className="goalseek-action-cell">
                      <button
                        type="button"
                        className="primary-button compact-button"
                        onClick={() => {
                          onApplyParam(s.paramId, s.suggestedValue);
                          onClose();
                        }}
                      >
                        Apply
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {result ? (
          <div className="goalseek-footer">Solved in {result.elapsedMs}ms across active numeric controls</div>
        ) : null}
      </div>
    </div>
  );
}
