import { useState, type ChangeEvent, type ReactNode } from 'react';
import type { ParamDefinition, ParamValue, ParamValues } from '../engine/types';
import { formatCurrencyInput, formatNumber } from '../lib/format';
import { ChevronDownIcon, ResetIcon, SearchIcon, SlidersIcon } from './Icons';

interface ParamControlsProps {
  definitions: ParamDefinition[];
  values: ParamValues;
  onChange: (id: string, value: ParamValue) => void;
  onReset: () => void;
  embedded?: boolean;
}

interface ParamGroup {
  name: string;
  items: ParamDefinition[];
}

function isVisible(definition: ParamDefinition, values: ParamValues): boolean {
  if (!definition.showIf) return true;
  return Object.entries(definition.showIf).every(([key, expected]) => values[key] === expected);
}

function decimalsForStep(step: number | undefined, minimum: number = 0): number {
  if (step === undefined || step <= 0) return minimum;
  return Math.max(minimum, Math.min(6, Math.ceil(-Math.log10(step))));
}

function clampNumber(value: number, min: number | undefined, max: number | undefined): number {
  let result = value;
  if (min !== undefined) result = Math.max(min, result);
  if (max !== undefined) result = Math.min(max, result);
  return result;
}

interface NumericFieldProps {
  definition: ParamDefinition;
  value: number;
  onChange: (value: number) => void;
}

function NumericField({ definition, value, onChange }: NumericFieldProps) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const id = `param-${definition.id}`;
  const isPercent = definition.type === 'percent';
  const isCurrency = definition.type === 'currency';
  const decimals = decimalsForStep(definition.step, 0);
  // Percent min/max/step/default are script fractions (0.04), while the UI
  // edits percent points (4). Show at least one decimal: 4.0%.
  const percentDecimals = definition.step
    ? Math.max(1, Math.min(4, Math.ceil(-Math.log10(definition.step * 100))))
    : 1;

  let display: string;
  if (isPercent) {
    display = `${(value * 100).toFixed(percentDecimals)}%`;
  } else if (isCurrency) {
    display = formatCurrencyInput(value, definition.currency ?? 'CAD');
  } else {
    display = `${formatNumber(value, decimals)}${definition.unit ? ` ${definition.unit}` : ''}`;
  }

  const editable = isPercent ? (value * 100).toFixed(percentDecimals) : String(value);
  const suffix = isCurrency ? (definition.currency ?? 'CAD') : isPercent ? '%' : definition.unit ?? '';

  const handleFocus = () => {
    setEditing(true);
    setDirty(false);
    setText(editable);
  };

  const commitText = (raw: string, allowClamp: boolean) => {
    const cleaned = raw.replace(/,/g, '').trim();
    if (cleaned.length === 0) return;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;
    const rate = isPercent ? parsed / 100 : parsed;
    const clamped = clampNumber(rate, definition.min, definition.max);
    // While actively typing, don't commit out-of-range partial numbers (e.g. "9" on min 50000);
    // wait for blur or Enter to clamp.
    if (!allowClamp && Math.abs(clamped - rate) > 1e-9) return;
    if (Math.abs(clamped - value) < 1e-9) return;
    onChange(clamped);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setText(raw);
    setDirty(true);
    commitText(raw, false);
  };

  const handleBlur = () => {
    setEditing(false);
    if (dirty && text.trim().length > 0) commitText(text, true);
    setDirty(false);
  };
  return (
    <div className="numeric-field">
      <input
        id={id}
        className="text-input numeric-input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        aria-label={definition.label}
        value={editing ? text : display}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setEditing(false);
            setText(editable);
            event.currentTarget.blur();
          }
        }}
      />
      {suffix && editing ? <span className="input-suffix">{suffix}</span> : null}
    </div>
  );
}

function renderControl(
  definition: ParamDefinition,
  values: ParamValues,
  onChange: (id: string, value: ParamValue) => void,
): ReactNode {
  const id = `param-${definition.id}`;
  const rawValue = values[definition.id] ?? definition.default;

  switch (definition.type) {
    case 'toggle':
      return (
        <label className="switch" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            role="switch"
            checked={Boolean(rawValue)}
            onChange={(event) => onChange(definition.id, event.target.checked)}
          />
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
          <span className="switch-text">{rawValue ? 'On' : 'Off'}</span>
        </label>
      );
    case 'slider': {
      const numberValue = Number(rawValue);
      const min = definition.min ?? 0;
      const max = definition.max ?? 100;
      const step = definition.step ?? (max - min) / 100;
      const decimals = decimalsForStep(step, 0);
      const readout = `${formatNumber(numberValue, decimals)}${definition.unit ? ` ${definition.unit}` : ''}`;
      return (
        <div className="slider-field">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={numberValue}
            aria-label={definition.label}
            aria-valuetext={readout}
            onChange={(event) => onChange(definition.id, Number(event.target.value))}
          />
          <output className="slider-readout" htmlFor={id}>
            {readout}
          </output>
        </div>
      );
    }
    case 'select': {
      const options = definition.options ?? [];
      const selectedIndex = Math.max(
        0,
        options.findIndex((option) => option.value === rawValue),
      );
      return (
        <select
          id={id}
          className="select-input"
          value={String(selectedIndex)}
          onChange={(event) => {
            const option = options[Number(event.target.value)];
            if (option) onChange(definition.id, option.value);
          }}
        >
          {options.map((option, index) => (
            <option key={`${definition.id}-${index}`} value={String(index)}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }
    case 'text':
      return (
        <input
          id={id}
          className="text-input"
          type="text"
          value={String(rawValue)}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange(definition.id, event.target.value)}
        />
      );
    case 'number':
    case 'currency':
    case 'percent':
      return (
        <NumericField
          definition={definition}
          value={Number(rawValue)}
          onChange={(value) => onChange(definition.id, value)}
        />
      );
  }
}

/** Collapsible, group-accordion Controls panel generated from config.params. */
export function ParamControls({
  definitions,
  values,
  onChange,
  onReset,
  embedded = false,
}: ParamControlsProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');

  if (definitions.length === 0) {
    if (!embedded) return null;
    return (
      <div className="controls-empty-pane">
        <SlidersIcon size={22} />
        <h3>No interactive controls defined</h3>
        <p>
          Add a <code>params</code> array to <code>config</code> in the Code tab to generate live
          sliders, currency inputs, and toggles here.
        </p>
      </div>
    );
  }

  const normalizedSearch = search.trim().toLowerCase();
  const groups: ParamGroup[] = [];
  for (const definition of definitions) {
    if (!isVisible(definition, values)) continue;
    if (
      normalizedSearch &&
      !definition.label.toLowerCase().includes(normalizedSearch) &&
      !(definition.description ?? '').toLowerCase().includes(normalizedSearch) &&
      !(definition.group ?? '').toLowerCase().includes(normalizedSearch)
    ) {
      continue;
    }
    const name = definition.group ?? 'Controls';
    const group = groups.find((item) => item.name === name);
    if (group) group.items.push(definition);
    else groups.push({ name, items: [definition] });
  }
  const visibleCount = groups.reduce((total, group) => total + group.items.length, 0);
  const modifiedCount = definitions.filter(
    (definition) => values[definition.id] !== definition.default,
  ).length;
  const modified = modifiedCount > 0;

  return (
    <section
      className={embedded ? 'controls-panel controls-embedded' : 'controls-panel'}
      aria-label="Scenario controls"
    >
      <div className="controls-header">
        {embedded ? (
          <div className="controls-embedded-heading">
            <SlidersIcon size={15} />
            <span className="controls-title">Scenario controls</span>
            <span className="controls-count">{visibleCount}</span>
            {modified ? <span className="controls-modified-badge">{modifiedCount} edited</span> : null}
          </div>
        ) : (
          <button
            type="button"
            className="controls-toggle"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((current) => !current)}
          >
            <ChevronDownIcon
              size={16}
              className={collapsed ? 'chevron chevron-collapsed' : 'chevron'}
            />
            <SlidersIcon size={16} />
            <span className="controls-title">Scenario controls</span>
            <span className="controls-count">
              {visibleCount === definitions.length
                ? `${definitions.length}`
                : `${visibleCount} of ${definitions.length}`}
            </span>
          </button>
        )}
        <button
          type="button"
          className="ghost-button controls-reset"
          onClick={onReset}
          disabled={!modified}
          title="Reset every control to its script default"
        >
          <ResetIcon size={14} />
          Reset
        </button>
      </div>

      {embedded && definitions.length >= 6 ? (
        <div className="controls-search-bar">
          <SearchIcon size={13} />
          <input
            type="text"
            className="controls-search-input"
            placeholder="Filter controls…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Filter controls"
          />
        </div>
      ) : null}

      {embedded || !collapsed ? (
        <div className="controls-body">
          {groups.length === 0 ? (
            <p className="controls-empty">
              {normalizedSearch
                ? `No controls match "${search}".`
                : 'No controls match the current toggle or select values.'}
            </p>
          ) : (
            groups.map((group) => {
              const closed = !normalizedSearch && closedGroups[group.name] === true;
              return (
                <div className="control-group" key={group.name}>
                  <button
                    type="button"
                    className="control-group-header"
                    aria-expanded={!closed}
                    onClick={() =>
                      setClosedGroups((current) => ({ ...current, [group.name]: !closed }))
                    }
                  >
                    <ChevronDownIcon
                      size={14}
                      className={closed ? 'chevron chevron-collapsed' : 'chevron'}
                    />
                    <span>{group.name}</span>
                    <span className="control-group-count">{group.items.length}</span>
                  </button>
                  {!closed ? (
                    <div className={embedded ? 'control-grid control-grid-single' : 'control-grid'}>
                      {group.items.map((definition) => {
                        const isDirty = values[definition.id] !== definition.default;
                        return (
                          <div className="param-field" key={definition.id}>
                            <label className="param-label" htmlFor={`param-${definition.id}`}>
                              <span>{definition.label}</span>
                              {isDirty ? (
                                <span className="param-dirty-dot" title="Modified from script default" />
                              ) : null}
                            </label>
                            {renderControl(definition, values, onChange)}
                            {definition.description ? (
                              <p className="param-description">{definition.description}</p>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
          <p className="controls-hint">
            Changes save automatically per script and re-run live in the Web Worker.
          </p>
        </div>
      ) : null}
    </section>
  );
}
