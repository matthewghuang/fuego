import { isRecord } from '../engine/guards';
import type { ParamDefinition, ParamValues, SimulationResult } from '../engine/types';

const SETTINGS_KEY = 'fuego:settings:v1';
const BUFFER_KEY = 'fuego:buffer:v1';
const CUSTOM_PRESETS_KEY = 'fuego:customPresets:v1';
const LAST_RUN_KEY = 'fuego:lastRun:v1';
const PARAM_STORE_KEY = 'fuego:paramValues:v1';

export type ThemeMode = 'dark' | 'light';

export interface EditorSettings {
  theme: ThemeMode;
  fontSize: number;
}

export interface SavedPreset {
  id: string;
  name: string;
  description?: string;
  code: string;
  createdAt: string;
}

export interface BufferState {
  code: string;
  presetId: string;
}

export interface StoredRun {
  result: SimulationResult;
  elapsedMs: number;
  ranAt: string;
  code: string;
  runs: number;
}

export interface ScenarioBundle {
  app: 'fuego';
  version: 1;
  name: string;
  exportedAt: string;
  scenario: { name: string; code: string };
  params?: ParamValues;
  settings?: Partial<EditorSettings>;
}

export interface ParsedBundle {
  code: string;
  name?: string;
  params?: ParamValues;
  settings?: Partial<EditorSettings>;
}

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Stable 32-bit FNV-1a hash used to key per-script control values. */
export function hashCode(code: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < code.length; index++) {
    hash ^= code.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function sanitizeSettings(raw: unknown): Partial<EditorSettings> {
  if (!isRecord(raw)) return {};
  const settings: Partial<EditorSettings> = {};
  if (raw.theme === 'dark' || raw.theme === 'light') settings.theme = raw.theme;
  if (typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)) {
    settings.fontSize = Math.min(24, Math.max(9, Math.round(raw.fontSize)));
  }
  return settings;
}

export function loadSettings(): EditorSettings {
  const saved = sanitizeSettings(readJson(SETTINGS_KEY));
  const documentTheme =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
      ? 'light'
      : 'dark';
  return {
    theme: saved.theme ?? documentTheme,
    fontSize: saved.fontSize ?? 13,
  };
}

export function saveSettings(settings: EditorSettings): void {
  writeJson(SETTINGS_KEY, settings);
}

export function loadBuffer(): BufferState | null {
  const raw = readJson(BUFFER_KEY);
  if (!isRecord(raw) || typeof raw.code !== 'string' || typeof raw.presetId !== 'string') return null;
  return { code: raw.code, presetId: raw.presetId };
}

export function saveBuffer(buffer: BufferState): void {
  writeJson(BUFFER_KEY, buffer);
}

export function loadSavedPresets(): SavedPreset[] {
  const raw = readJson(CUSTOM_PRESETS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!isRecord(item)) return [];
    if (
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.code !== 'string'
    ) {
      return [];
    }
    return [
      {
        id: item.id,
        name: item.name,
        code: item.code,
        ...(typeof item.description === 'string' ? { description: item.description } : {}),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      },
    ];
  });
}

export function saveSavedPresets(presets: SavedPreset[]): void {
  writeJson(CUSTOM_PRESETS_KEY, presets);
}

function isSimulationResult(value: unknown): value is SimulationResult {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.steps) || !isRecord(value.summary)) return false;
  if (!Array.isArray(value.paramDefinitions) || !isRecord(value.paramValues)) return false;
  return true;
}

export function loadLastRun(): StoredRun | null {
  const raw = readJson(LAST_RUN_KEY);
  if (!isRecord(raw)) return null;
  if (typeof raw.code !== 'string' || typeof raw.ranAt !== 'string') return null;
  if (!isSimulationResult(raw.result)) return null;
  return {
    result: raw.result,
    elapsedMs: typeof raw.elapsedMs === 'number' ? raw.elapsedMs : 0,
    ranAt: raw.ranAt,
    code: raw.code,
    runs: typeof raw.runs === 'number' ? raw.runs : 1,
  };
}

export function saveLastRun(run: StoredRun): void {
  writeJson(LAST_RUN_KEY, run);
}

function sanitizeParamValues(raw: unknown): ParamValues {
  const values: ParamValues = {};
  if (!isRecord(raw)) return values;
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
      if (typeof value !== 'number' || Number.isFinite(value)) values[id] = value;
    }
  }
  return values;
}

function loadParamStore(): Record<string, ParamValues> {
  const raw = readJson(PARAM_STORE_KEY);
  const store: Record<string, ParamValues> = {};
  if (!isRecord(raw)) return store;
  for (const [key, value] of Object.entries(raw)) {
    store[key] = sanitizeParamValues(value);
  }
  return store;
}

/** Loads saved control values for a script storage key, or an empty map. */
export function loadParamValues(storageKey: string): ParamValues {
  const store = loadParamStore();
  return { ...(store[storageKey] ?? {}) };
}

export function saveParamValues(storageKey: string, values: ParamValues): void {
  const store = loadParamStore();
  store[storageKey] = { ...values };
  writeJson(PARAM_STORE_KEY, store);
}

export function clearParamValues(storageKey: string): void {
  const store = loadParamStore();
  delete store[storageKey];
  writeJson(PARAM_STORE_KEY, store);
}

export function createScenarioBundle(input: {
  name: string;
  code: string;
  params: ParamValues;
  settings: EditorSettings;
}): ScenarioBundle {
  return {
    app: 'fuego',
    version: 1,
    name: input.name,
    exportedAt: new Date().toISOString(),
    scenario: { name: input.name, code: input.code },
    params: { ...input.params },
    settings: { ...input.settings },
  };
}

/** Parses a .json scenario bundle produced by createScenarioBundle. */
export function parseScenarioBundle(text: string): ParsedBundle | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  const scenario = raw.scenario;
  let code: string | undefined;
  let name: string | undefined;
  if (isRecord(scenario) && typeof scenario.code === 'string') {
    code = scenario.code;
    if (typeof scenario.name === 'string') name = scenario.name;
  } else if (typeof raw.code === 'string') {
    code = raw.code;
  }
  if (code === undefined) return null;
  if (name === undefined && typeof raw.name === 'string') name = raw.name;
  return {
    code,
    ...(name !== undefined ? { name } : {}),
    ...(isRecord(raw.params) ? { params: sanitizeParamValues(raw.params) } : {}),
    ...(isRecord(raw.settings) ? { settings: sanitizeSettings(raw.settings) } : {}),
  };
}

export function defaultValuesFromDefinitions(definitions: ParamDefinition[]): ParamValues {
  const values: ParamValues = {};
  for (const definition of definitions) values[definition.id] = definition.default;
  return values;
}
