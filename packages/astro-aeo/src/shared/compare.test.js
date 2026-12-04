import { describe, expect, test } from 'vitest';
import { compareCodeUnits } from './compare.js';

describe('compareCodeUnits', () => {
  test('orders by UTF-16 code units, not by locale', () => {
    expect(['b', 'a', 'B', 'é', 'e'].sort(compareCodeUnits)).toEqual(['B', 'a', 'b', 'e', 'é']);
    expect(compareCodeUnits('a', 'a')).toBe(0);
    expect(compareCodeUnits('a', 'b')).toBe(-1);
    expect(compareCodeUnits('b', 'a')).toBe(1);
  });
});
