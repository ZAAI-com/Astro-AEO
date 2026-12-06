import { describe, expect, test } from 'vitest';
import { isPlainObject } from './object.js';

describe('isPlainObject', () => {
  test('accepts object literals and null-prototype objects only', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(new Proxy({}, {}))).toBe(true);
    for (const value of [null, undefined, [], new Date(), new Map(), 'x', 1, () => {}, new Proxy([], {})]) expect(isPlainObject(value)).toBe(false);
  });

  test('treats a Proxy whose inspection throws as not plain', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(isPlainObject(proxy)).toBe(false);
    const throwing = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error('boom');
        },
      },
    );
    expect(isPlainObject(throwing)).toBe(false);
  });
});
