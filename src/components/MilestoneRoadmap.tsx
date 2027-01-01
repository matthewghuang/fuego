import { useMemo } from 'react';
import type { MonteCarloSummary, SimStep, SimulationSummary } from '../engine/types';
import { formatAge } from '../lib/format';
import {
  buildScenarioInsights,
  extractTimelineMilestones,
} from '../lib/insights';
import type { DisplayBasis } from '../lib/money';
import { FlagIcon, SparklesIcon } from './Icons';

interface MilestoneRoadmapProps {
  steps: SimStep[];
  summary: SimulationSummary;
  monteCarlo?: MonteCarloSummary;
  currency: string;
  basis: DisplayBasis;
  selectedStepIndex: number | null;
  onJumpToStep: (index: number, openInspector?: boolean) => void;
}

export function MilestoneRoadmap({
  steps,
  summary,
  monteCarlo,
  currency,
  basis,
  selectedStepIndex,
  onJumpToStep,
}: MilestoneRoadmapProps) {
  const milestones = useMemo(() => extractTimelineMilestones(steps), [steps]);
  const insights = useMemo(
    () => buildScenarioInsights({ steps, summary, monteCarlo, currency, basis }),
    [steps, summary, monteCarlo, currency, basis],
  );

  if (milestones.length === 0 && insights.length === 0) return null;

  return (
    <div className="studio-summary-stack">
      {insights.length > 0 ? (
        <section className="insights-strip" aria-label="Automated scenario insights">
          {insights.map((item) => {
            const clickable = item.jumpStepIndex !== undefined;
            const Tag = clickable ? 'button' : 'div';
            return (
              <Tag
                key={item.id}
                type={clickable ? 'button' : undefined}
                className={`insight-card insight-${item.tone}${clickable ? ' insight-clickable' : ''}`}
                onClick={
                  clickable
                    ? () => onJumpToStep(item.jumpStepIndex!, true)
                    : undefined
                }
                title={clickable ? 'Click to inspect this year in the Waterfall Inspector' : undefined}
              >
                <div className="insight-head">
                  <SparklesIcon size={12} />
                  <span>{item.label}</span>
                  {clickable ? <span className="insight-jump">Inspect ↗</span> : null}
                </div>
                <p className="insight-message">{item.message}</p>
              </Tag>
            );
          })}
        </section>
      ) : null}

      {milestones.length > 0 ? (
        <section className="milestone-roadmap" aria-label="Milestone roadmap">
          <div className="roadmap-header">
            <span className="roadmap-title">
              <FlagIcon size={13} />
              Milestone journey
            </span>
            <span className="roadmap-hint">Click any milestone to jump &amp; inspect</span>
          </div>
          <div className="roadmap-track">
            {milestones.map((item) => {
              const active = selectedStepIndex === item.stepIndex;
              return (
                <button
                  key={`${item.label}-${item.year}`}
                  type="button"
                  className={active ? 'roadmap-node active' : 'roadmap-node'}
                  onClick={() => onJumpToStep(item.stepIndex, true)}
                >
                  <span
                    className="roadmap-dot"
                    style={{ background: item.color ?? 'var(--accent)' }}
                    aria-hidden="true"
                  />
                  <span className="roadmap-node-body">
                    <span className="roadmap-node-label">{item.label}</span>
                    <span className="roadmap-node-meta">
                      {item.year} · age {formatAge(item.age)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
