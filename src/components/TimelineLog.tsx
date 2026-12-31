import { useMemo, useState } from 'react';
import type { SimStep } from '../engine/types';
import { formatAge } from '../lib/format';
import { AlertIcon, FlagIcon, InfoIcon } from './Icons';

interface TimelineLogProps {
  steps: SimStep[];
}

type Filter = 'all' | 'milestones' | 'logs';

interface TimelineItem {
  key: string;
  kind: 'milestone' | 'event';
  stepIndex: number;
  year: number;
  age: number;
  phase: string;
  message: string;
  level: 'info' | 'warn';
  color?: string;
  eventType?: 'log' | 'phase';
}

export function TimelineLog({ steps }: TimelineLogProps) {
  const [filter, setFilter] = useState<Filter>('all');

  const items = useMemo<TimelineItem[]>(() => {
    const collected: TimelineItem[] = [];
    steps.forEach((step, stepIndex) => {
      step.milestones.forEach((milestone, index) => {
        collected.push({
          key: `m-${stepIndex}-${index}-${milestone.label}`,
          kind: 'milestone',
          stepIndex,
          year: milestone.year,
          age: milestone.age,
          phase: milestone.phase,
          message: milestone.label,
          level: 'info',
          ...(milestone.color ? { color: milestone.color } : {}),
        });
      });
      step.events.forEach((event, index) => {
        collected.push({
          key: `e-${stepIndex}-${index}`,
          kind: 'event',
          stepIndex,
          year: event.year,
          age: event.age,
          phase: event.phase,
          message: event.message,
          level: event.level,
          eventType: event.type,
        });
      });
    });
    return collected.sort((a, b) => {
      if (a.stepIndex !== b.stepIndex) return a.stepIndex - b.stepIndex;
      if (a.kind !== b.kind) return a.kind === 'milestone' ? -1 : 1;
      return 0;
    });
  }, [steps]);

  const milestoneCount = items.filter((item) => item.kind === 'milestone').length;
  const eventCount = items.length - milestoneCount;
  const visibleItems = items.filter((item) => {
    if (filter === 'milestones') return item.kind === 'milestone';
    if (filter === 'logs') return item.kind === 'event';
    return true;
  });

  const filters: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: items.length },
    { id: 'milestones', label: 'Milestones', count: milestoneCount },
    { id: 'logs', label: 'Logs', count: eventCount },
  ];

  return (
    <section className="timeline-card" aria-label="Events and milestones log">
      <div className="timeline-header">
        <div>
          <h2 className="chart-title">Events &amp; milestones</h2>
          <p className="chart-subtitle">Chronological timeline from the primary run</p>
        </div>
        <div className="filter-group" role="group" aria-label="Filter timeline">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              className={filter === item.id ? 'filter-button filter-active' : 'filter-button'}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span className="filter-count">{item.count}</span>
            </button>
          ))}
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <p className="timeline-empty">
          {items.length === 0
            ? 'No events or milestones were recorded in this run.'
            : `No ${filter === 'milestones' ? 'milestones' : 'logs'} match this filter.`}
        </p>
      ) : (
        <ol className="timeline-list">
          {visibleItems.map((item) => (
            <li
              key={item.key}
              className={`timeline-item timeline-${item.kind} ${
                item.level === 'warn' ? 'timeline-warn' : ''
              }`}
            >
              <span
                className="timeline-icon"
                style={item.kind === 'milestone' && item.color ? { color: item.color } : undefined}
              >
                {item.kind === 'milestone' ? (
                  <FlagIcon size={15} />
                ) : item.level === 'warn' ? (
                  <AlertIcon size={15} />
                ) : (
                  <InfoIcon size={15} />
                )}
              </span>
              <div className="timeline-main">
                <div className="timeline-message">{item.message}</div>
                <div className="timeline-meta">
                  <span className="timeline-year">{item.year}</span>
                  <span>age {formatAge(item.age)}</span>
                  <span className="timeline-phase">{item.phase}</span>
                  {item.kind === 'milestone' ? (
                    <span className="timeline-kind">milestone</span>
                  ) : item.level === 'warn' ? (
                    <span className="timeline-kind timeline-kind-warn">warning</span>
                  ) : item.eventType === 'phase' ? (
                    <span className="timeline-kind">phase</span>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
