import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Editor, { type Monaco, type OnMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import type {
  ParamDefinition,
  ParamValue,
  ParamValues,
  ScriptErrorInfo,
  SimStep,
} from '../engine/types';
import { formatDuration } from '../lib/format';
import { buildGhostHintDecorations } from '../lib/inlayHints';
import { extractAgeRangeFromLine, type CodeAgeRange } from '../scripting/codeActions';
import { lintFireScript } from '../scripting/linter';
import { MONACO_THEME_NAMES, type EditorTheme } from '../scripting/monacoSetup';
import { ApiQuickInsert } from './ApiQuickInsert';
import {
  BookOpenIcon,
  ChevronDownIcon,
  CodeIcon,
  DownloadIcon,
  FolderIcon,
  PlayIcon,
  SaveIcon,
  SlidersIcon,
  SparklesIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';
import { ParamControls } from './ParamControls';

export interface PresetOption {
  id: string;
  name: string;
  group: 'Built-in' | 'Saved' | 'Current';
}

export type LeftPaneTab = 'controls' | 'code';

export interface EditorJumpTarget {
  line: number;
  column?: number;
  nonce: number;
}

interface EditorPaneProps {
  activePresetName: string;
  presetDescription: string;
  onOpenScenarioModal: (tab?: 'library' | 'wizard') => void;
  onSavePreset: () => void;
  onDeletePreset: () => void;
  canDeletePreset: boolean;
  onResetPreset: () => void;
  activeTab: LeftPaneTab;
  onTabChange: (tab: LeftPaneTab) => void;
  exploreMode: boolean;
  paramDefinitions: ParamDefinition[];
  paramValues: ParamValues;
  onParamChange: (id: string, value: ParamValue) => void;
  onParamReset: () => void;
  code: string;
  onCodeChange: (code: string) => void;
  error: ScriptErrorInfo | null;
  jumpTarget: EditorJumpTarget | null;
  inspectedStep?: SimStep | null;
  currency?: string;
  onCursorAgeRangeChange?: (range: CodeAgeRange | null) => void;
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
  activePresetName,
  presetDescription,
  onOpenScenarioModal,
  onSavePreset,
  onDeletePreset,
  canDeletePreset,
  onResetPreset,
  activeTab,
  onTabChange,
  exploreMode,
  paramDefinitions,
  paramValues,
  onParamChange,
  onParamReset,
  code,
  onCodeChange,
  error,
  jumpTarget,
  inspectedStep = null,
  currency = 'USD',
  onCursorAgeRangeChange,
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
  const [apiOpen, setApiOpen] = useState(false);
  const [ghostHintsEnabled, setGhostHintsEnabled] = useState(true);
  const [lintCursorIdx, setLintCursorIdx] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const ghostDecorationsRef = useRef<editor.IEditorDecorationsCollection | null>(null);
  const runRef = useRef(onRun);
  runRef.current = onRun;
  const cursorRangeCbRef = useRef(onCursorAgeRangeChange);
  cursorRangeCbRef.current = onCursorAgeRangeChange;
  const lintIssues = useMemo(() => lintFireScript(code), [code]);

  const modifiedParamCount = paramDefinitions.filter(
    (def) => paramValues[def.id] !== def.default,
  ).length;

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onImportFile(file);
    event.target.value = '';
  };

  const handleMount: OnMount = (instance, monaco) => {
    editorRef.current = instance;
    monacoRef.current = monaco;
    ghostDecorationsRef.current = instance.createDecorationsCollection([]);
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      runRef.current();
    });
    instance.onDidChangeCursorPosition((event) => {
      const model = instance.getModel();
      if (!model) return;
      const lineText = model.getLineContent(event.position.lineNumber);
      cursorRangeCbRef.current?.(extractAgeRangeFromLine(lineText));
    });
  };

  // Sync live error markers into Monaco editor.
  useEffect(() => {
    const instance = editorRef.current;
    const monaco = monacoRef.current;
    if (!instance || !monaco) return;
    const model = instance.getModel();
    if (!model) return;

    if (error && error.line !== undefined) {
      const lineCount = model.getLineCount();
      const line = Math.max(1, Math.min(lineCount, error.line));
      const maxCol = model.getLineMaxColumn(line);
      const startCol = Math.max(1, Math.min(maxCol, error.column ?? 1));
      monaco.editor.setModelMarkers(model, 'fuego-runtime', [
        {
          severity: monaco.MarkerSeverity.Error,
          message: error.hook ? `[${error.hook}] ${error.message}` : error.message,
          startLineNumber: line,
          startColumn: startCol,
          endLineNumber: line,
          endColumn: maxCol,
        },
      ]);
    } else {
      monaco.editor.setModelMarkers(model, 'fuego-runtime', []);
    }
  }, [error, code]);

  // Sync financial sanity lint markers into Monaco editor.
  useEffect(() => {
    const instance = editorRef.current;
    const monaco = monacoRef.current;
    if (!instance || !monaco) return;
    const model = instance.getModel();
    if (!model) return;

    monaco.editor.setModelMarkers(
      model,
      'fuego-lint',
      lintIssues.map((issue) => ({
        severity:
          issue.severity === 'warning'
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Info,
        message: issue.suggestion ? `${issue.message} ${issue.suggestion}` : issue.message,
        startLineNumber: issue.line,
        startColumn: issue.column,
        endLineNumber: issue.line,
        endColumn: issue.endColumn,
      })),
    );
  }, [lintIssues]);

  // Sync live Ghost Values inline decorations with the Timeline Scrubber's inspected step.
  useEffect(() => {
    const instance = editorRef.current;
    const monaco = monacoRef.current;
    const collection = ghostDecorationsRef.current;
    if (!instance || !monaco || !collection) return;
    if (!ghostHintsEnabled || !inspectedStep) {
      collection.set([]);
      return;
    }
    const hints = buildGhostHintDecorations(code, inspectedStep, currency, paramValues);
    const model = instance.getModel();
    const lineCount = model ? model.getLineCount() : 1;
    collection.set(
      hints
        .filter((h) => h.line <= lineCount)
        .map((h) => {
          const maxCol = model ? model.getLineMaxColumn(h.line) : 1;
          return {
            range: new monaco.Range(h.line, maxCol, h.line, maxCol),
            options: {
              after: {
                content: h.text,
                inlineClassName: 'fuego-ghost-hint',
              },
            },
          };
        }),
    );
  }, [code, inspectedStep, currency, paramValues, ghostHintsEnabled]);

  // Jump editor cursor when user clicks an error location chip.
  useEffect(() => {
    if (!jumpTarget) return;
    const instance = editorRef.current;
    if (!instance) return;
    const model = instance.getModel();
    const maxLine = model ? model.getLineCount() : jumpTarget.line;
    const lineNumber = Math.max(1, Math.min(maxLine, jumpTarget.line));
    const column = Math.max(1, jumpTarget.column ?? 1);
    instance.revealLineInCenter(lineNumber);
    instance.setPosition({ lineNumber, column });
    instance.focus();
  }, [jumpTarget]);

  const handleInsertSnippet = (snippetCode: string) => {
    const instance = editorRef.current;
    if (instance) {
      const selection = instance.getSelection();
      if (selection) {
        instance.executeEdits('fuego-quick-insert', [
          { range: selection, text: `\n${snippetCode}\n`, forceMoveMarkers: true },
        ]);
        instance.focus();
        return;
      }
    }
    onCodeChange(`${code.trimEnd()}\n\n${snippetCode}\n`);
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

  const effectiveTab: LeftPaneTab = exploreMode ? 'controls' : activeTab;

  return (
    <div className="editor-pane">
      <div className="preset-bar">
        <button
          type="button"
          className="scenario-picker-btn"
          onClick={() => onOpenScenarioModal('library')}
          disabled={running}
          title="Switch or browse scenario templates"
        >
          <FolderIcon size={14} />
          <span className="scenario-picker-name">{activePresetName}</span>
          <ChevronDownIcon size={13} />
        </button>

        <button
          type="button"
          className="ghost-button compact-button"
          onClick={() => onOpenScenarioModal('wizard')}
          disabled={running}
          title="Generate a personalized scenario with the Quick Start Wizard"
        >
          <SparklesIcon size={13} />
          Wizard
        </button>

        <button
          type="button"
          className="icon-button"
          onClick={onSavePreset}
          title="Save current script as a preset"
          aria-label="Save current script as a preset"
        >
          <SaveIcon size={15} />
        </button>
        {!exploreMode ? (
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
        ) : null}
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
          className="icon-button"
          onClick={() => fileInputRef.current?.click()}
          title="Import a .js script or .json scenario bundle"
          aria-label="Import script or bundle"
          disabled={running}
        >
          <UploadIcon size={15} />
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
        {running ? (
          <button
            type="button"
            className="cancel-button run-action-slot"
            onClick={onCancel}
            title="Terminate the running Web Worker"
          >
            <StopIcon size={13} />
            <span>Stop</span>
          </button>
        ) : (
          <button
            type="button"
            className="run-button run-action-slot"
            onClick={onRun}
            title="Run scenario (Cmd/Ctrl + Enter)"
          >
            <PlayIcon size={14} />
            <span>Run</span>
          </button>
        )}

        <div className="segmented" role="group" aria-label="Simulation runs">
          {RUN_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={runs === option ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => onRunsChange(option)}
              disabled={running}
              title={
                option === 1
                  ? 'Single deterministic run'
                  : `${option.toLocaleString()} seeded Monte Carlo runs`
              }
            >
              {option === 1 ? '1 run' : `${option.toLocaleString()}`}
            </button>
          ))}
        </div>

        <label className="timeout-control" title="Execution timeout in seconds">
          <span>Max</span>
          <input
            type="number"
            className="timeout-input"
            min={1}
            max={300}
            value={timeoutSeconds}
            onChange={(event) => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed)) {
                onTimeoutChange(Math.min(300, Math.max(1, Math.round(parsed))));
              }
            }}
            disabled={running}
            aria-label="Timeout in seconds"
          />
          <span>s</span>
        </label>
      </div>
      {!exploreMode ? (
        <div className="left-pane-tabs" role="tablist" aria-label="Editor or controls view">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'controls'}
            className={effectiveTab === 'controls' ? 'left-tab active' : 'left-tab'}
            onClick={() => onTabChange('controls')}
          >
            <SlidersIcon size={13} />
            <span>Controls</span>
            {paramDefinitions.length > 0 ? (
              <span className="left-tab-badge">
                {modifiedParamCount > 0 ? `${modifiedParamCount}/${paramDefinitions.length}` : paramDefinitions.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'code'}
            className={effectiveTab === 'code' ? 'left-tab active' : 'left-tab'}
            onClick={() => onTabChange('code')}
          >
            <CodeIcon size={13} />
            <span>Code</span>
            {error ? <span className="left-tab-error-dot" title="Script has an error" /> : null}
          </button>

          {effectiveTab === 'code' ? (
            <div className="left-tab-tools">
              <button
                type="button"
                className={
                  lintIssues.length === 0
                    ? 'lint-health-pill clean'
                    : lintIssues.some((i) => i.severity === 'warning')
                      ? 'lint-health-pill warn'
                      : 'lint-health-pill info'
                }
                onClick={() => {
                  if (lintIssues.length === 0 || !editorRef.current) return;
                  const issue = lintIssues[lintCursorIdx % lintIssues.length];
                  setLintCursorIdx((idx) => idx + 1);
                  editorRef.current.revealLineInCenter(issue.line);
                  editorRef.current.setPosition({ lineNumber: issue.line, column: issue.column });
                  editorRef.current.focus();
                }}
                title={
                  lintIssues.length === 0
                    ? 'No financial sanity or Monte Carlo state-leak issues detected'
                    : `${lintIssues.length} script health hint(s) — click to jump`
                }
              >
                {lintIssues.length === 0 ? '✓ Clean' : `${lintIssues.length} hint${lintIssues.length > 1 ? 's' : ''}`}
              </button>
              <button
                type="button"
                className={ghostHintsEnabled ? 'ghost-button compact-button active-toggle' : 'ghost-button compact-button'}
                onClick={() => setGhostHintsEnabled((v) => !v)}
                title="Toggle live inline Ghost Values synced to Timeline Scrubber"
              >
                Ghost
              </button>
              <button
                type="button"
                className="ghost-button compact-button"
                onClick={() => {
                  void editorRef.current?.getAction('editor.action.formatDocument')?.run();
                }}
                title="Format script (Shift+Alt+F)"
              >
                Format
              </button>
              <button
                type="button"
                className={apiOpen ? 'ghost-button compact-button active-toggle' : 'ghost-button compact-button'}
                onClick={() => setApiOpen((open) => !open)}
                title="Toggle API Quick-Insert reference drawer"
              >
                <BookOpenIcon size={13} />
                API
              </button>
              <div className="font-controls" role="group" aria-label="Editor font size">
                <button
                  type="button"
                  className="font-btn"
                  onClick={() => onFontSizeChange(Math.max(MIN_FONT, fontSize - 1))}
                  disabled={fontSize <= MIN_FONT}
                  aria-label="Decrease font size"
                >
                  −
                </button>
                <span className="font-size-label">{fontSize}px</span>
                <button
                  type="button"
                  className="font-btn"
                  onClick={() => onFontSizeChange(Math.min(MAX_FONT, fontSize + 1))}
                  disabled={fontSize >= MAX_FONT}
                  aria-label="Increase font size"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="ghost-button compact-button"
                onClick={onExportJs}
                title="Download script as .js"
              >
                <DownloadIcon size={12} />
                .js
              </button>
              <button
                type="button"
                className="ghost-button compact-button"
                onClick={onExportJson}
                title="Download scenario bundle as .json"
              >
                <DownloadIcon size={12} />
                .json
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {effectiveTab === 'controls' ? (
        <div className="controls-scroll-pane">
          <ParamControls
            definitions={paramDefinitions}
            values={paramValues}
            onChange={onParamChange}
            onReset={onParamReset}
            embedded
          />
        </div>
      ) : (
        <div className="editor-workspace">
          <div className="editor-surface">
            <Editor
              height="100%"
              language="javascript"
              path="file:///fuego/scenario.js"
              theme={MONACO_THEME_NAMES[theme]}
              value={code}
              onChange={(value) => onCodeChange(value ?? '')}
              onMount={handleMount}
              options={editorOptions}
            />
          </div>
          <ApiQuickInsert
            open={apiOpen}
            onClose={() => setApiOpen(false)}
            onInsert={handleInsertSnippet}
          />
        </div>
      )}
    </div>
  );
}
