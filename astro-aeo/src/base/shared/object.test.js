import { describe, expect, test } from 'vitest';
import { isPlainObject, isRecord } from './object.js';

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

describe('isRecord', () => {
  test('accepts any non-null, non-array object, whatever its prototype', () => {
    for (const value of [{}, Object.create(null), new Date(), new Map(), new Proxy({}, {})]) expect(isRecord(value)).toBe(true);
    for (const value of [null, undefined, [], new Proxy([], {}), 'x', 1, () => {}]) expect(isRecord(value)).toBe(false);
  });

  test('treats a revoked Proxy as not a record instead of throwing', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(isRecord(proxy)).toBe(false);
  });
});
