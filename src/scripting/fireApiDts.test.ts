import { describe, expect, it } from 'vitest';
import { fireApiDts } from './fireApiDts';
import { FIRE_SNIPPETS } from './snippets';

describe('Monaco extraLib and snippets', () => {
  it('ships one fire-api declaration string covering config, params, sim, actions, and hooks', () => {
    expect(fireApiDts.length).toBeGreaterThan(15_000);
    expect(fireApiDts).toContain('interface FireConfig');
    expect(fireApiDts).toContain('interface ParamDefinition');
    expect(fireApiDts).toContain('interface FireSim');
    expect(fireApiDts).toContain('interface FireActions');
    expect(fireApiDts).toContain('param(id: string): ParamValue');
    expect(fireApiDts).toContain('allParams(): ParamValues');
    expect(fireApiDts).toContain('withdrawOrdered(');
    expect(fireApiDts).toContain('interface FireHooks');
    expect(fireApiDts).not.toMatch(/^\s*export\s/m);
  });

  it('provides the required fire:* snippets with JSDoc-typed hooks', () => {
    const labels = FIRE_SNIPPETS.map((snippet) => snippet.label);
    expect(labels).toEqual(
      expect.arrayContaining(['fire:mexico', 'fire:coast', 'fire:barista', 'fire:debt', 'fire:params']),
    );
    const typed = FIRE_SNIPPETS.filter((snippet) => snippet.insertText.includes('function on'));
    for (const snippet of typed) {
      expect(snippet.insertText).toContain('@param {FireSim} sim');
      expect(snippet.insertText).toContain('@param {FireActions} actions');
    }
  });
});
