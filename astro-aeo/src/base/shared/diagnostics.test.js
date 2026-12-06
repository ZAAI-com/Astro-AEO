import { describe, expect, test } from 'vitest';
import { uniqueDiagnostics } from './diagnostics.js';

/** @param {Record<string, unknown>} [extra] */
const diagnostic = (extra = {}) => ({ version: 1, code: 'plugin-error', severity: 'warning', message: 'Plugin failed.', pathname: '/a/', ...extra });

describe('uniqueDiagnostics', () => {
  test('keeps the first of each repeated diagnostic', () => {
    const first = diagnostic({ details: { plugin: 'a' } });
    const kept = uniqueDiagnostics([first, diagnostic({ details: { plugin: 'b' } }), diagnostic({ pathname: undefined }), diagnostic({ pathname: null })]);
    expect(kept).toHaveLength(2);
    expect(kept[0]).toBe(first);
  });

  test('compares details only when asked to', () => {
    const list = [diagnostic({ details: { plugin: 'a' } }), diagnostic({ details: { plugin: 'b' } }), diagnostic({ details: { plugin: 'a' } })];
    expect(uniqueDiagnostics(list, { details: true })).toHaveLength(2);
    expect(uniqueDiagnostics([diagnostic(), diagnostic({ details: null })], { details: true })).toHaveLength(1);
  });

  test('treats details with keys in a different order as the same', () => {
    const list = [diagnostic({ details: { plugin: 'a', stage: 'page', nested: { y: 1, x: 2 } } }), diagnostic({ details: { nested: { x: 2, y: 1 }, stage: 'page', plugin: 'a' } })];
    expect(uniqueDiagnostics(list, { details: true })).toEqual([list[0]]);
  });

  test('does not throw for details that are not JSON', () => {
    const cyclic = /** @type {Record<string, unknown>} */ ({ plugin: 'a' });
    cyclic.self = cyclic;
    const fn = () => {};
    const list = [diagnostic({ details: cyclic }), diagnostic({ details: cyclic }), diagnostic({ details: { run: fn, plugin: 'a' } }), diagnostic({ details: { run: fn, plugin: 'a' } }), diagnostic({ details: { plugin: 'a' } }), diagnostic({ details: { big: 1n } })];
    const kept = uniqueDiagnostics(list, { details: true });
    expect(kept).toEqual([list[0], list[1], list[2], list[5]]);
  });

  test('still compares details that canonical JSON rejects by their JSON text', () => {
    // biome-ignore lint/suspicious/noSparseArray: a sparse array is the case canonical JSON rejects
    const list = [diagnostic({ details: { list: [1, , 3] } }), diagnostic({ details: { list: [1, null, 3] } })];
    expect(uniqueDiagnostics(list, { details: true })).toEqual([list[0]]);
  });
});
