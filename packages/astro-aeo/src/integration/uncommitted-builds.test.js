import { afterEach, describe, expect, test } from 'vitest';
import { drainUncommittedBuilds, guardUncommittedBuild } from './uncommitted-builds.js';

// The drain is called directly: emitting 'exit' on the test process would run
// every other listener too.
afterEach(() => {
  drainUncommittedBuilds();
});

describe('uncommitted builds', () => {
  test('the drain runs every armed callback once and clears them', () => {
    const calls = [];
    guardUncommittedBuild(() => calls.push('first'));
    guardUncommittedBuild(() => calls.push('second'));

    drainUncommittedBuilds();
    drainUncommittedBuilds();

    expect(calls).toEqual(['first', 'second']);
  });

  test('a throwing callback does not stop the others and the drain never throws', () => {
    const calls = [];
    guardUncommittedBuild(() => {
      throw new Error('abort failed');
    });
    guardUncommittedBuild(() => calls.push('after'));

    expect(() => drainUncommittedBuilds()).not.toThrow();
    expect(calls).toEqual(['after']);
  });

  test('release removes one callback and leaves the others armed', () => {
    const calls = [];
    const release = guardUncommittedBuild(() => calls.push('released'));
    guardUncommittedBuild(() => calls.push('armed'));

    release();
    release();
    drainUncommittedBuilds();

    expect(calls).toEqual(['armed']);
  });

  test('arming many builds adds at most one exit listener', () => {
    const before = process.listenerCount('exit');
    const releases = Array.from({ length: 5 }, () => guardUncommittedBuild(() => {}));
    const armed = process.listenerCount('exit');
    for (const release of releases) release();
    guardUncommittedBuild(() => {});

    expect(armed - before).toBeLessThanOrEqual(1);
    expect(process.listenerCount('exit')).toBe(armed);
  });
});
