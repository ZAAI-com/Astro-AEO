import { beforeAll, describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT, fixture } from '../../../test/setup/paths.js';

// The fixture lists an integration after aeo() whose astro:build:done throws, so
// the sitemap finalizer that would commit the build's output never runs.
const FIXTURE = fixture('sites', 'marker-failure');
const DIST = join(FIXTURE, 'dist');
const CACHE = join(FIXTURE, '.astro', 'aeo-cache');
let result;
let output;

/** @param {string} directory @returns {string[]} */
function filesBelow(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

beforeAll(() => {
  rmSync(DIST, { recursive: true, force: true });
  result = spawnSync('node', [ASTRO_BIN, 'build', '--root', FIXTURE], {
    cwd: PACKAGE_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
});

describe('a build that fails after the Astro-AEO step', () => {
  test('fails with the error of the later integration', () => {
    expect(result.status, output).not.toBe(0);
    expect(output).toContain('boom');
  });

  test('leaves no source marker in the built HTML', () => {
    const pages = filesBelow(DIST).filter((path) => path.endsWith('.html'));
    expect(pages.length, output).toBeGreaterThan(0);
    for (const page of pages) {
      const html = readFileSync(page, 'utf8');
      expect(html, page).not.toContain('data-astro-aeo-marker');
      expect(html, page).not.toContain('data-astro-aeo-head');
      expect(html, page).not.toContain('Private source channel');
    }
  });

  test('leaves no build lock behind', () => {
    expect(existsSync(CACHE), output).toBe(true);
    expect(filesBelow(CACHE).filter((path) => basename(path) === 'lock')).toEqual([]);
  });
});
