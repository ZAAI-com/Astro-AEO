import { describe, expect, test } from 'vitest';
import { compareCodeUnits, compareEnglish } from './compare.js';

describe('compareCodeUnits', () => {
  test('orders by UTF-16 code units, not by locale', () => {
    expect(['b', 'a', 'B', 'é', 'e'].sort(compareCodeUnits)).toEqual(['B', 'a', 'b', 'e', 'é']);
    expect(compareCodeUnits('a', 'a')).toBe(0);
    expect(compareCodeUnits('a', 'b')).toBe(-1);
    expect(compareCodeUnits('b', 'a')).toBe(1);
  });
});

describe('compareEnglish', () => {
  test('orders with English collation whatever the machine locale', () => {
    expect(['/zebra', '/t'].sort(compareEnglish)).toEqual(['/t', '/zebra']);
    expect(['Zeta', 'alpha'].sort(compareEnglish)).toEqual(['alpha', 'Zeta']);
    expect(compareEnglish('a', 'a')).toBe(0);
  });

  test('the locale is pinned because collation differs by language', () => {
    // Estonian sorts z between s and t, so an unpinned localeCompare on an Estonian machine
    // puts `/zebra` before `/t`.
    expect('/t'.localeCompare('/zebra', 'et')).toBeGreaterThan(0);
  });
});
