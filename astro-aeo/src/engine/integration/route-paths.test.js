import { afterEach, describe, expect, test, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicRuntimePathnames } from './route-paths.js';

// List every directory in reverse, so the result cannot depend on the filesystem's own order.
vi.mock('node:fs', async (importOriginal) => {
  const actual = /** @type {typeof import('node:fs')} */ (await importOriginal());
  return { ...actual, readdirSync: (/** @type {any[]} */ ...args) => /** @type {any} */ (actual.readdirSync)(...args).reverse() };
});

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('publicRuntimePathnames', () => {
  test('sorts public files by code unit whatever order the directory lists them in', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-route-paths-'));
    roots.push(root);
    mkdirSync(join(root, 'docs'));
    for (const file of ['b.txt', 'a.txt', 'C.txt', 'docs/z.txt', 'docs/a.txt', 'z.txt']) writeFileSync(join(root, file), '');
    expect(publicRuntimePathnames(pathToFileURL(`${root}/`))).toEqual(['/C.txt', '/a.txt', '/b.txt', '/docs/a.txt', '/docs/z.txt', '/z.txt']);
  });
});
