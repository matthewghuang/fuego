import { describe, expect, it } from 'vitest';
import { ScriptCompileError, compileScenario, toScriptRuntimeError } from './compile';
import { errorInfoFromUnknown, runScenario } from './runner';

describe('script compiler diagnostics', () => {
  it('reports syntax errors with line and column numbers', () => {
    const source = [
      '/** @type {FireConfig} */',
      'const config = {',
      '  startAge: 30,',
      '  endAge: 90,',
      '  accounts: [',
      '};',
    ].join('\n');
    let caught: unknown;
    try {
      runScenario(source, { runs: 1 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ScriptCompileError);
    const info = errorInfoFromUnknown(caught);
    expect(info.name).toBe('SyntaxError');
    expect(info.line).toBe(6);
    expect(info.column).toBe(1);
    expect(info.message.length).toBeGreaterThan(0);
  });

  it('reports runtime errors with the hook name, step index, and user line number', () => {
    const source = [
      '/** @type {FireConfig} */',
      'const config = {',
      '  startAge: 30,',
      '  endAge: 32,',
      '  accounts: [{ id: "cash", balance: 100000 }]',
      '};',
      'function onYearStart(sim, actions) {',
      '  const value = sim.notAMethod();',
      '}',
    ].join('\n');
    let caught: unknown;
    try {
      runScenario(source, { runs: 1 });
    } catch (error) {
      caught = error;
    }
    const info = errorInfoFromUnknown(caught);
    expect(info.name).toBe('TypeError');
    expect(info.hook).toBe('onYearStart');
    expect(info.stepIndex).toBe(0);
    expect(info.line).toBe(8);
    expect(info.column).toBeGreaterThan(0);
    expect(info.message).toMatch(/notAMethod/);
  });

  it('requires a config object', () => {
    let caught: unknown;
    try {
      compileScenario('function onYearStart(sim, actions) {}');
    } catch (error) {
      caught = error;
    }
    const info = errorInfoFromUnknown(caught);
    expect(info.name).toBe('ConfigError');
    expect(info.message).toMatch(/config object/);
  });

  it('maps JavaScriptCore line/column properties when the stack has no sourceURL frame', () => {
    const source = [
      'const config = {',
      '  startAge: 30,',
      '  endAge: 31,',
      '  accounts: [{ id: "cash", balance: 0 }]',
      '};',
      'function onYearStart(sim, actions) {',
      '  const x = sim.missing();',
      '}',
    ].join('\n');
    // WebKit reports new Function body lines (user line 7 + 3 wrapper lines = 10).
    const error = Object.assign(new TypeError('sim.missing is not a function'), {
      line: 10,
      column: 18,
    });
    const wrapped = toScriptRuntimeError(error, 'onYearStart', 0, source);
    expect(wrapped.info.line).toBe(7);
    expect(wrapped.info.column).toBe(18);
    expect(wrapped.info.hook).toBe('onYearStart');
  });
});

describe('worker sandbox globals and export syntax', () => {
  it('hides network, timer, and global object references from scripts', () => {
    const source = [
      'export const config = {',
      '  startAge: 30,',
      '  endAge: 31,',
      '  accounts: [{ id: "cash", balance: 1000 }]',
      '};',
      'export function onYearStart(sim, actions) {',
      '  actions.log([typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof globalThis, typeof self, typeof setTimeout, typeof require].join(","));',
      '}',
    ].join('\n');
    const result = runScenario(source, { runs: 1 });
    expect(result.steps[0].events[0]?.message).toBe(
      'undefined,undefined,undefined,undefined,undefined,undefined,undefined',
    );
  });
});
