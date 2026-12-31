import { useRef, type ChangeEvent } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { MONACO_THEME_NAMES, type EditorTheme } from '../scripting/monacoSetup';
import { formatDuration } from '../lib/format';
import {
  CodeIcon,
  DownloadIcon,
  PlayIcon,
  SaveIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

export interface PresetOption {
  id: string;
  name: string;
  group: 'Built-in' | 'Saved' | 'Current';
}

interface EditorPaneProps {
  presets: PresetOption[];
  presetId: string;
  presetDescription: string;
  onSelectPreset: (id: string) => void;
  onSavePreset: () => void;
  onDeletePreset: () => void;
  canDeletePreset: boolean;
  onResetPreset: () => void;
  code: string;
  onCodeChange: (code: string) => void;
  theme: EditorTheme;
  fontSize: number;
  onFontSizeChange: (fontSize: number) => void;
  running: boolean;
  elapsedMs: number;
  runs: number;
  onRunsChange: (runs: number) => void;
  timeoutSeconds: number;
  onTimeoutChange: (seconds: number) => void;
  onRun: () => void;
  onCancel: () => void;
  onImportFile: (file: File) => void;
  onExportJs: () => void;
  onExportJson: () => void;
}

const RUN_OPTIONS = [1, 100, 1000];
const MIN_FONT = 9;
const MAX_FONT = 24;

export function EditorPane({
  presets,
  presetId,
  presetDescription,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  canDeletePreset,
  onResetPreset,
  code,
  onCodeChange,
  theme,
  fontSize,
  onFontSizeChange,
  running,
  elapsedMs,
  runs,
  onRunsChange,
  timeoutSeconds,
  onTimeoutChange,
  onRun,
  onCancel,
  onImportFile,
  onExportJs,
  onExportJson,
}: EditorPaneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runRef = useRef(onRun);
  runRef.current = onRun;

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onImportFile(file);
    event.target.value = '';
  };

  const handleMount: OnMount = (instance, monaco) => {
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      runRef.current();
    });
  };

  const editorOptions: editor.IStandaloneEditorConstructionOptions = {
    automaticLayout: true,
    fontSize,
    fontFamily:
      "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace",
    fontLigatures: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    smoothScrolling: true,
    cursorBlinking: 'smooth',
    cursorSmoothCaretAnimation: 'on',
    renderLineHighlight: 'all',
    lineNumbersMinChars: 3,
    padding: { top: 14, bottom: 18 },
    tabSize: 2,
    insertSpaces: true,
    wordWrap: 'off',
    quickSuggestions: { other: true, comments: false, strings: false },
    suggestOnTriggerCharacters: true,
    acceptSuggestionOnEnter: 'on',
    snippetSuggestions: 'top',
    parameterHints: { enabled: true },
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true, indentation: true },
    stickyScroll: { enabled: false },
    folding: true,
    scrollbar: {
      verticalScrollbarSize: 10,
      horizontalScrollbarSize: 10,
      useShadows: false,
    },
    contextmenu: true,
    ariaLabel: 'Scenario script editor',
  };

  const groups: PresetOption['group'][] = ['Current', 'Built-in', 'Saved'];

  return (
    <div className="editor-pane">
      <div className="preset-bar">
        <label className="preset-label" htmlFor="preset-select">
          Scenario
        </label>
        <select
          id="preset-select"
          className="select-input preset-select"
          value={presetId}
          onChange={(event) => onSelectPreset(event.target.value)}
          disabled={running}
          title="Switch scenario preset"
        >
          {groups.map((group) => {
            const options = presets.filter((preset) => preset.group === group);
            if (options.length === 0) return null;
            return (
              <optgroup label={group} key={group}>
                {options.map((preset) => (
                  <option value={preset.id} key={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <button
          type="button"
          className="icon-button"
          onClick={onSavePreset}
          title="Save current script as a preset"
          aria-label="Save current script as a preset"
        >
          <SaveIcon size={15} />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={onResetPreset}
          title="Restore the selected built-in or saved preset"
          aria-label="Restore selected preset"
          disabled={running}
        >
          <CodeIcon size={15} />
        </button>
        {canDeletePreset ? (
          <button
            type="button"
            className="icon-button icon-danger"
            onClick={onDeletePreset}
            title="Delete saved preset"
            aria-label="Delete saved preset"
            disabled={running}
          >
            <TrashIcon size={15} />
          </button>
        ) : null}
        <button
          type="button"
          className="ghost-button compact-button"
          onClick={() => fileInputRef.current?.click()}
          title="Import a .js script or .json scenario bundle"
          disabled={running}
        >
          <UploadIcon size={14} />
          Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".js,.mjs,.json,.txt,application/json,text/javascript"
          className="visually-hidden"
          onChange={handleFile}
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>
      <p className="preset-description">{presetDescription}</p>

      <div className="run-bar">
        <button
          type="button"
          className="run-button"
          onClick={onRun}
          disabled={running}
          title="Run scenario (Cmd/Ctrl + Enter)"
        >
          <PlayIcon size={14} />
          Run
        </button>
        <button
          type="button"
          className="cancel-button"
          onClick={onCancel}
          disabled={!running}
          title="Cancel the running simulation"
        >
          <StopIcon size={12} />
          Cancel
        </button>

        <div className="run-option-group">
          <span className="run-option-label">Runs</span>
          <div className="segmented" role="group" aria-label="Monte Carlo run count">
            {RUN_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={runs === option ? 'segment segment-active' : 'segment'}
                aria-pressed={runs === option}
                disabled={running}
                onClick={() => onRunsChange(option)}
                title={
                  option === 1
                    ? 'Single deterministic run'
                    : `${option} seeded Monte Carlo runs`
                }
              >
                {option.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        <label className="timeout-field" htmlFor="timeout-seconds">
          <span className="run-option-label">Timeout</span>
          <span className="timeout-input-wrap">
            <input
              id="timeout-seconds"
              className="text-input timeout-input"
              type="number"
              min={1}
              max={300}
              step={1}
              value={timeoutSeconds}
              disabled={running}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) {
                  onTimeoutChange(Math.min(300, Math.max(1, Math.round(value))));
                }
              }}
              title="Terminate the worker after this many seconds"
            />
            <span className="timeout-unit">s</span>
          </span>
        </label>

        <span className={running ? 'timer-chip timer-running' : 'timer-chip'} aria-live="off">
          {running ? <span className="pulse-dot" aria-hidden="true" /> : null}
          {formatDuration(elapsedMs)}
        </span>
      </div>

      <div className="editor-container">
        <Editor
          height="100%"
          language="javascript"
          path="fuego-scenario.js"
          theme={MONACO_THEME_NAMES[theme]}
          value={code}
          onChange={(value) => onCodeChange(value ?? '')}
          onMount={handleMount}
          options={editorOptions}
          loading={<div className="editor-loading">Loading local Monaco editor…</div>}
        />
      </div>

      <div className="editor-footer">
        <div className="font-controls" role="group" aria-label="Editor font size">
          <button
            type="button"
            className="mini-button"
            onClick={() => onFontSizeChange(Math.max(MIN_FONT, fontSize - 1))}
            disabled={fontSize <= MIN_FONT}
            aria-label="Decrease editor font size"
            title="Decrease font size"
          >
            A−
          </button>
          <span className="font-size-readout">{fontSize}px</span>
          <button
            type="button"
            className="mini-button"
            onClick={() => onFontSizeChange(Math.min(MAX_FONT, fontSize + 1))}
            disabled={fontSize >= MAX_FONT}
            aria-label="Increase editor font size"
            title="Increase font size"
          >
            A+
          </button>
          <span className="autosave-note">Saved locally</span>
        </div>
        <div className="export-controls">
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={onExportJs}
            title="Download the current script as .js"
          >
            <DownloadIcon size={13} />
            .js
          </button>
          <button
            type="button"
            className="ghost-button compact-button"
            onClick={onExportJson}
            title="Download a scenario bundle with code, controls, and settings as .json"
          >
            <DownloadIcon size={13} />
            .json
          </button>
        </div>
      </div>
    </div>
  );
}
