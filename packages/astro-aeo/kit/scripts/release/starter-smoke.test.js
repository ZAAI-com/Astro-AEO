// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { derivePackRequirements } from './package-smoke.mjs';
import { STARTER_ROOT, checkStarterPack } from './starter-smoke.mjs';

const required = new Map([
  ['package.json', 'always shipped'],
  ['README.md', 'always shipped'],
  ['LICENSE', 'always shipped'],
  ['src/create-astro-aeo.js', 'bin "create-astro-aeo"'],
]);
const recipes = new Map([
  ['blog', ['README.md', 'package.json', 'src/pages/index.astro']],
  ['emdash', ['.gitignore', 'package.json', 'seed/seed.json']],
]);
const complete = [
  ...required.keys(),
  'src/cli.js',
  'templates/manifest.json',
  'templates/blog/README.md',
  'templates/blog/package.json',
  'templates/blog/src/pages/index.astro',
  'templates/emdash/_gitignore',
  'templates/emdash/package.json',
  'templates/emdash/seed/seed.json',
];

/** @param {string[]} files */
const check = (files) => checkStarterPack({ files, required, shipped: ['src/cli.js'], recipes });

describe('checkStarterPack', () => {
  test('accepts the command, its modules and every recipe as a template', () => {
    expect(check(complete)).toEqual([]);
  });

  test('requires every tracked recipe file, renamed, and the manifest', () => {
    expect(
      check(
        complete.filter(
          (path) => path !== 'templates/emdash/_gitignore' && path !== 'templates/manifest.json',
        ),
      ),
    ).toEqual([
      'required starter file is absent: templates/manifest.json (the template manifest)',
      'required starter file is absent: templates/emdash/_gitignore (tracked in recipes/emdash)',
    ]);
  });

  test('rejects tests, build output, a .gitignore and anything else', () => {
    expect(
      check([
        ...complete,
        'src/cli.test.js',
        'templates/blog/node_modules/astro/package.json',
        'templates/blog/dist/index.html',
        'templates/emdash/.gitignore',
        'src/tsconfig.json',
      ]),
    ).toEqual([
      'unexpected file in the starter tarball: src/cli.test.js',
      'forbidden starter file is present: src/cli.test.js (a test file)',
      'unexpected file in the starter tarball: templates/blog/node_modules/astro/package.json',
      'build output is in the starter tarball: templates/blog/node_modules/astro/package.json',
      'unexpected file in the starter tarball: templates/blog/dist/index.html',
      'build output is in the starter tarball: templates/blog/dist/index.html',
      'unexpected file in the starter tarball: templates/emdash/.gitignore',
      'a .gitignore is in the starter tarball (npm would drop it): templates/emdash/.gitignore',
      'unexpected file in the starter tarball: src/tsconfig.json',
      'forbidden starter file is present: src/tsconfig.json (a TypeScript project file)',
    ]);
  });

  test('fails when there are no recipes to compare with', () => {
    expect(
      checkStarterPack({ files: [...required.keys()], required, shipped: [], recipes: new Map() }),
    ).toEqual([
      'no recipes found to compare the templates with',
      'required starter file is absent: templates/manifest.json (the template manifest)',
    ]);
  });
});

describe('the starter package', () => {
  test('its bin reaches only its own modules', () => {
    const pkg = JSON.parse(readFileSync(join(STARTER_ROOT, 'package.json'), 'utf8'));
    const requirements = derivePackRequirements(pkg, STARTER_ROOT);
    expect(requirements.problems).toEqual([]);
    expect([...requirements.required.keys()].sort()).toEqual([
      'LICENSE',
      'README.md',
      'package.json',
      'src/args.js',
      'src/cli.js',
      'src/create-astro-aeo.js',
      'src/package-manager.js',
      'src/scaffold.js',
      'src/templates.js',
    ]);
  });

  // npm reads lifecycle scripts by name: prepack writes templates/, postpack removes it.
  test('packs templates/ at pack time and never ships the pack script', () => {
    const pkg = JSON.parse(readFileSync(join(STARTER_ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.prepack).toBe('node src/pack-templates.js');
    expect(pkg.scripts.postpack).toBe('node src/pack-templates.js --clean');
    expect(pkg.files).toContain('templates');
    expect(pkg.files).toContain('!src/pack-templates.js');
    expect(pkg.dependencies).toBeUndefined();
  });
});
