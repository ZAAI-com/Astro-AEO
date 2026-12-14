import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { outputRootId, ownershipManifestPath, readRecordedBuild, readRecordedOutputFolder } from './ownership.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function project() {
  const root = mkdtempSync(join(tmpdir(), 'aeo-ownership-'));
  roots.push(root);
  return root;
}

/** The build folder itself: a ledger names only a folder that still exists. */
function built(/** @type {string} */ root, /** @type {string} */ folder) {
  mkdirSync(join(root, folder), { recursive: true });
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
    built(root, folder);
    ledger(root, folder, { base });
    expect(readRecordedOutputFolder(root)).toBe(folder);
  });

  // A folder deleted since the build cannot be read; the commands then fall back to `dist`.
  test('is null when the recorded folder is gone', () => {
    const root = project();
    built(root, 'dist/client');
    ledger(root, 'dist/client');
    expect(readRecordedOutputFolder(root)).toBe('dist/client');
    rmSync(join(root, 'dist', 'client'), { recursive: true });
    expect(readRecordedOutputFolder(root)).toBeNull();
    expect(readRecordedBuild(root)).toBeNull();
  });

  test('is null without a ledger, for an unknown folder or a malformed ledger', () => {
    const root = project();
    expect(readRecordedOutputFolder(root)).toBeNull();
    built(root, 'build');
    built(root, 'dist/client');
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
    built(join(root, 'real'), 'dist/client');
    ledger(join(root, 'real'), 'dist/client', recordedAt(linkedProject));
    symlinkSync(join(root, 'real'), linkedProject);
    expect(readRecordedOutputFolder(linkedProject)).toBeNull();

    const throughCache = join(root, 'cache-link');
    mkdirSync(join(root, 'cache-target'));
    ledger(join(root, 'cache-target'), 'dist/client', recordedAt(throughCache));
    built(throughCache, 'dist/client');
    symlinkSync(join(root, 'cache-target', '.astro'), join(throughCache, '.astro'));
    expect(readRecordedOutputFolder(throughCache)).toBeNull();

    const throughFile = join(root, 'file-link');
    mkdirSync(join(root, 'file-target'));
    ledger(join(root, 'file-target'), 'dist/client', recordedAt(throughFile));
    mkdirSync(join(throughFile, '.astro', 'aeo-cache'), { recursive: true });
    built(throughFile, 'dist/client');
    symlinkSync(ownershipManifestPath(join(root, 'file-target')), ownershipManifestPath(throughFile));
    expect(readRecordedOutputFolder(throughFile)).toBeNull();
  });

  // A ledger is a file in the project; one made by hand must not lead a command out of it.
  test('never names a folder outside the output folders, whatever the base', () => {
    const root = project();
    mkdirSync(join(root, 'outside'));
    for (const base of ['/../outside', '/../../outside', '/docs/../../outside', '/./x', '/docs//x', '/a\\..\\..\\outside', '/x\0']) {
      // Each ledger records the escaped folder exactly as joining the base would reach it.
      ledger(root, '', { base, outputRootId: outputRootId(join(root, 'dist', ...base.split('/').filter(Boolean))) });
      expect(readRecordedOutputFolder(root), base).toBeNull();
      expect(readRecordedBuild(root), base).toBeNull();
    }
    ledger(root, 'outside', { base: '/../outside' });
    expect(readRecordedOutputFolder(root)).toBeNull();
  });

  test('takes the plain folders of a base with a bad part, and keeps them for a good one', () => {
    const root = project();
    built(root, 'dist');
    ledger(root, 'dist', { base: '/../outside/' });
    expect(readRecordedBuild(root)).toEqual({ folder: 'dist', base: undefined });
    ledger(root, 'dist', { base: '/docs/' });
    expect(readRecordedBuild(root)).toEqual({ folder: 'dist', base: '/docs' });
    ledger(root, 'dist', { base: '/' });
    expect(readRecordedBuild(root)).toEqual({ folder: 'dist', base: undefined });
  });

  // The ledger records the base encoded; Cloudflare 15 nests its assets under the decoded name.
  test('finds a folder under a base the ledger records encoded, and returns the base decoded', () => {
    const root = project();
    const assets = '.cloudflare/output/v1/workers/default/assets';
    built(root, `${assets}/café/docs a`);
    ledger(root, `${assets}/café/docs a`, { base: '/caf%C3%A9/docs%20a/' });
    expect(readRecordedBuild(root)).toEqual({ folder: `${assets}/café/docs a`, base: '/café/docs a' });
  });

  test('refuses a base whose decoded parts would leave the folder, and one with a malformed escape', () => {
    const root = project();
    built(root, 'dist');
    built(root, 'outside');
    for (const base of ['/%2E%2E/outside', '/docs/%2e%2e/%2e%2e/outside', '/a%2F..%2F..%2Foutside', '/a%5C..%5Coutside', '/x%00']) {
      ledger(root, '', { base, outputRootId: outputRootId(join(root, 'dist', ...decodeURIComponent(base).split(/[\\/]/).filter(Boolean))) });
      expect(readRecordedBuild(root), base).toBeNull();
    }
    ledger(root, 'dist', { base: '/%E0%A4%A/' });
    expect(readRecordedBuild(root)).toEqual({ folder: 'dist', base: undefined });
  });

  test('reads a base with a long run of slashes in one pass', () => {
    const root = project();
    const base = `/docs${'/'.repeat(200_000)}x`;
    built(root, 'dist');
    ledger(root, 'dist', { base });
    const started = performance.now();
    expect(readRecordedBuild(root)).toEqual({ folder: 'dist', base: undefined });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test('refuses a recorded folder with a link at or below the project', () => {
    const root = realpathSync(project());
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(join(elsewhere, 'client'), { recursive: true });
    const site = join(root, 'site');
    mkdirSync(site);
    symlinkSync(elsewhere, join(site, 'dist'));
    ledger(site, 'dist/client');
    expect(readRecordedOutputFolder(site)).toBeNull();

    const linkedLeaf = join(root, 'leaf');
    mkdirSync(join(linkedLeaf, 'dist'), { recursive: true });
    symlinkSync(join(elsewhere, 'client'), join(linkedLeaf, 'dist', 'client'));
    ledger(linkedLeaf, 'dist/client');
    expect(readRecordedOutputFolder(linkedLeaf)).toBeNull();

    const fileInPath = join(root, 'file');
    mkdirSync(fileInPath);
    writeFileSync(join(fileInPath, 'dist'), '');
    ledger(fileInPath, 'dist/client');
    expect(readRecordedOutputFolder(fileInPath)).toBeNull();

    const plain = join(root, 'plain');
    mkdirSync(join(plain, 'dist', 'client'), { recursive: true });
    ledger(plain, 'dist/client');
    expect(readRecordedOutputFolder(plain)).toBe('dist/client');
  });

  test('follows a link above the project to the path the build recorded', () => {
    const root = realpathSync(project());
    built(join(root, 'real', 'site'), 'dist/client');
    ledger(join(root, 'real', 'site'), 'dist/client');
    symlinkSync(join(root, 'real'), join(root, 'above'));
    expect(readRecordedOutputFolder(join(root, 'above', 'site'))).toBe('dist/client');
  });
});
