import { clamp } from './finance';
import { isRecord } from './guards';
import type {
  ParamDefinition,
  ParamOption,
  ParamType,
  ParamValue,
  ParamValues,
} from './types';

const PARAM_TYPES: Record<string, true> = {
  toggle: true,
  number: true,
  slider: true,
  currency: true,
  percent: true,
  select: true,
  text: true,
};

const NUMERIC_TYPES: Record<string, true> = {
  number: true,
  slider: true,
  currency: true,
  percent: true,
};

function readNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

function readOptionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${label} must be a string.`);
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readOptionalNumber(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return value;
}

function readScalar(value: unknown, label: string): ParamValue {
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error(`${label} must be a finite number.`);
    }
    return value;
  }
  throw new Error(`${label} must be a boolean, number, or string.`);
}

function readOptions(raw: unknown, label: string): ParamOption[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${label}.options must be a non-empty array of { label, value } options.`);
  }
  return raw.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${label}.options[${index}] must be an object.`);
    return {
      label: readNonEmptyString(item.label, `${label}.options[${index}].label`),
      value: readScalar(item.value, `${label}.options[${index}].value`),
    };
  });
}

/**
 * Validates config.params and returns canonical definitions with defaults,
 * ranges, options, and showIf maps normalized.
 */
export function normalizeParamDefinitions(
  input: unknown,
  reportingCurrency: string,
): ParamDefinition[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error('config.params must be an array of parameter definitions.');

  const definitions: ParamDefinition[] = [];
  const ids = new Set<string>();

  input.forEach((raw, index) => {
    const labelPrefix = `config.params[${index}]`;
    if (!isRecord(raw)) throw new Error(`${labelPrefix} must be an object.`);
    const id = readNonEmptyString(raw.id, `${labelPrefix}.id`);
    if (ids.has(id)) throw new Error(`Duplicate parameter id "${id}".`);
    ids.add(id);

    const typeRaw = raw.type;
    if (typeof typeRaw !== 'string' || !PARAM_TYPES[typeRaw]) {
      throw new Error(
        `${labelPrefix}.type must be "toggle", "number", "slider", "currency", "percent", "select", or "text".`,
      );
    }
    const type = typeRaw as ParamType;
    const label = readNonEmptyString(raw.label, `${labelPrefix}.label`);
    const description = readOptionalString(raw.description, `${labelPrefix}.description`);
    const group = readOptionalString(raw.group, `${labelPrefix}.group`);
    const unit = readOptionalString(raw.unit, `${labelPrefix}.unit`);

    const definition: ParamDefinition = {
      id,
      type,
      label,
      default: false,
      ...(description !== undefined ? { description } : {}),
      ...(group !== undefined ? { group } : {}),
      ...(unit !== undefined ? { unit } : {}),
    };

    if (type === 'toggle') {
      if (typeof raw.default !== 'boolean') {
        throw new Error(`${labelPrefix}.default must be true or false for a toggle.`);
      }
      definition.default = raw.default;
    } else if (NUMERIC_TYPES[type]) {
      let min = readOptionalNumber(raw.min, `${labelPrefix}.min`);
      let max = readOptionalNumber(raw.max, `${labelPrefix}.max`);
      let step = readOptionalNumber(raw.step, `${labelPrefix}.step`);

      if (type === 'slider') {
        min = min ?? 0;
        max = max ?? 100;
        step = step ?? (max - min) / 100;
      }
      if (min !== undefined && max !== undefined && max <= min) {
        throw new Error(`${labelPrefix}.max must be greater than min.`);
      }
      if (step !== undefined && step <= 0) {
        throw new Error(`${labelPrefix}.step must be greater than zero.`);
      }
      const defaultValue = readOptionalNumber(raw.default, `${labelPrefix}.default`);
      if (defaultValue === undefined) throw new Error(`${labelPrefix}.default is required.`);
      if (min !== undefined && defaultValue < min) {
        throw new Error(`${labelPrefix}.default must be at least min (${min}).`);
      }
      if (max !== undefined && defaultValue > max) {
        throw new Error(`${labelPrefix}.default must be at most max (${max}).`);
      }
      definition.default = defaultValue;
      if (min !== undefined) definition.min = min;
      if (max !== undefined) definition.max = max;
      if (step !== undefined) definition.step = step;
    } else if (type === 'select') {
      const options = readOptions(raw.options, labelPrefix);
      const defaultValue = readScalar(raw.default, `${labelPrefix}.default`);
      if (!options.some((option) => option.value === defaultValue)) {
        throw new Error(`${labelPrefix}.default must exactly match one of options[].value.`);
      }
      definition.default = defaultValue;
      definition.options = options;
    } else {
      // text
      if (typeof raw.default !== 'string') {
        throw new Error(`${labelPrefix}.default must be a string for a text parameter.`);
      }
      definition.default = raw.default;
    }

    if (type === 'currency') {
      const currencyRaw = raw.currency === undefined ? reportingCurrency : raw.currency;
      if (typeof currencyRaw !== 'string' || !/^[A-Za-z]{3}$/.test(currencyRaw.trim())) {
        throw new Error(`${labelPrefix}.currency must be a three-letter currency code.`);
      }
      definition.currency = currencyRaw.trim().toUpperCase();
    }

    if (raw.showIf !== undefined) {
      if (!isRecord(raw.showIf)) throw new Error(`${labelPrefix}.showIf must be an object.`);
      const conditions: Record<string, ParamValue> = {};
      for (const [key, value] of Object.entries(raw.showIf)) {
        if (key.trim().length === 0) throw new Error(`${labelPrefix}.showIf keys must be parameter ids.`);
        conditions[key] = readScalar(value, `${labelPrefix}.showIf.${key}`);
      }
      definition.showIf = conditions;
    }

    definitions.push(definition);
  });

  for (const definition of definitions) {
    if (!definition.showIf) continue;
    for (const key of Object.keys(definition.showIf)) {
      if (!ids.has(key)) {
        throw new Error(
          `config.params "${definition.id}".showIf references unknown parameter "${key}".`,
        );
      }
    }
  }

  return definitions;
}

function coerceParamValue(definition: ParamDefinition, raw: unknown): ParamValue | undefined {
  switch (definition.type) {
    case 'toggle': {
      if (typeof raw === 'boolean') return raw;
      if (raw === 1 || raw === 'true') return true;
      if (raw === 0 || raw === 'false') return false;
      return undefined;
    }
    case 'number':
    case 'slider':
    case 'currency':
    case 'percent': {
      let value: number;
      if (typeof raw === 'number') {
        value = raw;
      } else if (typeof raw === 'string' && raw.trim().length > 0) {
        value = Number(raw);
      } else {
        return undefined;
      }
      if (!Number.isFinite(value)) return undefined;
      if (definition.min !== undefined || definition.max !== undefined) {
        value = clamp(value, definition.min ?? -Infinity, definition.max ?? Infinity);
      }
      if (definition.type === 'slider' && definition.step !== undefined && definition.step > 0) {
        const base = definition.min ?? 0;
        value =
          base + Math.round((value - base) / definition.step) * definition.step;
        value = Number(value.toFixed(10));
        if (definition.min !== undefined || definition.max !== undefined) {
          value = clamp(value, definition.min ?? -Infinity, definition.max ?? Infinity);
        }
      }
      return value;
    }
    case 'select': {
      const options = definition.options ?? [];
      const exact = options.find((option) => option.value === raw);
      if (exact) return exact.value;
      const loose = options.find((option) => String(option.value) === String(raw));
      return loose?.value;
    }
    case 'text': {
      if (typeof raw === 'string') return raw;
      if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
      return undefined;
    }
  }
}

/**
 * Merges provided overrides with defaults. Unknown ids are ignored; invalid
 * override values fall back to the parameter's default; numeric overrides are
 * clamped to min/max.
 */
export function resolveParamValues(
  definitions: ParamDefinition[],
  overrides?: ParamValues,
): ParamValues {
  if (overrides !== undefined && !isRecord(overrides)) {
    throw new Error('params overrides must be an object keyed by parameter id.');
  }
  const resolved: ParamValues = {};
  for (const definition of definitions) {
    let value: ParamValue = definition.default;
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, definition.id)) {
      const candidate = overrides[definition.id];
      if (candidate !== undefined) {
        const coerced = coerceParamValue(definition, candidate);
        if (coerced !== undefined) value = coerced;
      }
    }
    resolved[definition.id] = value;
  }
  return resolved;
}
