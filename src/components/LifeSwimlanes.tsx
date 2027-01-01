import { useMemo, useState } from 'react';
import type { SimStep } from '../engine/types';
import { formatAge } from '../lib/format';

interface SwimlaneSegment {
  id: string;
  label: string;
  startIndex: number;
  endIndex: number;
  startAge: number;
  endAge: number;
  tone: 'accumulating' | 'coast' | 'barista' | 'retired' | 'income' | 'debt';
}

interface LifeSwimlanesProps {
  steps: SimStep[];
  inspectedStepIndex: number | null;
  onSelectStep: (stepIndex: number) => void;
  onInsertEventSnippet?: (snippet: string) => void;
}

const PHASE_TONES: Record<string, SwimlaneSegment['tone']> = {
  accumulating: 'accumulating',
  coast: 'coast',
  barista: 'barista',
  retired: 'retired',
};

function buildContiguousSegments(
  steps: SimStep[],
  getKey: (step: SimStep) => string | null,
  getLabel: (key: string) => string,
  getTone: (key: string) => SwimlaneSegment['tone'],
): SwimlaneSegment[] {
  const segments: SwimlaneSegment[] = [];
  let current: SwimlaneSegment | null = null;

  steps.forEach((step, idx) => {
    const key = getKey(step);
    if (!key) {
      if (current) {
        segments.push(current);
        current = null;
      }
      return;
    }
    if (current && current.id === key) {
      current.endIndex = idx;
      current.endAge = step.age;
    } else {
      if (current) segments.push(current);
      current = {
        id: key,
        label: getLabel(key),
        startIndex: idx,
        endIndex: idx,
        startAge: step.age,
        endAge: step.age,
        tone: getTone(key),
      };
    }
  });
  if (current) segments.push(current);
  return segments;
}

export function LifeSwimlanes({
  steps,
  inspectedStepIndex,
  onSelectStep,
  onInsertEventSnippet,
}: LifeSwimlanesProps) {
  const [builderOpen, setBuilderOpen] = useState(false);
  const [eventType, setEventType] = useState<'windfall' | 'property' | 'sabbatical' | 'retire'>('windfall');
  const [eventAge, setEventAge] = useState(38);
  const [eventAmount, setEventAmount] = useState(100000);

  const totalSteps = steps.length;

  const tracks = useMemo(() => {
    if (totalSteps === 0) return [];
    const phaseSegments = buildContiguousSegments(
      steps,
      (s) => s.phase || 'accumulating',
      (k) => k.charAt(0).toUpperCase() + k.slice(1),
      (k) => PHASE_TONES[k] ?? 'accumulating',
    );

    const incomeIds = Array.from(
      new Set(steps.flatMap((s) => Object.entries(s.incomeBySource).filter(([, v]) => v > 1).map(([k]) => k))),
    ).slice(0, 2);

    const incomeRows = incomeIds.map((id) => ({
      title: id.replace(/_/g, ' '),
      segments: buildContiguousSegments(
        steps,
        (s) => ((s.incomeBySource[id] ?? 0) > 1 ? id : null),
        () => id.replace(/_/g, ' '),
        () => 'income',
      ),
    }));

    const debtIds = Array.from(
      new Set(steps.flatMap((s) => Object.entries(s.debts).filter(([, v]) => v > 1).map(([k]) => k))),
    ).slice(0, 2);

    const debtRows = debtIds.map((id) => ({
      title: id.replace(/[-_]/g, ' '),
      segments: buildContiguousSegments(
        steps,
        (s) => ((s.debts[id] ?? 0) > 1 ? id : null),
        () => id.replace(/[-_]/g, ' '),
        () => 'debt',
      ),
    }));

    return [{ title: 'Phase', segments: phaseSegments }, ...incomeRows, ...debtRows];
  }, [steps, totalSteps]);

  if (totalSteps === 0) return null;

  const handleInsert = () => {
    if (!onInsertEventSnippet) return;
    const age = Math.max(18, Math.min(95, Math.round(eventAge)));
    const amt = Math.max(0, Math.round(eventAmount));
    let snippet = '';
    if (eventType === 'windfall') {
      snippet = [
        `// Added via Life Swimlanes (+ Event)`,
        `actions.once("windfall-${age}", sim.age >= ${age}, () => {`,
        `  actions.contribute("taxable", ${amt});`,
        `  actions.markMilestone("Windfall", { color: "#22c55e" });`,
        `});`,
      ].join('\n');
    } else if (eventType === 'property') {
      snippet = [
        `// Added via Life Swimlanes (+ Event)`,
        `actions.once("property-${age}", sim.age >= ${age}, () => {`,
        `  actions.addAsset("property-${age}", ${amt}, 0.02, { liquid: false });`,
        `  actions.markMilestone("Property @ ${age}", { color: "#f59e0b" });`,
        `});`,
      ].join('\n');
    } else if (eventType === 'sabbatical') {
      snippet = [
        `// Added via Life Swimlanes (+ Event)`,
        `actions.once("sabbatical-${age}", sim.age >= ${age}, () => {`,
        `  actions.setPhase("barista");`,
        `  actions.markMilestone("Sabbatical @ ${age}", { color: "#a78bfa" });`,
        `});`,
      ].join('\n');
    } else {
      snippet = [
        `// Added via Life Swimlanes (+ Event)`,
        `actions.once("retire-${age}", sim.age >= ${age}, () => {`,
        `  actions.retire({ milestone: "Retire @ ${age}" });`,
        `});`,
      ].join('\n');
    }
    onInsertEventSnippet(snippet);
    setBuilderOpen(false);
  };

  return (
    <section className="swimlanes-card" aria-label="Life Swimlanes Timeline">
      <div className="swimlanes-header">
        <div className="swimlanes-title-row">
          <span className="swimlanes-title">Life Swimlanes</span>
          <span className="swimlanes-sub">Click any span to inspect that age</span>
        </div>
        {onInsertEventSnippet ? (
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => setBuilderOpen((open) => !open)}
          >
            {builderOpen ? 'Close' : '+ Add Event'}
          </button>
        ) : null}
      </div>

      {builderOpen ? (
        <div className="swimlane-builder">
          <label className="swimlane-field">
            <span>Type</span>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value as typeof eventType)}
            >
              <option value="windfall">Windfall / Inheritance</option>
              <option value="property">Property Asset</option>
              <option value="sabbatical">Sabbatical / Phase Shift</option>
              <option value="retire">Retire at Age</option>
            </select>
          </label>
          <label className="swimlane-field">
            <span>Age</span>
            <input
              type="number"
              min={18}
              max={95}
              value={eventAge}
              onChange={(e) => setEventAge(Number(e.target.value) || 35)}
            />
          </label>
          {eventType === 'windfall' || eventType === 'property' ? (
            <label className="swimlane-field">
              <span>Amount</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={eventAmount}
                onChange={(e) => setEventAmount(Number(e.target.value) || 0)}
              />
            </label>
          ) : null}
          <button type="button" className="primary-button compact-button" onClick={handleInsert}>
            Insert &amp; Run
          </button>
        </div>
      ) : null}

      <div className="swimlanes-rows">
        {tracks.map((track) => (
          <div key={track.title} className="swimlane-row">
            <span className="swimlane-row-label" title={track.title}>
              {track.title}
            </span>
            <div className="swimlane-track">
              {track.segments.map((seg) => {
                const leftPct = (seg.startIndex / totalSteps) * 100;
                const widthPct = Math.max(2, ((seg.endIndex - seg.startIndex + 1) / totalSteps) * 100);
                const isActive =
                  inspectedStepIndex !== null &&
                  inspectedStepIndex >= seg.startIndex &&
                  inspectedStepIndex <= seg.endIndex;
                return (
                  <button
                    key={`${seg.id}-${seg.startIndex}`}
                    type="button"
                    className={`swimlane-seg tone-${seg.tone}${isActive ? ' active' : ''}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    onClick={() => onSelectStep(seg.startIndex)}
                    title={`${seg.label}: Age ${formatAge(seg.startAge)}–${formatAge(seg.endAge)}`}
                  >
                    <span className="swimlane-seg-label">{seg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
