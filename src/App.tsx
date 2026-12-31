import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { EditorPane, type PresetOption } from './components/EditorPane';
import { FlameIcon, MoonIcon, SunIcon } from './components/Icons';
import { ResultsPane } from './components/ResultsPane';
import type {
  ParamDefinition,
  ParamValue,
  ParamValues,
  ScriptErrorInfo,
  WorkerRunRequest,
  WorkerRunResponse,
} from './engine/types';
import { exportStepsToCsv } from './lib/csv';
import { downloadText } from './lib/download';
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
import { DEFAULT_PRESET_ID, PRESETS } from './scripting/presets';

const CUSTOM_BUFFER_ID = '__buffer__';
const RUN_OPTIONS = [1, 100, 1000];
const SPLITTER_MIN = 32;
const SPLITTER_MAX = 68;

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
  const [leftPct, setLeftPct] = useState(46);

  const codeRef = useRef(code);
  const paramValuesRef = useRef(paramValues);
  const runsRef = useRef(runs);
  const timeoutRef = useRef(timeoutSeconds);
  const settingsRef = useRef(settings);
  const savedPresetsRef = useRef(savedPresets);
  const presetIdRef = useRef(presetId);
  const runningRef = useRef(running);
  const workerRef = useRef<Worker | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const tickerRef = useRef<number | null>(null);
  const autoRunTimerRef = useRef<number | null>(null);
  const runTokenRef = useRef(0);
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

        // Adopt normalized defaults/clamps only when the user has not changed a
        // control again while this run was in flight.
        const unchangedSinceStart =
          JSON.stringify(paramValuesRef.current) === JSON.stringify(runParams);
        if (codeRef.current === runCode && unchangedSinceStart) {
          paramValuesRef.current = data.result.paramValues;
          setParamValues(data.result.paramValues);
        }
      } else {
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

    // Named scripts keep their control values while editing. Unsaved/imported
    // buffers are keyed by a content hash, so clear/reload values for the new code.
    if (presetIdRef.current === CUSTOM_BUFFER_ID) {
      const stored = loadParamValues(paramStorageKey(nextCode, CUSTOM_BUFFER_ID));
      paramValuesRef.current = stored;
      setParamValues(stored);
    }
    saveBuffer({ code: nextCode, presetId: presetIdRef.current });
  }

  function handleSelectPreset(id: string) {
    if (id === CUSTOM_BUFFER_ID) return;
    const preset = findPreset(id, savedPresetsRef.current);
    if (!preset) return;
    clearAutoRun();
    const stored = loadParamValues(paramStorageKey(preset.code, id));
    codeRef.current = preset.code;
    setCode(preset.code);
    paramValuesRef.current = stored;
    setParamValues(stored);
    presetIdRef.current = id;
    setPresetId(id);
    saveBuffer({ code: preset.code, presetId: id });
    setError(null);
    executeRun({
      code: preset.code,
      params: stored,
      runs: runsRef.current,
      timeoutSeconds: timeoutRef.current,
    });
  }

  function handleResetPreset() {
    const preset = findPreset(presetIdRef.current, savedPresetsRef.current) ?? PRESETS[0];
    const id = preset.id;
    clearAutoRun();
    const stored = loadParamValues(paramStorageKey(preset.code, id));
    codeRef.current = preset.code;
    setCode(preset.code);
    paramValuesRef.current = stored;
    setParamValues(stored);
    presetIdRef.current = id;
    setPresetId(id);
    saveBuffer({ code: preset.code, presetId: id });
    setError(null);
    executeRun({
      code: preset.code,
      params: stored,
      runs: runsRef.current,
      timeoutSeconds: timeoutRef.current,
    });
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
  }

  function handleDeletePreset() {
    const target = savedPresetsRef.current.find((preset) => preset.id === presetIdRef.current);
    if (!target) return;
    if (!window.confirm(`Delete saved preset "${target.name}"?`)) return;
    const next = savedPresetsRef.current.filter((preset) => preset.id !== target.id);
    savedPresetsRef.current = next;
    setSavedPresets(next);
    saveSavedPresets(next);
    presetIdRef.current = CUSTOM_BUFFER_ID;
    setPresetId(CUSTOM_BUFFER_ID);
    // Keep the current code and control values as the unsaved buffer.
    saveParamValues(paramStorageKey(codeRef.current, CUSTOM_BUFFER_ID), {
      ...paramValuesRef.current,
    });
    saveBuffer({ code: codeRef.current, presetId: CUSTOM_BUFFER_ID });
  }

  function handleParamChange(id: string, value: ParamValue) {
    const next = { ...paramValuesRef.current, [id]: value };
    paramValuesRef.current = next;
    setParamValues(next);
    saveParamValues(paramStorageKey(codeRef.current, presetIdRef.current), next);
    setError(null);
    scheduleAutoRun(200);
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
        merged[definition.id] =
          paramValuesRef.current[definition.id] ?? definition.default;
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

      const newPresetId = CUSTOM_BUFFER_ID;
      const key = paramStorageKey(newCode, newPresetId);
      const params = importedParams ?? loadParamValues(key);
      if (importedParams) saveParamValues(key, importedParams);

      clearAutoRun();
      codeRef.current = newCode;
      setCode(newCode);
      paramValuesRef.current = params;
      setParamValues(params);
      presetIdRef.current = newPresetId;
      setPresetId(newPresetId);
      saveBuffer({ code: newCode, presetId: newPresetId });
      setError(null);
      executeRun({
        code: newCode,
        params,
        runs: runsRef.current,
        timeoutSeconds: timeoutRef.current,
      });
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
    if (!initial.lastRun) {
      executeRun({
        code: codeRef.current,
        params: paramValuesRef.current,
        runs: runsRef.current,
        timeoutSeconds: timeoutRef.current,
      });
    }
    // Runs once on mount; executeRun only reads refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (autoRunTimerRef.current !== null) window.clearTimeout(autoRunTimerRef.current);
      if (deadlineRef.current !== null) window.clearTimeout(deadlineRef.current);
      if (tickerRef.current !== null) window.clearInterval(tickerRef.current);
      const worker = workerRef.current;
      workerRef.current = null;
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      }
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
  const selectedDescription = selectedPreset?.description ?? 'Saved custom scenario.';
  const presetDescription = selectedPreset
    ? code === selectedPreset.code
      ? selectedDescription
      : `Unsaved edits to "${selectedPreset.name}". ${selectedDescription}`
    : 'Unsaved or imported scenario. Use Save to keep it as a named preset.';

  const presetOptions: PresetOption[] = [
    ...(presetId === CUSTOM_BUFFER_ID
      ? [{ id: CUSTOM_BUFFER_ID, name: 'Unsaved buffer', group: 'Current' as const }]
      : []),
    ...PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      group: 'Built-in' as const,
    })),
    ...savedPresets.map((preset) => ({
      id: preset.id,
      name: preset.name,
      group: 'Saved' as const,
    })),
  ];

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
          <span className="local-badge" title="All calculations run in your browser and work offline">
            <span className="local-dot" aria-hidden="true" />
            Local · Offline-ready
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
          gridTemplateColumns: `minmax(0, ${leftPct}fr) 8px minmax(0, ${100 - leftPct}fr)`,
        }}
      >
        <section className="pane editor-pane-shell" aria-label="Scenario editor">
          <EditorPane
            presets={presetOptions}
            presetId={presetId}
            presetDescription={presetDescription}
            onSelectPreset={handleSelectPreset}
            onSavePreset={handleSavePreset}
            onDeletePreset={handleDeletePreset}
            canDeletePreset={savedPresets.some((preset) => preset.id === presetId)}
            onResetPreset={handleResetPreset}
            code={code}
            onCodeChange={handleCodeChange}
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
          aria-label="Resize editor and results panes"
          aria-valuemin={SPLITTER_MIN}
          aria-valuemax={SPLITTER_MAX}
          aria-valuenow={Math.round(leftPct)}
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
            paramValues={controlValues}
            paramDefinitions={activeParamDefinitions}
            onParamChange={handleParamChange}
            onParamReset={handleParamReset}
            onExportCsv={handleExportCsv}
            onRun={() => executeRun()}
          />
        </section>
      </main>
    </div>
  );
}
