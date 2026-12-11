import { afterEach, describe, expect, test, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeDiagnosticsManifest } from './diagnostics.js';

// The writer names its temporary file with randomUUID(); delegating to the real one keeps every
// name unique, and one test pins a name to plant a link exactly where the writer will open.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = /** @type {typeof import('node:crypto')} */ (await importOriginal());
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

const roots = [];
/** Whether this platform lets the tests create symbolic links (Windows may not). */
const canSymlink = (() => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-diagnostics-'));
  try {
    symlinkSync(root, join(root, 'link'), 'dir');
    return true;
  } catch {
    return false;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})();

/** @param {string} prefix */
function temporaryRoot(prefix = 'astro-aeo-diagnostics-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

const page = { pathname: '/x', diagnostics: [] };
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('writeDiagnosticsManifest', () => {
  test('writes only private metadata and never page content', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-diagnostics-'));
    roots.push(root);
    const output = writeDiagnosticsManifest(
      root,
      [
        {
          pathname: '/x',
          markdown: 'SECRET MARKDOWN',
          htmlPath: '/tmp/x.html',
          mdPath: '/tmp/x.md',
          source: { strategy: 'marker', path: 'src/x.md' },
          extraction: {
            strategy: 'main',
            selectedNodes: 1,
            removedNodes: 2,
            inputCharacters: 100,
            outputCharacters: 20,
            fallbackReason: 'no-match',
            body: 'SECRET CATALOG BODY',
            keptHtmlBlocks: -1,
          },
          diagnostics: [],
        },
      ],
      [
        {
          version: 1,
          code: 'safe-finding',
          severity: 'warning',
          message: 'Actionable metadata only.',
          pathname: '/x',
          details: { source: 'SECRET SOURCE', marker: '<script data-astro-aeo-marker>' },
        },
      ],
      new Date('2026-08-05T00:00:00.000Z'),
    );
    expect(output).toBe(join(root, '.astro', 'aeo-cache', 'diagnostics-v1.json'));
    const raw = readFileSync(output, 'utf8');
    expect(raw).not.toContain('SECRET MARKDOWN');
    expect(raw).not.toContain('/tmp/x.html');
    expect(raw).not.toContain('SECRET SOURCE');
    expect(raw).not.toContain('astro-aeo-marker');
    expect(raw).not.toContain('SECRET CATALOG BODY');
    expect(JSON.parse(raw).pages[0].extraction).toEqual({ strategy: 'main', selectedNodes: 1, removedNodes: 2, inputCharacters: 100, outputCharacters: 20, fallbackReason: 'no-match' });
    expect(JSON.parse(raw)).toMatchObject({
      version: 1,
      pages: [{ pathname: '/x', source: 'marker', sourcePath: 'src/x.md' }],
      diagnostics: [{ code: 'safe-finding', pathname: '/x' }],
    });
  });

  test.skipIf(process.platform === 'win32')('writes the manifest with mode 0600 and leaves no temporary file', () => {
    const root = temporaryRoot();
    const output = writeDiagnosticsManifest(root, [page]);

    expect(statSync(output).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(output, 'utf8')).pages).toEqual([{ pathname: '/x', diagnostics: [] }]);
    expect(readdirSync(join(root, '.astro', 'aeo-cache'))).toEqual(['diagnostics-v1.json']);
  });

  test.skipIf(!canSymlink)('refuses to write through a symlinked aeo-cache that points outside the project', () => {
    const root = temporaryRoot();
    const outside = temporaryRoot('astro-aeo-diagnostics-outside-');
    mkdirSync(join(root, '.astro'));
    symlinkSync(outside, join(root, '.astro', 'aeo-cache'), 'dir');

    expect(() => writeDiagnosticsManifest(root, [page])).toThrow(/diagnostics manifest destination ancestry is unsafe/);
    expect(readdirSync(outside)).toEqual([]);
  });

  test.skipIf(!canSymlink)('refuses to create the cache folder through a symlinked .astro', () => {
    const root = temporaryRoot();
    const outside = temporaryRoot('astro-aeo-diagnostics-outside-');
    symlinkSync(outside, join(root, '.astro'), 'dir');

    expect(() => writeDiagnosticsManifest(root, [page])).toThrow(/diagnostics manifest destination ancestry is unsafe/);
    expect(readdirSync(outside)).toEqual([]);
  });

  test.skipIf(!canSymlink)('never follows a pre-planted temporary-file symlink', () => {
    const root = temporaryRoot();
    const outside = temporaryRoot('astro-aeo-diagnostics-outside-');
    const target = join(outside, 'target.txt');
    writeFileSync(target, 'untouched');
    const directory = join(root, '.astro', 'aeo-cache');
    mkdirSync(directory, { recursive: true });
    // The name the writer used before it made the temporary file unique.
    symlinkSync(target, join(directory, `.diagnostics-v1.${process.pid}.tmp`));

    const output = writeDiagnosticsManifest(root, [page]);

    expect(readFileSync(target, 'utf8')).toBe('untouched');
    expect(JSON.parse(readFileSync(output, 'utf8')).version).toBe(1);
  });

  test.skipIf(!canSymlink)('refuses a symlink planted at the exact temporary name it opens', () => {
    const root = temporaryRoot();
    const outside = temporaryRoot('astro-aeo-diagnostics-outside-');
    const target = join(outside, 'target.txt');
    writeFileSync(target, 'untouched');
    const directory = join(root, '.astro', 'aeo-cache');
    mkdirSync(directory, { recursive: true });
    vi.mocked(randomUUID).mockReturnValueOnce('fixed');
    symlinkSync(target, join(directory, `.diagnostics-v1.${process.pid}.fixed.tmp`));

    // O_CREAT | O_EXCL fails on any existing entry, a link included, before anything is written.
    expect(() => writeDiagnosticsManifest(root, [page])).toThrow(expect.objectContaining({ code: 'EEXIST' }));
    expect(readFileSync(target, 'utf8')).toBe('untouched');
    expect(readdirSync(directory)).toEqual([`.diagnostics-v1.${process.pid}.fixed.tmp`]);
  });
});
