// @ts-check
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { clearProcessingCachesBelow } from '../setup/clear-processing-caches.js';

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
    expect(existsSync(join(paths.shallow, '.astro', 'aeo-cache', 'other', 'entry.json'))).toBe(
      true,
    );
  });

  test('treats a missing start folder as nothing to clear', () => {
    expect(clearProcessingCachesBelow(join(root, 'missing'), 3)).toEqual([]);
  });
});
