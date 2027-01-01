import { parse } from 'acorn';
import type { FireConfig, FireHook, FireScript, ScriptErrorInfo } from './types';

/** Names hidden from user scripts inside the worker sandbox. */
const SANDBOX_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'importScripts',
  'indexedDB',
  'caches',
  'navigator',
  'location',
  'window',
  'document',
  'globalThis',
  'self',
  'postMessage',
  'close',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'performance',
  'localStorage',
  'sessionStorage',
  'process',
  'require',
  'module',
  'exports',
  'Function',
  'global',
];

const SOURCE_FILE = 'fire-scenario.js';
const SOURCE_URL_LINE = `//# sourceURL=${SOURCE_FILE}`;
/** new Function() prepends two header lines, and the body starts with "use strict";. */
const STACK_LINE_OFFSET = 3;

export class ScriptCompileError extends Error {
  readonly info: ScriptErrorInfo;

  constructor(info: ScriptErrorInfo) {
    super(info.message);
    this.name = 'ScriptCompileError';
    this.info = info;
  }
}

export class ScriptRuntimeError extends Error {
  readonly info: ScriptErrorInfo;

  constructor(info: ScriptErrorInfo) {
    super(info.message);
    this.name = 'ScriptRuntimeError';
    this.info = info;
  }
}

export interface FireHooks {
  onInit?: FireHook;
  onYearStart?: FireHook;
  onMonthStart?: FireHook;
  onYearEnd?: FireHook;
  onMonthEnd?: FireHook;
}

export interface CompiledScenario {
  config: FireConfig;
  hooks: FireHooks;
  source: string;
}

/**
 * Allows `export const config = ...` / `export function onYearStart...` style
 * scripts by removing the export token while keeping line numbers intact.
 */
function stripExports(source: string): string {
  return source
    .replace(/^([ \t]*)export[ \t]+\{[^}]*\}[ \t]*;?/gm, (match) => match.replace(/[^\n]/g, ' '))
    .replace(
      /^([ \t]*)export[ \t]+(?=(?:const|let|var|function|async[ \t]+function|class)\b)/gm,
      '$1',
    );
}

function locationFromStack(stack: string | undefined, sourceLineCount: number): {
  line?: number;
  column?: number;
} {
  if (!stack) return {};
  const match = stack.match(new RegExp(`${SOURCE_FILE.replace('.', '\\.')}:(\\d+):(\\d+)`));
  if (!match) return {};
  const stackLine = Number(match[1]);
  const column = Number(match[2]);
  const line = stackLine - STACK_LINE_OFFSET;
  if (!Number.isFinite(line) || line < 1 || line > sourceLineCount) return {};
  return { line, column: Number.isFinite(column) ? column : undefined };
}

export function toScriptRuntimeError(
  error: unknown,
  hook: string,
  stepIndex: number,
  source: string,
): ScriptRuntimeError {
  const sourceLineCount = source.split('\n').length;
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  let location = locationFromStack(stack, sourceLineCount);
  if (location.line === undefined && typeof error === 'object' && error !== null) {
    // JavaScriptCore (Safari and WebKit workers) exposes non-standard line and
    // column properties instead of a sourceURL stack frame. new Function adds
    // two header lines plus the "use strict" line, so subtract the same offset.
    const jsc = error as { line?: unknown; column?: unknown };
    if (typeof jsc.line === 'number' && Number.isFinite(jsc.line)) {
      const mapped = jsc.line - STACK_LINE_OFFSET;
      if (mapped >= 1 && mapped <= sourceLineCount) {
        location = {
          line: mapped,
          ...(typeof jsc.column === 'number' && Number.isFinite(jsc.column)
            ? { column: jsc.column }
            : {}),
        };
      }
    }
  }
  const name = error instanceof Error ? error.name : 'Error';
  return new ScriptRuntimeError({
    name,
    message,
    ...(location.line !== undefined ? { line: location.line, column: location.column } : {}),
    hook,
    stepIndex,
    ...(stack ? { stack } : {}),
  });
}

/**
 * Compiles a user scenario. Syntax is validated with Acorn first so syntax
 * errors include exact line and column numbers; runtime hook errors are mapped
 * back through the `fire-scenario.js` source URL.
 */
export function compileScenario(source: string): CompiledScenario {
  if (typeof source !== 'string') {
    throw new ScriptCompileError({ name: 'TypeError', message: 'Scenario source must be a string.' });
  }
  const processed = stripExports(source);

  try {
    parse(processed, {
      ecmaVersion: 'latest',
      sourceType: 'script',
      locations: true,
    });
  } catch (error) {
    const maybe = error as Error & { loc?: { line: number; column: number } };
    throw new ScriptCompileError({
      name: maybe.name || 'SyntaxError',
      message: maybe.message || 'Syntax error in scenario.',
      ...(maybe.loc ? { line: maybe.loc.line, column: maybe.loc.column + 1 } : {}),
    });
  }

  const body = `"use strict";\n${processed}\n;return {
  config: typeof config !== "undefined" ? config : undefined,
  onInit: typeof onInit === "function" ? onInit : undefined,
  onYearStart: typeof onYearStart === "function" ? onYearStart : undefined,
  onMonthStart: typeof onMonthStart === "function" ? onMonthStart : undefined,
  onYearEnd: typeof onYearEnd === "function" ? onYearEnd : undefined,
  onMonthEnd: typeof onMonthEnd === "function" ? onMonthEnd : undefined
};\n${SOURCE_URL_LINE}`;

  let factory: (...args: unknown[]) => Record<string, unknown>;
  try {
    const parameterNames = ['sim', 'actions', ...SANDBOX_GLOBALS];
    factory = new Function(...parameterNames, body) as (...args: unknown[]) => Record<string, unknown>;
  } catch (error) {
    const maybe = error as Error;
    const location = locationFromStack(maybe.stack, source.split('\n').length);
    throw new ScriptCompileError({
      name: maybe.name || 'SyntaxError',
      message: maybe.message || 'Syntax error in scenario.',
      ...(location.line !== undefined ? { line: location.line, column: location.column } : {}),
    });
  }

  let exported: Record<string, unknown>;
  try {
    // sim/actions and dangerous globals stay undefined for the whole run.
    exported = factory(...new Array(2 + SANDBOX_GLOBALS.length).fill(undefined));
  } catch (error) {
    throw toScriptRuntimeError(error, 'top-level', 0, source);
  }

  const config = exported.config;
  if (config === undefined || config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new ScriptCompileError({
      name: 'ConfigError',
      message:
        'Script must define a top-level config object, for example: const config = { startAge: 30, endAge: 90, accounts: [...] };',
    });
  }

  const hooks: FireHooks = {};
  for (const name of ['onInit', 'onYearStart', 'onMonthStart', 'onYearEnd', 'onMonthEnd'] as const) {
    const candidate = exported[name];
    if (typeof candidate === 'function') {
      hooks[name] = candidate as FireHook;
    }
  }

  return { config: config as FireConfig, hooks, source };
}

/**
 * Wraps hooks so runtime errors carry the hook name, step index, and mapped
 * line/column inside the user's script.
 */
export function wrapHooks(hooks: FireHooks, compiled: CompiledScenario): FireScript {
  const wrap = (name: keyof FireHooks): FireHook | undefined => {
    const hook = hooks[name];
    if (!hook) return undefined;
    return (sim, actions, params) => {
      try {
        hook(sim, actions, params);
      } catch (error) {
        throw toScriptRuntimeError(error, name, sim.stepIndex, compiled.source);
      }
    };
  };

  const onInit = wrap('onInit');
  const onYearStart = wrap('onYearStart');
  const onMonthStart = wrap('onMonthStart');
  const onYearEnd = wrap('onYearEnd');
  const onMonthEnd = wrap('onMonthEnd');

  return {
    config: compiled.config,
    onInit,
    onYearStart,
    onMonthStart,
    onYearEnd,
    onMonthEnd,
  };
}
