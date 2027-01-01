import * as monaco from 'monaco-editor';
import {
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  javascriptDefaults,
} from 'monaco-editor/languages/features/typescript/register';
import { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TsWorker from 'monaco-editor/languages/features/typescript/ts.worker?worker';
import { registerFireCodeActions } from './codeActions';
import { fireApiDts } from './fireApiDts';
import { FIRE_SNIPPETS } from './snippets';
export type EditorTheme = 'dark' | 'light';

export const MONACO_THEME_NAMES: Record<EditorTheme, string> = {
  dark: 'fuego-dark',
  light: 'fuego-light',
};

const monacoGlobal = self as unknown as {
  MonacoEnvironment: {
    getWorker: (moduleId: string, label: string) => Worker;
  };
};

// Load Monaco workers locally through Vite so the editor and IntelliSense work offline.
monacoGlobal.MonacoEnvironment = {
  getWorker(_moduleId: string, label: string) {
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

// Tell @monaco-editor/react to use the locally bundled monaco-editor package, never a CDN.
loader.config({ monaco });

function defineThemes(): void {
  monaco.editor.defineTheme(MONACO_THEME_NAMES.dark, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6f839b', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'ff9d6c' },
      { token: 'string', foreground: '9ad8a8' },
      { token: 'number', foreground: 'f7c873' },
      { token: 'regexp', foreground: 'f7c873' },
      { token: 'type.identifier', foreground: '7cc4ff' },
      { token: 'identifier', foreground: 'dbe6f3' },
      { token: 'delimiter', foreground: '93a6bb' },
      { token: 'delimiter.bracket', foreground: '93a6bb' },
    ],
    colors: {
      'editor.background': '#0d141d',
      'editor.foreground': '#dbe6f3',
      'editorLineNumber.foreground': '#4c6078',
      'editorLineNumber.activeForeground': '#a9bdd2',
      'editor.lineHighlightBackground': '#121d29',
      'editor.selectionBackground': '#27486a',
      'editor.inactiveSelectionBackground': '#1b334c',
      'editorCursor.foreground': '#ff8a4c',
      'editorIndentGuide.background1': '#1e2c3c',
      'editorIndentGuide.activeBackground1': '#39526d',
      'editorWhitespace.foreground': '#243447',
      'editorWidget.background': '#111a25',
      'editorWidget.border': '#26384c',
      'editorSuggestWidget.background': '#111a25',
      'editorSuggestWidget.border': '#26384c',
      'editorSuggestWidget.selectedBackground': '#1c3148',
      'editorSuggestWidget.highlightForeground': '#ff9d6c',
      'editorHoverWidget.background': '#111a25',
      'editorHoverWidget.border': '#26384c',
      'editorParameterHint.background': '#111a25',
      'editorParameterHint.border': '#26384c',
      'editorBracketMatch.background': '#1d3550',
      'editorBracketMatch.border': '#4d7ba6',
      'scrollbarSlider.background': '#2a3c5066',
      'scrollbarSlider.hoverBackground': '#3b536d99',
      'scrollbarSlider.activeBackground': '#4d6b8bcc',
      'editorOverviewRuler.border': '#0d141d',
    },
  });

  monaco.editor.defineTheme(MONACO_THEME_NAMES.light, {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b7a8e', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c2410c' },
      { token: 'string', foreground: '047857' },
      { token: 'number', foreground: 'b45309' },
      { token: 'regexp', foreground: 'b45309' },
      { token: 'type.identifier', foreground: '1d4ed8' },
      { token: 'identifier', foreground: '1e293b' },
      { token: 'delimiter', foreground: '64748b' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#1e293b',
      'editorLineNumber.foreground': '#9aa8b9',
      'editorLineNumber.activeForeground': '#475569',
      'editor.lineHighlightBackground': '#f4f7fb',
      'editor.selectionBackground': '#cfe0f5',
      'editor.inactiveSelectionBackground': '#e3edf9',
      'editorCursor.foreground': '#e85d2a',
      'editorIndentGuide.background1': '#e6ecf3',
      'editorIndentGuide.activeBackground1': '#b7c5d6',
      'editorWhitespace.foreground': '#d8e0ea',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#d7e0ea',
      'editorSuggestWidget.background': '#ffffff',
      'editorSuggestWidget.border': '#d7e0ea',
      'editorSuggestWidget.selectedBackground': '#eaf2fd',
      'editorSuggestWidget.highlightForeground': '#c2410c',
      'editorHoverWidget.background': '#ffffff',
      'editorHoverWidget.border': '#d7e0ea',
      'editorParameterHint.background': '#ffffff',
      'editorParameterHint.border': '#d7e0ea',
      'editorBracketMatch.background': '#e3eefb',
      'editorBracketMatch.border': '#8db3dd',
      'scrollbarSlider.background': '#cbd5e166',
      'scrollbarSlider.hoverBackground': '#94a3b899',
      'scrollbarSlider.activeBackground': '#64748bcc',
    },
  });
}

function configureJavaScriptDefaults(): void {
  javascriptDefaults.setEagerModelSync(true);
  javascriptDefaults.setCompilerOptions({
    target: ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    allowJs: true,
    checkJs: true,
    noEmit: true,
    strict: false,
    noImplicitAny: false,
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.NodeJs,
    lib: ['es2020'],
  });
  javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    diagnosticCodesToIgnore: [],
  });
  javascriptDefaults.addExtraLib(fireApiDts, 'ts:fire-api.d.ts');
}

function registerSnippets(): void {
  monaco.languages.registerCompletionItemProvider('javascript', {
    triggerCharacters: [':', '/'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const lineText = model.getLineContent(position.lineNumber);
      const beforeWord = lineText.slice(0, word.startColumn - 1);
      let startColumn = word.startColumn;
      if (beforeWord.endsWith('fire:')) startColumn -= 5;
      else if (beforeWord.endsWith('fire')) startColumn -= 4;
      else if (beforeWord.endsWith('/')) startColumn -= 1;
      const range = new monaco.Range(
        position.lineNumber,
        startColumn,
        position.lineNumber,
        position.column,
      );
      const suggestions = FIRE_SNIPPETS.map((snippet, index) => ({
        label: snippet.label,
        kind: monaco.languages.CompletionItemKind.Snippet,
        detail: snippet.detail,
        documentation: { value: snippet.documentation },
        insertText: snippet.insertText,
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        range,
        filterText: snippet.label,
        sortText: `0${String(index).padStart(2, '0')}`,
      }));
      return { suggestions };
    },
  });
}

let configured = false;

/** Idempotently installs local workers, themes, JavaScript extraLib, and snippets. */
export function setupMonaco(): void {
  if (configured) return;
  configured = true;
  defineThemes();
  configureJavaScriptDefaults();
  registerSnippets();
  registerFireCodeActions(monaco);
}
