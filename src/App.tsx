import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import {
  EditorPane,
  type EditorJumpTarget,
  type LeftPaneTab,
} from './components/EditorPane';
import { GoalSeekModal } from './components/GoalSeekModal';
import {
  CheckIcon,
  FlameIcon,
  MoonIcon,
  PanelLeftIcon,
  SearchIcon,
  ShareIcon,
  SunIcon,
} from './components/Icons';
import {
  ResultsPane,
  type PinnedBaseline,
  type ResultsTab,
} from './components/ResultsPane';
import { ScenarioModal } from './components/ScenarioModal';
import type {
  ParamDefinition,
  ParamValue,
  ParamValues,
  ScriptErrorInfo,
  SensitivityResult,
  SimStep,
  SimulationSummary,
  WorkerRunRequest,
  WorkerRunResponse,
} from './engine/types';
import { exportStepsToCsv } from './lib/csv';
import { downloadText } from './lib/download';
import { formatAge } from './lib/format';
import { extractTimelineMilestones } from './lib/insights';
import type { DisplayBasis } from './lib/money';
import { buildShareUrl, decodeSharedScenario } from './lib/share';
import {
  clearParamValues,
  createScenarioBundle,
  defaultValuesFromDefinitions,
  hashCode,
  loadBuffer,
  loadLastRun,
  loadParamValues,
  loadSavedPresets,
  loadSettings,
  parseScenarioBundle,
  saveBuffer,
  saveLastRun,
  saveParamValues,
  saveSavedPresets,
  saveSettings,
  type EditorSettings,
  type SavedPreset,
  type StoredRun,
} from './lib/storage';
import type { CodeAgeRange } from './scripting/codeActions';
import { DEFAULT_PRESET_ID, PRESETS } from './scripting/presets';

const CUSTOM_BUFFER_ID = '__buffer__';
const RUN_OPTIONS = [1, 100, 1000];
const SPLITTER_MIN = 26;
const SPLITTER_MAX = 66;

interface InitialState {
  settings: EditorSettings;
  savedPresets: SavedPreset[];
  code: string;
  presetId: string;
  paramValues: ParamValues;
  lastRun: StoredRun | null;
  runs: number;
  timeoutSeconds: number;
}

function defaultTimeoutForRuns(runs: number): number {
  if (runs === 1) return 3;
  if (runs === 100) return 15;
  return 60;
}

function paramStorageKey(code: string, presetId: string): string {
  return presetId === CUSTOM_BUFFER_ID ? `code:${hashCode(code)}` : `preset:${presetId}`;
}

function findPreset(id: string, savedPresets: SavedPreset[]) {
  return PRESETS.find((preset) => preset.id === id) ?? savedPresets.find((preset) => preset.id === id);
}

function createInitialState(): InitialState {
  const settings = loadSettings();
  const savedPresets = loadSavedPresets();
  const buffer = loadBuffer();
  const lastRun = loadLastRun();
  const fallback = PRESETS.find((preset) => preset.id === DEFAULT_PRESET_ID) ?? PRESETS[0];
  const knownIds = new Set<string>([
    ...PRESETS.map((preset) => preset.id),
    ...savedPresets.map((preset) => preset.id),
    CUSTOM_BUFFER_ID,
  ]);

  let code = buffer?.code ?? fallback.code;
  let presetId = buffer?.presetId ?? fallback.id;
  if (!knownIds.has(presetId)) presetId = CUSTOM_BUFFER_ID;
  if (typeof code !== 'string') {
    code = fallback.code;
    presetId = fallback.id;
  }

  const runs = lastRun && RUN_OPTIONS.includes(lastRun.runs) ? lastRun.runs : 1;
  let timeoutSeconds = defaultTimeoutForRuns(runs);
  const savedTimeout = window.localStorage.getItem('fuego:timeout:v1');
  if (savedTimeout !== null) {
    const parsed = Number(savedTimeout);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 300) timeoutSeconds = Math.round(parsed);
  }

  return {
    settings,
    savedPresets,
    code,
    presetId,
    paramValues: loadParamValues(paramStorageKey(code, presetId)),
    lastRun,
    runs,
    timeoutSeconds,
  };
}

interface ExecuteOverrides {
  code?: string;
  params?: ParamValues;
  runs?: number;
  timeoutSeconds?: number;
}

export function App() {
  const [initial] = useState<InitialState>(createInitialState);
  const [settings, setSettings] = useState<EditorSettings>(initial.settings);
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(initial.savedPresets);
  const [presetId, setPresetId] = useState<string>(initial.presetId);
  const [code, setCode] = useState<string>(initial.code);
  const [paramValues, setParamValues] = useState<ParamValues>(initial.paramValues);
  const [lastRun, setLastRun] = useState<StoredRun | null>(initial.lastRun);
  const [error, setError] = useState<ScriptErrorInfo | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [runs, setRuns] = useState<number>(initial.runs);
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(initial.timeoutSeconds);
  const [leftPct, setLeftPct] = useState(38);

  // Studio UX state
  const [leftTab, setLeftTab] = useState<LeftPaneTab>('controls');
  const [resultsTab, setResultsTab] = useState<ResultsTab>('overview');
  const [displayBasis, setDisplayBasis] = useState<DisplayBasis>('real');
  const [scrubIndex, setScrubIndex] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [exploreMode, setExploreMode] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'library' | 'wizard'>('library');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [goalSeekOpen, setGoalSeekOpen] = useState(false);
  const [cursorAgeRange, setCursorAgeRange] = useState<CodeAgeRange | null>(null);
  const [baseline, setBaseline] = useState<PinnedBaseline | null>(null);
  const [sensitivity, setSensitivity] = useState<SensitivityResult | null>(null);
  const [sensitivityRunning, setSensitivityRunning] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<EditorJumpTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const codeRef = useRef(code);
  const paramValuesRef = useRef(paramValues);
  const runsRef = useRef(runs);
  const timeoutRef = useRef(timeoutSeconds);
  const settingsRef = useRef(settings);
  const savedPresetsRef = useRef(savedPresets);
  const presetIdRef = useRef(presetId);
  const runningRef = useRef(running);
  const workerRef = useRef<Worker | null>(null);
  const sensWorkerRef = useRef<Worker | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const tickerRef = useRef<number | null>(null);
  const autoRunTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const runTokenRef = useRef(0);
  const sensTokenRef = useRef(0);
  const runStartRef = useRef(0);
  const initialRunStartedRef = useRef(false);
  const workspaceRef = useRef<HTMLElement>(null);
  const draggingRef = useRef(false);

  codeRef.current = code;
  paramValuesRef.current = paramValues;
  runsRef.current = runs;
  timeoutRef.current = timeoutSeconds;
  settingsRef.current = settings;
  savedPresetsRef.current = savedPresets;
  presetIdRef.current = presetId;
  runningRef.current = running;

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }

  function clearDeadline() {
    if (deadlineRef.current !== null) {
      window.clearTimeout(deadlineRef.current);
      deadlineRef.current = null;
    }
  }

  function clearTicker() {
    if (tickerRef.current !== null) {
      window.clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
  }

  function clearAutoRun() {
    if (autoRunTimerRef.current !== null) {
      window.clearTimeout(autoRunTimerRef.current);
      autoRunTimerRef.current = null;
    }
  }

  function terminateWorker() {
    const worker = workerRef.current;
    workerRef.current = null;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }

  function terminateSensitivityWorker() {
    const worker = sensWorkerRef.current;
    sensWorkerRef.current = null;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  }

  function executeRun(overrides: ExecuteOverrides = {}) {
    const runCode = overrides.code ?? codeRef.current;
    const runParams = overrides.params ?? paramValuesRef.current;
    const runRuns = overrides.runs ?? runsRef.current;
    const runTimeoutSeconds = overrides.timeoutSeconds ?? timeoutRef.current;

    clearAutoRun();
    terminateWorker();
    clearDeadline();
    clearTicker();

    const token = ++runTokenRef.current;
    const startedAt = performance.now();
    runStartRef.current = startedAt;
    setRunning(true);
    setElapsedMs(0);
    setError(null);

    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker/simulation.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch (caught) {
      setRunning(false);
      setError({
        name: 'WorkerError',
        message:
          caught instanceof Error
            ? caught.message
            : 'Could not start the simulation Web Worker in this browser.',
      });
      return;
    }
    workerRef.current = worker;

    const finish = () => {
      clearDeadline();
      clearTicker();
      if (workerRef.current === worker) {
        workerRef.current = null;
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      }
    };

    tickerRef.current = window.setInterval(() => {
      if (token === runTokenRef.current) setElapsedMs(performance.now() - startedAt);
    }, 100);

    deadlineRef.current = window.setTimeout(
      () => {
        if (token !== runTokenRef.current) return;
        finish();
        setRunning(false);
        setElapsedMs(performance.now() - startedAt);
        setError({
          name: 'TimeoutError',
          message: `Execution exceeded the ${runTimeoutSeconds}s timeout. The Web Worker was terminated.`,
        });
      },
      Math.max(1, runTimeoutSeconds) * 1000,
    );

    worker.onmessage = (event: MessageEvent<WorkerRunResponse>) => {
      const data = event.data;
      if (!data || data.requestId !== token || token !== runTokenRef.current) return;
      finish();
      const elapsed = performance.now() - startedAt;
      setRunning(false);
      setElapsedMs(elapsed);

      if (data.type === 'result') {
        setError(null);
        const stored: StoredRun = {
          result: data.result,
          elapsedMs: elapsed,
          ranAt: new Date().toISOString(),
          code: runCode,
          runs: runRuns,
        };
        setLastRun(stored);
        saveLastRun(stored);

        const unchangedSinceStart =
          JSON.stringify(paramValuesRef.current) === JSON.stringify(runParams);
        if (codeRef.current === runCode && unchangedSinceStart) {
          paramValuesRef.current = data.result.paramValues;
          setParamValues(data.result.paramValues);
        }
      } else if (data.type === 'error') {
        setError(data.error);
      }
    };

    worker.onerror = (event) => {
      if (token !== runTokenRef.current) return;
      finish();
      setRunning(false);
      setElapsedMs(performance.now() - startedAt);
      setError({
        name: 'WorkerError',
        message: event.message || 'The simulation Web Worker crashed or could not load.',
      });
    };

    worker.onmessageerror = () => {
      if (token !== runTokenRef.current) return;
      finish();
      setRunning(false);
      setElapsedMs(performance.now() - startedAt);
      setError({
        name: 'WorkerError',
        message: 'The simulation Web Worker returned a message that could not be deserialized.',
      });
    };

    const request: WorkerRunRequest = {
      type: 'run',
      requestId: token,
      code: runCode,
      runs: runRuns,
      ...(Object.keys(runParams).length > 0 ? { params: runParams } : {}),
    };
    worker.postMessage(request);
  }

  function handleRunSensitivity() {
    terminateSensitivityWorker();
    const token = ++sensTokenRef.current;
    setSensitivityRunning(true);

    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker/simulation.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      setSensitivityRunning(false);
      showToast('Could not start sensitivity worker.');
      return;
    }
    sensWorkerRef.current = worker;

    const cleanup = () => {
      if (sensWorkerRef.current === worker) {
        sensWorkerRef.current = null;
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      }
    };

    const timeout = window.setTimeout(() => {
      if (token !== sensTokenRef.current) return;
      cleanup();
      setSensitivityRunning(false);
      showToast('Sensitivity sweep timed out after 30s.');
    }, 30_000);

    worker.onmessage = (event: MessageEvent<WorkerRunResponse>) => {
      const data = event.data;
      if (!data || data.requestId !== token || token !== sensTokenRef.current) return;
      window.clearTimeout(timeout);
      cleanup();
      setSensitivityRunning(false);
      if (data.type === 'sensitivityResult') {
        setSensitivity(data.sensitivity);
      } else if (data.type === 'error') {
        setError(data.error);
      }
    };

    worker.onerror = () => {
      if (token !== sensTokenRef.current) return;
      window.clearTimeout(timeout);
      cleanup();
      setSensitivityRunning(false);
      showToast('Sensitivity worker failed.');
    };

    const request: WorkerRunRequest = {
      type: 'sensitivity',
      requestId: token,
      code: codeRef.current,
      ...(Object.keys(paramValuesRef.current).length > 0 ? { params: paramValuesRef.current } : {}),
    };
    worker.postMessage(request);
  }

  function scheduleAutoRun(delay: number = 200) {
    clearAutoRun();
    autoRunTimerRef.current = window.setTimeout(() => {
      autoRunTimerRef.current = null;
      executeRun();
    }, delay);
  }

  function handleCancel() {
    if (!runningRef.current) return;
    runTokenRef.current += 1;
    terminateWorker();
    clearDeadline();
    clearTicker();
    setRunning(false);
    setElapsedMs(performance.now() - runStartRef.current);
    setError({
      name: 'Cancelled',
      message: 'Run cancelled. The Web Worker was terminated.',
    });
  }

  function handleCodeChange(nextCode: string) {
    if (nextCode === codeRef.current) return;
    codeRef.current = nextCode;
    setCode(nextCode);
    setError(null);
    setSensitivity(null);
    if (presetIdRef.current === CUSTOM_BUFFER_ID) {
      const stored = loadParamValues(paramStorageKey(nextCode, CUSTOM_BUFFER_ID));
      paramValuesRef.current = stored;
      setParamValues(stored);
    }
    saveBuffer({ code: nextCode, presetId: presetIdRef.current });
  }

  function loadScenarioCode(
    id: string,
    nextCode: string,
    nextParams?: ParamValues,
    nextRuns?: number,
  ) {
    clearAutoRun();
    const key = paramStorageKey(nextCode, id);
    const params = nextParams ?? loadParamValues(key);
    if (nextParams) saveParamValues(key, nextParams);

    codeRef.current = nextCode;
    setCode(nextCode);
    paramValuesRef.current = params;
    setParamValues(params);
    presetIdRef.current = id;
    setPresetId(id);
    if (nextRuns !== undefined && RUN_OPTIONS.includes(nextRuns)) {
      runsRef.current = nextRuns;
      setRuns(nextRuns);
    }
    saveBuffer({ code: nextCode, presetId: id });
    setError(null);
    setSensitivity(null);
    executeRun({
      code: nextCode,
      params,
      runs: nextRuns ?? runsRef.current,
      timeoutSeconds: timeoutRef.current,
    });
  }

  function handleSelectPreset(id: string) {
    if (id === CUSTOM_BUFFER_ID) return;
    const preset = findPreset(id, savedPresetsRef.current);
    if (!preset) return;
    loadScenarioCode(id, preset.code);
  }

  function handleResetPreset() {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current) ?? PRESETS[0];
    loadScenarioCode(preset.id, preset.code);
  }

  function createSavedPreset(name: string, nextCode: string, description?: string) {
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const newPreset: SavedPreset = {
      id,
      name,
      ...(description ? { description } : {}),
      code: nextCode,
      createdAt: new Date().toISOString(),
    };
    const next = [...savedPresetsRef.current, newPreset];
    savedPresetsRef.current = next;
    setSavedPresets(next);
    saveSavedPresets(next);
    loadScenarioCode(id, nextCode, {});
    return id;
  }

  function handleSavePreset() {
    const existing = findPreset(presetIdRef.current, savedPresetsRef.current);
    const suggested = existing ? `${existing.name} (copy)` : 'My FIRE scenario';
    const input = window.prompt('Save scenario as preset', suggested);
    if (!input || input.trim().length === 0) return;
    const name = input.trim();
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const newPreset: SavedPreset = {
      id,
      name,
      code: codeRef.current,
      createdAt: new Date().toISOString(),
    };
    const next = [...savedPresetsRef.current, newPreset];
    savedPresetsRef.current = next;
    setSavedPresets(next);
    saveSavedPresets(next);
    saveParamValues(paramStorageKey(codeRef.current, id), { ...paramValuesRef.current });
    presetIdRef.current = id;
    setPresetId(id);
    saveBuffer({ code: codeRef.current, presetId: id });
    showToast(`Saved "${name}".`);
  }

  function handleDeletePresetById(targetId: string) {
    const target = savedPresetsRef.current.find((preset) => preset.id === targetId);
    if (!target) return;
    if (!window.confirm(`Delete saved preset "${target.name}"?`)) return;
    const next = savedPresetsRef.current.filter((preset) => preset.id !== target.id);
    savedPresetsRef.current = next;
    setSavedPresets(next);
    saveSavedPresets(next);
    if (presetIdRef.current === target.id) {
      presetIdRef.current = CUSTOM_BUFFER_ID;
      setPresetId(CUSTOM_BUFFER_ID);
      saveParamValues(paramStorageKey(codeRef.current, CUSTOM_BUFFER_ID), {
        ...paramValuesRef.current,
      });
      saveBuffer({ code: codeRef.current, presetId: CUSTOM_BUFFER_ID });
    }
    showToast(`Deleted "${target.name}".`);
  }

  function handleParamChange(id: string, value: ParamValue) {
    const current = paramValuesRef.current[id];
    if (Object.is(current, value)) return;
    if (
      typeof current === 'number' &&
      typeof value === 'number' &&
      Math.abs(current - value) < 1e-9
    ) {
      return;
    }
    const next = { ...paramValuesRef.current, [id]: value };
    paramValuesRef.current = next;
    setParamValues(next);
    saveParamValues(paramStorageKey(codeRef.current, presetIdRef.current), next);
    setError(null);
    scheduleAutoRun(260);
  }

  function handleParamReset() {
    if (!lastRun) return;
    const defaults = defaultValuesFromDefinitions(lastRun.result.paramDefinitions);
    paramValuesRef.current = defaults;
    setParamValues(defaults);
    clearParamValues(paramStorageKey(codeRef.current, presetIdRef.current));
    setError(null);
    scheduleAutoRun(50);
  }

  function handleRunsChange(nextRuns: number) {
    if (runningRef.current || !RUN_OPTIONS.includes(nextRuns)) return;
    const nextTimeout = defaultTimeoutForRuns(nextRuns);
    runsRef.current = nextRuns;
    setRuns(nextRuns);
    timeoutRef.current = nextTimeout;
    setTimeoutSeconds(nextTimeout);
    window.localStorage.setItem('fuego:timeout:v1', String(nextTimeout));
    setError(null);
    executeRun({ runs: nextRuns, timeoutSeconds: nextTimeout });
  }

  function handleTimeoutChange(nextTimeout: number) {
    timeoutRef.current = nextTimeout;
    setTimeoutSeconds(nextTimeout);
    window.localStorage.setItem('fuego:timeout:v1', String(nextTimeout));
  }

  function handleFontSizeChange(fontSize: number) {
    const next = { ...settingsRef.current, fontSize };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }

  function toggleTheme() {
    const theme: EditorSettings['theme'] = settingsRef.current.theme === 'dark' ? 'light' : 'dark';
    const next: EditorSettings = { ...settingsRef.current, theme };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }

  async function handleShareLink() {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current);
    const url = await buildShareUrl({
      v: 1,
      name: preset?.name ?? 'Shared FIRE Scenario',
      code: codeRef.current,
      params: paramValuesRef.current,
      runs: runsRef.current,
    });
    try {
      window.history.replaceState(null, '', url);
    } catch {
      // Ignore history API restrictions in embedded frames.
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
      showToast('Shareable link copied to clipboard!');
    } catch {
      showToast('Share link written to browser address bar.');
    }
  }

  function handleJumpToError(line: number, column?: number) {
    setExploreMode(false);
    setLeftTab('code');
    setJumpTarget({ line, column, nonce: Date.now() });
  }

  function handlePinBaseline(steps: SimStep[], summary: SimulationSummary) {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current);
    const label = preset?.name ?? 'Current run';
    setBaseline({ label, steps, summary });
    showToast(`Pinned "${label}" as comparison baseline.`);
  }

  function handleExportJs() {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current);
    const slug = (preset?.name ?? 'fuego-scenario')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    downloadText(`${slug || 'fuego-scenario'}.js`, codeRef.current, 'text/javascript;charset=utf-8');
  }

  function handleExportJson() {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current);
    const name = preset?.name ?? 'Custom scenario';
    const currentResult = lastRun?.result;
    const current = codeRef.current === (lastRun?.code ?? '');
    let params: ParamValues = { ...paramValuesRef.current };
    if (currentResult && current) {
      const merged: ParamValues = {};
      for (const definition of currentResult.paramDefinitions) {
        merged[definition.id] = paramValuesRef.current[definition.id] ?? definition.default;
      }
      params = merged;
    }
    const bundle = createScenarioBundle({
      name,
      code: codeRef.current,
      params,
      settings: settingsRef.current,
    });
    downloadText('fuego-scenario.json', JSON.stringify(bundle, null, 2), 'application/json');
  }

  function handleExportCsv() {
    if (!lastRun) return;
    const csv = exportStepsToCsv(lastRun.result.steps);
    if (!csv) return;
    downloadText('fuego-timeseries.csv', csv, 'text/csv;charset=utf-8');
  }

  async function handleImportFile(file: File) {
    try {
      const text = await file.text();
      let newCode: string;
      let importedParams: ParamValues | undefined;
      let importedSettings: Partial<EditorSettings> | undefined;
      if (file.name.toLowerCase().endsWith('.json')) {
        const bundle = parseScenarioBundle(text);
        if (!bundle) {
          setError({
            name: 'ImportError',
            message:
              'The JSON file is not a Fuego scenario bundle. Expected a "scenario.code" string.',
          });
          return;
        }
        newCode = bundle.code;
        importedParams = bundle.params;
        importedSettings = bundle.settings;
      } else {
        newCode = text;
      }
      if (newCode.trim().length === 0) {
        setError({ name: 'ImportError', message: 'The imported script is empty.' });
        return;
      }

      if (importedSettings) {
        const nextSettings: EditorSettings = {
          theme: importedSettings.theme ?? settingsRef.current.theme,
          fontSize: importedSettings.fontSize ?? settingsRef.current.fontSize,
        };
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
        saveSettings(nextSettings);
      }

      loadScenarioCode(CUSTOM_BUFFER_ID, newCode, importedParams);
      showToast(`Imported "${file.name}".`);
    } catch (caught) {
      setError({
        name: 'ImportError',
        message: caught instanceof Error ? caught.message : 'Could not read the imported file.',
      });
    }
  }

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.colorScheme = settings.theme;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', settings.theme === 'dark' ? '#0b1016' : '#f4f6fa');
    }
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveBuffer({ code, presetId }), 250);
    return () => window.clearTimeout(timer);
  }, [code, presetId]);

  useEffect(() => {
    if (initialRunStartedRef.current) return;
    initialRunStartedRef.current = true;

    const hash = window.location.hash;
    if (hash && hash.startsWith('#s=')) {
      void decodeSharedScenario(hash).then((shared) => {
        if (shared) {
          loadScenarioCode(CUSTOM_BUFFER_ID, shared.code, shared.params, shared.runs);
          showToast(
            shared.name ? `Loaded shared scenario "${shared.name}".` : 'Loaded shared scenario.',
          );
          return;
        }
        if (!initial.lastRun) {
          executeRun({
            code: codeRef.current,
            params: paramValuesRef.current,
            runs: runsRef.current,
            timeoutSeconds: timeoutRef.current,
          });
        }
      });
      return;
    }

    if (!initial.lastRun) {
      executeRun({
        code: codeRef.current,
        params: paramValuesRef.current,
        runs: runsRef.current,
        timeoutSeconds: timeoutRef.current,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (autoRunTimerRef.current !== null) window.clearTimeout(autoRunTimerRef.current);
      if (deadlineRef.current !== null) window.clearTimeout(deadlineRef.current);
      if (tickerRef.current !== null) window.clearInterval(tickerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      terminateWorker();
      terminateSensitivityWorker();
    },
    [],
  );

  const handleSplitterPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');
  };

  const handleSplitterPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pct = ((event.clientX - rect.left) / rect.width) * 100;
    setLeftPct(Math.min(SPLITTER_MAX, Math.max(SPLITTER_MIN, pct)));
  };

  const endSplitterDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    document.body.classList.remove('is-resizing');
  };

  const handleSplitterKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setLeftPct((current) => Math.max(SPLITTER_MIN, current - 2));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setLeftPct((current) => Math.min(SPLITTER_MAX, current + 2));
    }
  };

  const selectedPreset = findPreset(presetId, savedPresets);
  const activePresetName = selectedPreset?.name ?? 'Unsaved scenario';
  const selectedDescription = selectedPreset?.description ?? 'Saved custom scenario.';
  const presetDescription = selectedPreset
    ? code === selectedPreset.code
      ? selectedDescription
      : `Unsaved edits to "${selectedPreset.name}". ${selectedDescription}`
    : 'Unsaved or imported scenario. Use Save to keep it as a named preset.';

  const result = lastRun?.result ?? null;
  const currency = result?.currency ?? 'CAD';
  const codeMatchesLastRun = lastRun !== null && lastRun.code === code;
  const stale = lastRun !== null && (!codeMatchesLastRun || lastRun.runs !== runs);
  const activeParamDefinitions: ParamDefinition[] =
    result && codeMatchesLastRun ? result.paramDefinitions : [];
  const controlValues: ParamValues = {
    ...defaultValuesFromDefinitions(activeParamDefinitions),
    ...paramValues,
  };

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleScrub = (index: number, openInspector?: boolean) => {
    setScrubIndex(index);
    if (openInspector !== undefined) setInspectorOpen(openInspector);
  };

  const inspectedStep = useMemo(() => {
    const repSteps = result?.monteCarlo?.representativePaths?.p50?.steps ?? result?.steps ?? [];
    if (repSteps.length === 0) return null;
    const safeIdx = Math.max(0, Math.min(repSteps.length - 1, scrubIndex));
    return repSteps[safeIdx] ?? null;
  }, [result, scrubIndex]);

  const handleInsertEventSnippet = (snippet: string) => {
    const curr = codeRef.current;
    const hookMatch = /function\s+onYearStart\s*\([^)]*\)\s*\{/.exec(curr);
    let nextCode: string;
    if (hookMatch && hookMatch.index !== undefined) {
      const insertAt = hookMatch.index + hookMatch[0].length;
      const indented = snippet
        .split('\n')
        .map((line) => `  ${line}`)
        .join('\n');
      nextCode = `${curr.slice(0, insertAt)}\n${indented}\n${curr.slice(insertAt)}`;
    } else {
      nextCode = `${curr.trimEnd()}\n\nfunction onYearStart(sim, actions) {\n  ${snippet.split('\n').join('\n  ')}\n}\n`;
    }
    handleCodeChange(nextCode);
    scheduleAutoRun(120);
    showToast('Added life event to script and re-running.');
  };

  const commandItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'act-goalseek',
        group: 'Actions',
        title: 'Goal-Seek Full FIRE Age…',
        subtitle: 'Solve parameter adjustments to retire earlier',
        keywords: 'solver target age fire',
        run: () => setGoalSeekOpen(true),
      },
      {
        id: 'act-run',
        group: 'Actions',
        title: 'Run simulation now',
        subtitle: `${runs === 1 ? 'Single deterministic run' : `${runs.toLocaleString()} Monte Carlo runs`}`,
        shortcut: '⌘↵',
        run: () => executeRun(),
      },
      {
        id: 'act-wizard',
        group: 'Actions',
        title: 'Open Quick Start Wizard',
        subtitle: 'Generate a personalized FIRE scenario from simple inputs',
        run: () => {
          setModalTab('wizard');
          setModalOpen(true);
        },
      },
      {
        id: 'act-scenarios',
        group: 'Actions',
        title: 'Browse & switch scenarios',
        subtitle: 'Open built-in templates and saved scenarios',
        run: () => {
          setModalTab('library');
          setModalOpen(true);
        },
      },
      {
        id: 'act-pin',
        group: 'Actions',
        title: baseline ? `Unpin baseline (${baseline.label})` : 'Pin current run as baseline',
        subtitle: 'Compare active run against a baseline with deltas and ghost curve',
        run: () => {
          if (baseline) {
            setBaseline(null);
          } else if (result && result.steps.length > 0) {
            handlePinBaseline(result.steps, result.summary);
          }
        },
      },
      {
        id: 'act-sensitivity',
        group: 'Actions',
        title: 'Run Sensitivity Sweep (“What moves the needle?”)',
        subtitle: 'Rank active controls in a tornado chart',
        run: () => {
          setResultsTab('sensitivity');
          handleRunSensitivity();
        },
      },
      {
        id: 'act-basis',
        group: 'Actions',
        title:
          displayBasis === 'real'
            ? 'Switch to Future Nominal $'
            : "Switch to Today's Real $",
        subtitle: 'Toggle inflation-adjusted vs. nominal dollar display',
        run: () => setDisplayBasis((b) => (b === 'real' ? 'nominal' : 'real')),
      },
      {
        id: 'act-mode',
        group: 'Actions',
        title: exploreMode ? 'Switch to Studio Mode (show Code)' : 'Switch to Explore Mode (hide Code)',
        subtitle: 'Toggle between full IDE studio and sliders-only exploration',
        run: () => {
          setExploreMode((m) => {
            if (!m) setLeftTab('controls');
            return !m;
          });
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title: `Switch to ${settings.theme === 'dark' ? 'Light' : 'Dark'} theme`,
        run: () => toggleTheme(),
      },
      {
        id: 'act-share',
        group: 'Actions',
        title: 'Copy shareable URL (#s=…)',
        subtitle: 'Self-contained gzip link with script & parameter values',
        run: () => {
          void handleShareLink();
        },
      },
      {
        id: 'act-mc-1',
        group: 'Actions',
        title: 'Run 1 deterministic path',
        run: () => handleRunsChange(1),
      },
      {
        id: 'act-mc-100',
        group: 'Actions',
        title: 'Run 100 Monte Carlo paths',
        run: () => handleRunsChange(100),
      },
      {
        id: 'act-mc-1000',
        group: 'Actions',
        title: 'Run 1,000 Monte Carlo paths',
        run: () => handleRunsChange(1000),
      },
      {
        id: 'act-export-csv',
        group: 'Actions',
        title: 'Export time series as CSV',
        run: () => handleExportCsv(),
      },
      {
        id: 'act-export-json',
        group: 'Actions',
        title: 'Export full scenario bundle (.json)',
        run: () => handleExportJson(),
      },
      {
        id: 'view-overview',
        group: 'Views',
        title: 'View: Overview',
        subtitle: 'Insights, milestones, KPIs, Net Worth & Monte Carlo',
        run: () => setResultsTab('overview'),
      },
      {
        id: 'view-cashflow',
        group: 'Views',
        title: 'View: Cash Flow Breakdown',
        run: () => setResultsTab('cashflow'),
      },
      {
        id: 'view-accounts',
        group: 'Views',
        title: 'View: Asset & Tax-Bucket Composition',
        run: () => setResultsTab('accounts'),
      },
      {
        id: 'view-sensitivity',
        group: 'Views',
        title: 'View: Sensitivity Tornado Chart',
        run: () => setResultsTab('sensitivity'),
      },
      {
        id: 'view-ledger',
        group: 'Views',
        title: 'View: Year-by-Year Ledger Table',
        run: () => setResultsTab('ledger'),
      },
      {
        id: 'view-log',
        group: 'Views',
        title: 'View: Timeline & Milestone Log',
        run: () => setResultsTab('log'),
      },
      {
        id: 'view-code',
        group: 'Views',
        title: 'Left Pane: Code Editor (Monaco)',
        run: () => {
          setExploreMode(false);
          setLeftTab('code');
        },
      },
      {
        id: 'view-controls',
        group: 'Views',
        title: 'Left Pane: Scenario Controls',
        run: () => setLeftTab('controls'),
      },
      ...PRESETS.map((preset) => ({
        id: `preset-${preset.id}`,
        group: 'Scenarios' as const,
        title: preset.name,
        subtitle: preset.tags.join(' · '),
        run: () => handleSelectPreset(preset.id),
      })),
      ...savedPresets.map((preset) => ({
        id: `saved-${preset.id}`,
        group: 'Scenarios' as const,
        title: preset.name,
        subtitle: 'Saved custom scenario',
        run: () => handleSelectPreset(preset.id),
      })),
    ];

    const repSteps = result?.monteCarlo?.representativePaths?.p50?.steps ?? result?.steps ?? [];
    for (const ms of extractTimelineMilestones(repSteps)) {
      items.push({
        id: `ms-${ms.label}-${ms.year}`,
        group: 'Milestones',
        title: `Inspect: ${ms.label}`,
        subtitle: `${ms.year} · Age ${formatAge(ms.age)} (${ms.phase})`,
        run: () => {
          setResultsTab('overview');
          handleScrub(ms.stepIndex, true);
        },
      });
    }

    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs, baseline, displayBasis, exploreMode, settings.theme, savedPresets, result]);

  const effectiveLeftPct = exploreMode ? Math.min(34, leftPct) : leftPct;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <FlameIcon size={24} />
          </span>
          <div>
            <div className="brand-name">Fuego</div>
            <div className="brand-tagline">FIRE scenario studio</div>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="cmdk-trigger"
            onClick={() => setPaletteOpen(true)}
            title="Open Command Palette (Cmd/Ctrl + K)"
          >
            <SearchIcon size={13} />
            <span>Command…</span>
            <kbd className="kbd-hint">⌘K</kbd>
          </button>

          <div className="segmented header-mode-toggle" role="group" aria-label="Workspace mode">
            <button
              type="button"
              className={!exploreMode ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setExploreMode(false)}
              title="Studio mode: full Controls & Monaco Code tabs"
            >
              <PanelLeftIcon size={12} />
              Studio
            </button>
            <button
              type="button"
              className={exploreMode ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => {
                setExploreMode(true);
                setLeftTab('controls');
              }}
              title="Explore mode: focus on live Controls & wide charts"
            >
              Explore
            </button>
          </div>
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={() => {
              void handleShareLink();
            }}
            title="Copy a self-contained shareable URL with your script and control values"
          >
            {shareCopied ? <CheckIcon size={14} /> : <ShareIcon size={14} />}
            <span>{shareCopied ? 'Copied!' : 'Share'}</span>
          </button>

          <span className="local-badge" title="All calculations run in your browser and work offline">
            <span className="local-dot" aria-hidden="true" />
            Local · Offline
          </span>
          <button
            type="button"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {settings.theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            <span>{settings.theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <main
        className="workspace"
        ref={workspaceRef}
        style={{
          gridTemplateColumns: `minmax(0, ${effectiveLeftPct}fr) 8px minmax(0, ${100 - effectiveLeftPct}fr)`,
        }}
      >
        <section className="pane editor-pane-shell" aria-label="Scenario controls and editor">
          <EditorPane
            activePresetName={activePresetName}
            presetDescription={presetDescription}
            onOpenScenarioModal={(tab = 'library') => {
              setModalTab(tab);
              setModalOpen(true);
            }}
            onSavePreset={handleSavePreset}
            onDeletePreset={() => handleDeletePresetById(presetId)}
            canDeletePreset={savedPresets.some((preset) => preset.id === presetId)}
            onResetPreset={handleResetPreset}
            activeTab={leftTab}
            onTabChange={setLeftTab}
            exploreMode={exploreMode}
            paramDefinitions={activeParamDefinitions}
            paramValues={controlValues}
            onParamChange={handleParamChange}
            onParamReset={handleParamReset}
            code={code}
            onCodeChange={handleCodeChange}
            error={error}
            jumpTarget={jumpTarget}
            inspectedStep={inspectedStep}
            currency={currency}
            onCursorAgeRangeChange={setCursorAgeRange}
            theme={settings.theme}
            fontSize={settings.fontSize}
            onFontSizeChange={handleFontSizeChange}
            running={running}
            elapsedMs={elapsedMs}
            runs={runs}
            onRunsChange={handleRunsChange}
            timeoutSeconds={timeoutSeconds}
            onTimeoutChange={handleTimeoutChange}
            onRun={() => executeRun()}
            onCancel={handleCancel}
            onImportFile={(file) => {
              void handleImportFile(file);
            }}
            onExportJs={handleExportJs}
            onExportJson={handleExportJson}
          />
        </section>

        <div
          className="splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize controls and results panes"
          aria-valuemin={SPLITTER_MIN}
          aria-valuemax={SPLITTER_MAX}
          aria-valuenow={Math.round(effectiveLeftPct)}
          tabIndex={0}
          onPointerDown={handleSplitterPointerDown}
          onPointerMove={handleSplitterPointerMove}
          onPointerUp={endSplitterDrag}
          onPointerCancel={endSplitterDrag}
          onKeyDown={handleSplitterKeyDown}
        >
          <span className="splitter-grip" aria-hidden="true" />
        </div>

        <section className="pane results-pane" aria-label="Simulation results">
          <ResultsPane
            activeLabel={activePresetName}
            result={result}
            currency={currency}
            stale={stale}
            error={error}
            running={running}
            elapsedMs={elapsedMs}
            lastRunInfo={
              lastRun
                ? { runs: lastRun.runs, elapsedMs: lastRun.elapsedMs, ranAt: lastRun.ranAt }
                : null
            }
            paramDefinitions={activeParamDefinitions}
            activeTab={resultsTab}
            onTabChange={setResultsTab}
            basis={displayBasis}
            onBasisChange={setDisplayBasis}
            scrubIndex={scrubIndex}
            inspectorOpen={inspectorOpen}
            onScrub={handleScrub}
            onToggleInspector={() => setInspectorOpen((open) => !open)}
            onCloseInspector={() => setInspectorOpen(false)}
            baseline={baseline}
            onPinBaseline={handlePinBaseline}
            onUnpinBaseline={() => setBaseline(null)}
            sensitivity={sensitivity}
            sensitivityRunning={sensitivityRunning}
            onRunSensitivity={handleRunSensitivity}
            onJumpToError={handleJumpToError}
            onExportCsv={handleExportCsv}
            onRun={() => executeRun()}
            onOpenGoalSeek={() => setGoalSeekOpen(true)}
            onInsertEventSnippet={handleInsertEventSnippet}
            highlightedAgeRange={cursorAgeRange}
          />
        </section>
      </main>
      <ScenarioModal
        key={`${modalOpen}-${modalTab}`}
        open={modalOpen}
        initialTab={modalTab}
        activePresetId={presetId}
        savedPresets={savedPresets}
        onClose={() => setModalOpen(false)}
        onSelectPreset={handleSelectPreset}
        onDuplicatePreset={(name, nextCode, desc) => {
          createSavedPreset(name, nextCode, desc);
          showToast(`Created "${name}".`);
        }}
        onDeletePreset={handleDeletePresetById}
        onCreateFromWizard={(name, nextCode) => {
          createSavedPreset(name, nextCode, 'Generated with Quick Start Wizard');
          setLeftTab('controls');
          showToast(`Generated "${name}"!`);
        }}
      />

      <CommandPalette
        open={paletteOpen}
        items={commandItems}
        onClose={() => setPaletteOpen(false)}
      />

      <GoalSeekModal
        open={goalSeekOpen}
        code={code}
        paramValues={controlValues}
        currency={currency}
        currentFireAge={
          (result?.monteCarlo?.representativePaths?.p50?.summary ?? result?.summary)?.fireAges.full ?? null
        }
        seed={42}
        onApplyParam={(id, val) => {
          handleParamChange(id, val);
          showToast(`Updated parameter to hit target FIRE age.`);
        }}
        onClose={() => setGoalSeekOpen(false)}
      />

      {toast ? (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
