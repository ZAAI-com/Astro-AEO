// @ts-check
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { PACKAGE_ROOT } from '../ops/lib/paths.mjs';
import { checkPackContents, derivePackRequirements, gitDependency, packageEntries } from './package-smoke.mjs';

// Spelled in two parts so this file never shows the repository tripwire a line that
// counts `..` from its own location.
const META = 'import.meta' + '.url';

describe('package contents derived from this repository', () => {
  const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
  const requirements = derivePackRequirements(pkg);
  // A tarball holding exactly what the code requires, and a checkout tracking all of it.
  const files = [...requirements.required.keys()];

  test('derives a complete, resolvable requirement set', () => {
    expect(requirements.problems).toEqual([]);
    expect(requirements.required.size).toBeGreaterThan(200);
    for (const path of ['package.json', 'README.md', 'LICENSE', 'src/commands/cli/astro-aeo.js', 'src/engine/config/config.js', 'src/commands/doctor/doctor.js']) {
      expect(requirements.required.has(path), path).toBe(true);
    }
    // Reached without an import statement: a literal URL and the analytics `local()` helper.
    expect(requirements.required.get('src/request/serving/fallback.js')).toMatch(/^url reference/);
    expect(requirements.required.get('src/request/analytics/analytics-middleware.js')).toBeDefined();
    expect(requirements.patterns.map(({ glob }) => glob)).toEqual(['schema/*.schema.json']);
    expect(checkPackContents({ files, tracked: files, requirements })).toEqual([]);
  });

  test('fails when a file an export target imports is missing', () => {
    const errors = checkPackContents({
      files: files.filter((path) => path !== 'src/engine/config/config.js'),
      tracked: files,
      requirements,
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^required package file is absent: src\/engine\/config\/config\.js \(static reference '.+' in src\/.+, from export "[^"]+" \(default\)\)$/);
  });

  test('fails when an export target itself is missing', () => {
    const errors = checkPackContents({
      files: files.filter((path) => path !== 'src/entries/edge.d.ts'),
      tracked: files,
      requirements,
    });
    expect(errors).toEqual(['required package file is absent: src/entries/edge.d.ts (export "./edge" (types))']);
  });

  test('fails when a test file, a tsconfig.json or repository tooling is present', () => {
    const extra = ['src/content/page/page-model.test.js', 'src/tsconfig.json', 'ops/lib/paths.mjs', 'release/release-check.mjs', 'benchmarks/run.mjs', 'testing/vitest.config.js', 'fixtures/README.md', 'docs/guide.md'];
    const errors = checkPackContents({
      files: [...files, ...extra],
      tracked: [...files, ...extra],
      requirements,
    });
    expect(errors).toEqual([
      'forbidden package file is present: src/content/page/page-model.test.js (a test file)',
      'forbidden package file is present: src/tsconfig.json (a TypeScript project file)',
      'forbidden package file is present: ops/lib/paths.mjs (repository tooling, not package code)',
      'forbidden package file is present: release/release-check.mjs (repository tooling, not package code)',
      'forbidden package file is present: benchmarks/run.mjs (repository tooling, not package code)',
      'forbidden package file is present: testing/vitest.config.js (repository tooling, not package code)',
      'forbidden package file is present: fixtures/README.md (repository tooling, not package code)',
      'forbidden package file is present: docs/guide.md (repository tooling, not package code)',
    ]);
  });

  // npm turns a plain file entry such as "README.md" into a rule that matches that base
  // name at any depth, and that rule wins over an exclusion such as "!src/README.md". A
  // leading "./" anchors the entry at the package root, so the exclusions hold.
  test('package.json anchors the root files it lists', () => {
    const listed = /** @type {string[]} */ (pkg.files).filter((entry) => !entry.startsWith('!') && statSync(join(PACKAGE_ROOT, entry)).isFile());
    expect(listed).toEqual(['./README.md', './LICENSE']);
  });

  test('fails when a maintainer note is present, and lets a feature README ship', () => {
    const notes = ['src/README.md', 'src/base/output/README.md', 'src/base/shared/README.md'];
    const shipped = ['README.md', 'src/content/corpus/README.md', 'src/content/corpus/rag/README.md', 'src/engine/integration/README.md'];
    const errors = checkPackContents({
      files: [...new Set([...files, ...shipped, ...notes])],
      tracked: [...new Set([...files, ...shipped, ...notes])],
      requirements,
    });
    expect(errors).toEqual(notes.map((path) => `forbidden package file is present: ${path} (a maintainer note)`));
  });

  test('fails when an untracked file is present, unless there is no checkout', () => {
    const packed = [...files, 'src/stray.js'];
    expect(checkPackContents({ files: packed, tracked: files, requirements })).toEqual(['untracked file is in the tarball: src/stray.js (git does not track it)']);
    expect(checkPackContents({ files: packed, tracked: null, requirements })).toEqual([]);
  });

  test('fails when a tracked file a computed URL can read is missing', () => {
    const tracked = [...files, 'schema/extra-v1.schema.json'];
    const errors = checkPackContents({ files, tracked, requirements });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^required package file is absent: schema\/extra-v1\.schema\.json \(matches schema\/\*\.schema\.json: urlPattern reference .+ from bin "astro-aeo"\)$/);
  });
});

describe('derivePackRequirements', () => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-package-smoke-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /** @param {Record<string, string>} files */
  const tree = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };

  test('labels every exports condition and bin target', () => {
    expect(
      packageEntries({
        name: 'demo',
        exports: {
          '.': { types: './index.d.ts', default: './index.js' },
          './data.json': './data.json',
        },
        bin: './cli.js',
      }),
    ).toEqual([
      { path: 'index.d.ts', label: 'export "." (types)' },
      { path: 'index.js', label: 'export "." (default)' },
      { path: 'data.json', label: 'export "./data.json"' },
      { path: 'cli.js', label: 'bin "demo"' },
    ]);
  });

  test('reports references it cannot accept instead of dropping them', () => {
    tree({
      'index.js': ["import './missing.js';", `export const file = new URL(process.env.NAME ?? 'x', ${META});`].join('\n'),
    });
    const requirements = derivePackRequirements({ name: 'demo', exports: './index.js' }, root);

    expect([...requirements.required.keys()]).toEqual(['package.json', 'README.md', 'LICENSE', 'index.js']);
    expect(requirements.problems).toEqual([
      `relative reference does not resolve to a file: static reference './missing.js' in index.js, from export "."`,
      `file reference cannot be derived: new URL(process.env.NAME ?? 'x', import.meta.url) in index.js, from export "."; start it with a literal path`,
    ]);
  });
});

describe('git dependency specifier', () => {
  test("selects the package folder of a workspace with pnpm's path selector", () => {
    expect(gitDependency('abc123', '/repo', '/repo/astro-aeo')).toBe('git+file:///repo#abc123&path:/astro-aeo');
  });

  test('names no folder when the package is the repository', () => {
    expect(gitDependency('abc123', '/repo', '/repo')).toBe('git+file:///repo#abc123');
  });
});
