// @ts-check
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { clearProcessingCachesBelow } from '../clear-processing-caches.js';

/** @param {string} project */
const processing = (project) => join(project, '.astro', 'aeo-cache', 'processing-v1');

/** @param {string} directory */
function seed(directory) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'entry.json'), '{}\n');
}

describe('processing cache cleanup', () => {
  /** @type {string} */
  let root;
  /** @type {Record<string, string>} */
  let paths;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'astro-aeo-clear-caches-'));
    paths = {
      shallow: join(root, 'shallow'),
      variant: join(root, 'kind', 'name', 'variant'),
      tooDeep: join(root, 'kind', 'name', 'variant', 'deeper'),
      dependency: join(root, 'shallow', 'node_modules', 'package'),
    };
    for (const project of Object.values(paths)) seed(processing(project));
    seed(join(paths.shallow, '.astro', 'aeo-cache', 'other'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('removes processing-v1 down to the depth limit and nothing else', () => {
    const removed = clearProcessingCachesBelow(root, 3);

    expect(removed.sort()).toEqual([processing(paths.shallow), processing(paths.variant)].sort());
    expect(existsSync(processing(paths.shallow))).toBe(false);
    expect(existsSync(processing(paths.variant))).toBe(false);
    // One level past the limit, and inside node_modules, the cache stays.
    expect(existsSync(processing(paths.tooDeep))).toBe(true);
    expect(existsSync(processing(paths.dependency))).toBe(true);
    // The rest of aeo-cache beside processing-v1 is never touched.
    expect(existsSync(join(paths.shallow, '.astro', 'aeo-cache', 'other', 'entry.json'))).toBe(true);
  });

  test('treats a missing start folder as nothing to clear', () => {
    expect(clearProcessingCachesBelow(join(root, 'missing'), 3)).toEqual([]);
  });

  test('treats a start that is a file or a symbolic link as nothing to clear', (context) => {
    const outside = mkdtempSync(join(tmpdir(), 'astro-aeo-clear-caches-outside-'));
    const walked = mkdtempSync(join(tmpdir(), 'astro-aeo-clear-caches-start-'));
    try {
      writeFileSync(join(walked, 'file'), 'not a folder\n');
      expect(clearProcessingCachesBelow(join(walked, 'file'), 3)).toEqual([]);
      seed(processing(outside));
      seed(processing(join(outside, 'project')));
      try {
        symlinkSync(outside, join(walked, 'linked'), 'dir');
      } catch {
        context.skip('this platform cannot create symbolic links');
      }
      expect(clearProcessingCachesBelow(join(walked, 'linked'), 3)).toEqual([]);
      expect(existsSync(join(processing(outside), 'entry.json'))).toBe(true);
      expect(existsSync(join(processing(join(outside, 'project')), 'entry.json'))).toBe(true);
    } finally {
      rmSync(walked, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test('skips a project whose .astro or aeo-cache is a symbolic link outside the walk', (context) => {
    const outside = mkdtempSync(join(tmpdir(), 'astro-aeo-clear-caches-outside-'));
    const walked = mkdtempSync(join(tmpdir(), 'astro-aeo-clear-caches-linked-'));
    try {
      seed(join(outside, 'aeo-cache', 'processing-v1'));
      seed(join(outside, 'cache-only', 'processing-v1'));
      mkdirSync(join(walked, 'by-cache', '.astro'), { recursive: true });
      try {
        symlinkSync(outside, join(walked, '.astro'), 'dir');
        symlinkSync(join(outside, 'cache-only'), join(walked, 'by-cache', '.astro', 'aeo-cache'), 'dir');
      } catch {
        context.skip('this platform cannot create symbolic links');
      }
      expect(clearProcessingCachesBelow(walked, 1)).toEqual([]);
      expect(existsSync(join(outside, 'aeo-cache', 'processing-v1', 'entry.json'))).toBe(true);
      expect(existsSync(join(outside, 'cache-only', 'processing-v1', 'entry.json'))).toBe(true);
    } finally {
      rmSync(walked, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
