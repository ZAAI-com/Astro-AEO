import { describe, expect, test } from 'vitest';
import { canonicalJson, sha256Digest, sha256Hex } from './hash.js';

describe('canonical corpus data', () => {
  test('sorts object keys recursively and preserves array order', () => {
    expect(canonicalJson({ z: 1, a: { y: 2, x: [3, 1] } })).toBe('{"a":{"x":[3,1],"y":2},"z":1}');
    expect(() => canonicalJson({ bad: Number.NaN })).toThrow(/non-finite/);
    const cyclic = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cycle/);
  });

  test('rejects array holes and index getters, and keeps ordinary arrays unchanged', () => {
    // biome-ignore lint/suspicious/noSparseArray: a sparse array is one of the rejected inputs
    expect(() => canonicalJson({ list: [1, , 3] })).toThrow('$.list[1] is a hole in a sparse array.');
    expect(() => canonicalJson(new Array(2))).toThrow('$[0] is a hole in a sparse array.');
    let calls = 0;
    const getter = Object.defineProperty([1, 2], 0, {
      get() {
        calls++;
        return 7;
      },
      enumerable: true,
    });
    expect(() => canonicalJson([getter])).toThrow('$[0][0] is an accessor.');
    expect(calls).toBe(0);
    expect(canonicalJson([])).toBe('[]');
    expect(canonicalJson([null, 1, 'a', [true, { b: 1, a: [] }], { z: [0, -0] }])).toBe('[null,1,"a",[true,{"a":[],"b":1}],{"z":[0,0]}]');
    expect(() => canonicalJson([undefined])).toThrow('$[0] is not a JSON value.');
  });

  test('hashes exact UTF-8 bytes with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Digest('abc')).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
