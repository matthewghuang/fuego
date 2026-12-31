import { describe, expect, it } from 'vitest';
import { errorInfoFromUnknown, runScenario } from './runner';

const parameterScript = `
  /** @type {FireConfig} */
  const config = {
    startAge: 30,
    endAge: 31,
    accounts: [{ id: "cash", balance: 0 }],
    params: [
      { id: "enabled", type: "toggle", label: "Enabled", default: true, group: "Basics" },
      { id: "retireAge", type: "number", label: "Retire age", default: 60, min: 50, max: 70, step: 1, unit: "yrs" },
      { id: "equity", type: "slider", label: "Equity", default: 0.8, min: 0.5, max: 1, step: 0.05 },
      { id: "spend", type: "currency", label: "Spend", default: 50000, currency: "CAD", min: 0, step: 500 },
      { id: "swr", type: "percent", label: "SWR", default: 0.04, min: 0.02, max: 0.1, step: 0.005 },
      {
        id: "mode", type: "select", label: "Mode", default: "b",
        options: [{ label: "A", value: "a" }, { label: "B", value: "b" }, { label: "Two", value: 2 }]
      },
      { id: "label", type: "text", label: "Label", default: "hello" },
      {
        id: "price", type: "currency", label: "Price", default: 100, currency: "MXN",
        showIf: { enabled: true }
      },
      { id: "note", type: "text", label: "Note", default: "shown", showIf: { mode: "b" } }
    ]
  };
  function onYearStart(sim, actions) {
    actions.log(JSON.stringify({
      enabled: sim.param("enabled"),
      retireAge: sim.param("retireAge"),
      equity: sim.param("equity"),
      spend: sim.param("spend"),
      swr: sim.param("swr"),
      mode: sim.param("mode"),
      label: sim.param("label"),
      price: sim.param("price"),
      note: sim.param("note"),
      all: sim.allParams(),
      allFrozen: Object.isFrozen(sim.allParams())
    }));
  }
`;

describe('config.params', () => {
  it('returns defaults and normalized definitions when no overrides are provided', () => {
    const result = runScenario(parameterScript, { runs: 1 });
    expect(result.paramDefinitions.map((definition) => definition.id)).toEqual([
      'enabled',
      'retireAge',
      'equity',
      'spend',
      'swr',
      'mode',
      'label',
      'price',
      'note',
    ]);
    const equity = result.paramDefinitions.find((definition) => definition.id === 'equity');
    expect(equity).toMatchObject({ type: 'slider', min: 0.5, max: 1, step: 0.05, default: 0.8 });
    const price = result.paramDefinitions.find((definition) => definition.id === 'price');
    expect(price).toMatchObject({ currency: 'MXN', showIf: { enabled: true } });

    const logged = JSON.parse(result.steps[0].events[0].message) as Record<string, unknown>;
    expect(logged.enabled).toBe(true);
    expect(logged.retireAge).toBe(60);
    expect(logged.equity).toBe(0.8);
    expect(logged.spend).toBe(50000);
    expect(logged.swr).toBe(0.04);
    expect(logged.mode).toBe('b');
    expect(logged.label).toBe('hello');
    expect(logged.allFrozen).toBe(true);
    expect(logged.all).toEqual(result.paramValues);
  });

  it('coerces, clamps, snaps, and defaults overrides', () => {
    const result = runScenario(parameterScript, {
      runs: 1,
      params: {
        enabled: false,
        retireAge: 999,
        equity: 0.73,
        spend: '55000',
        swr: 0.25,
        mode: 2,
        label: 42,
        unknownParam: 'ignored',
      },
    });
    expect(result.paramValues).toEqual({
      enabled: false,
      retireAge: 70,
      equity: 0.75,
      spend: 55000,
      swr: 0.1,
      mode: 2,
      label: '42',
      price: 100,
      note: 'shown',
    });
    const logged = JSON.parse(result.steps[0].events[0].message) as Record<string, unknown>;
    expect(logged.mode).toBe(2);
    expect(logged.spend).toBe(55000);
    expect(logged.allFrozen).toBe(true);
  });

  it('accepts string overrides for select options and tabs for text', () => {
    const result = runScenario(parameterScript, {
      runs: 1,
      params: { mode: '2', enabled: 'false', retireAge: '55', label: ' custom label ' },
    });
    expect(result.paramValues.mode).toBe(2);
    expect(result.paramValues.enabled).toBe(false);
    expect(result.paramValues.retireAge).toBe(55);
    expect(result.paramValues.label).toBe(' custom label ');
  });

  it('throws a clear runtime error for an unknown parameter id', () => {
    const source = `
      const config = {
        startAge: 30,
        endAge: 31,
        accounts: [{ id: "cash", balance: 0 }],
        params: [{ id: "known", type: "toggle", label: "Known", default: true }]
      };
      function onYearStart(sim, actions) {
        actions.log(String(sim.param("missing")));
      }
    `;
    let caught: unknown;
    try {
      runScenario(source, { runs: 1 });
    } catch (error) {
      caught = error;
    }
    const info = errorInfoFromUnknown(caught);
    expect(info.hook).toBe('onYearStart');
    expect(info.message).toMatch(/Unknown parameter "missing"/);
    expect(info.message).toMatch(/known/);
  });

  it.each([
    [
      'duplicate ids',
      `[
        { id: "x", type: "toggle", label: "X", default: true },
        { id: "x", type: "text", label: "X2", default: "a" }
      ]`,
      /Duplicate parameter id "x"/,
    ],
    [
      'unknown type',
      `[{ id: "x", type: "color", label: "X", default: "#fff" }]`,
      /type must be/,
    ],
    [
      'slider default outside range',
      `[{ id: "x", type: "slider", label: "X", default: 5, min: 0, max: 1 }]`,
      /default must be at most max/,
    ],
    [
      'select default not in options',
      `[{ id: "x", type: "select", label: "X", default: "z", options: [{ label: "A", value: "a" }] }]`,
      /default must exactly match one of options/,
    ],
    [
      'showIf references an unknown id',
      `[{ id: "x", type: "toggle", label: "X", default: true, showIf: { nope: true } }]`,
      /showIf references unknown parameter "nope"/,
    ],
    [
      'invalid currency code',
      `[{ id: "x", type: "currency", label: "X", default: 10, currency: "DOLLARS" }]`,
      /three-letter currency code/,
    ],
  ])('rejects invalid definitions: %s', (_name, paramsSource, pattern) => {
    const source = `
      const config = {
        startAge: 30,
        endAge: 31,
        accounts: [{ id: "cash", balance: 0 }],
        params: ${paramsSource}
      };
    `;
    let caught: unknown;
    try {
      runScenario(source, { runs: 1 });
    } catch (error) {
      caught = error;
    }
    const info = errorInfoFromUnknown(caught);
    expect(info.name).toBe('ConfigError');
    expect(info.message).toMatch(pattern);
  });
});
