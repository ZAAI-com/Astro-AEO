import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { outputRootId, ownershipManifestPath, readRecordedOutputFolder } from './ownership.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function project() {
  const root = mkdtempSync(join(tmpdir(), 'aeo-ownership-'));
  roots.push(root);
  return root;
}

/** @param {string} root @param {string} folder @param {Record<string, unknown>} [over] */
function ledger(root, folder, over = {}) {
  mkdirSync(join(root, '.astro', 'aeo-cache'), { recursive: true });
  writeFileSync(ownershipManifestPath(root), JSON.stringify({ version: 1, outputRootId: outputRootId(join(root, folder)), base: '/', artifacts: [], groups: [], ...over }));
}

describe('readRecordedOutputFolder', () => {
  test.each([
    ['dist', '/'],
    ['dist/client', '/'],
    ['.cloudflare/output/v1/workers/default/assets', '/'],
    ['.cloudflare/output/v1/workers/default/assets/docs', '/docs/'],
  ])('finds %s', (folder, base) => {
    const root = project();
    ledger(root, folder, { base });
    expect(readRecordedOutputFolder(root)).toBe(folder);
  });

  test('is null without a ledger, for an unknown folder or a malformed ledger', () => {
    const root = project();
    expect(readRecordedOutputFolder(root)).toBeNull();
    ledger(root, 'build');
    expect(readRecordedOutputFolder(root)).toBeNull();
    ledger(root, 'dist/client', { groups: undefined });
    expect(readRecordedOutputFolder(root)).toBeNull();
  });

  // Each ledger records the folder as reached through the link, so only the link check refuses it.
  test('refuses a linked project, a linked cache folder and a linked ledger', () => {
    const root = project();
    const recordedAt = (/** @type {string} */ path) => ({ outputRootId: outputRootId(join(path, 'dist/client')) });
    const linkedProject = join(root, 'linked');
    mkdirSync(join(root, 'real'));
    ledger(join(root, 'real'), 'dist/client', recordedAt(linkedProject));
    symlinkSync(join(root, 'real'), linkedProject);
    expect(readRecordedOutputFolder(linkedProject)).toBeNull();

    const throughCache = join(root, 'cache-link');
    mkdirSync(join(root, 'cache-target'));
    ledger(join(root, 'cache-target'), 'dist/client', recordedAt(throughCache));
    mkdirSync(throughCache);
    symlinkSync(join(root, 'cache-target', '.astro'), join(throughCache, '.astro'));
    expect(readRecordedOutputFolder(throughCache)).toBeNull();

    const throughFile = join(root, 'file-link');
    mkdirSync(join(root, 'file-target'));
    ledger(join(root, 'file-target'), 'dist/client', recordedAt(throughFile));
    mkdirSync(join(throughFile, '.astro', 'aeo-cache'), { recursive: true });
    symlinkSync(ownershipManifestPath(join(root, 'file-target')), ownershipManifestPath(throughFile));
    expect(readRecordedOutputFolder(throughFile)).toBeNull();
  });

  test('follows a link above the project to the path the build recorded', () => {
    const root = realpathSync(project());
    mkdirSync(join(root, 'real', 'site'), { recursive: true });
    ledger(join(root, 'real', 'site'), 'dist/client');
    symlinkSync(join(root, 'real'), join(root, 'above'));
    expect(readRecordedOutputFolder(join(root, 'above', 'site'))).toBe('dist/client');
  });
});
