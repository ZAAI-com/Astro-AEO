// @ts-check
// The pack step: `writeTemplates`, which the `prepack` script runs, into a temporary folder.
// It never writes the package's own templates/ folder, which the other test files (run in
// parallel) must not see.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { run } from './cli.js';
import { findRepository, openTemplates, templatePath, writeTemplates } from './templates.js';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const repository = await findRepository(PACKAGE_ROOT);
if (!repository) throw new Error('these tests run inside the Astro-AEO repository');
const scratch = await mkdtemp(join(tmpdir(), 'create-astro-aeo-pack-'));
// A stand-in for the packed package: its package.json and the templates/ prepack writes.
const packedRoot = join(scratch, 'package');
const templates = join(packedRoot, 'templates');
/** @type {import('./templates.js').TemplateManifest} */
let manifest;

before(async () => {
  manifest = await writeTemplates(repository.recipesDir, templates, '9.8.7');
  await writeFile(
    join(packedRoot, 'package.json'),
    await readFile(join(PACKAGE_ROOT, 'package.json')),
  );
});
after(() => rm(scratch, { recursive: true, force: true }));

/** @param {string} directory */
async function filesBelow(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
    .sort();
}

/** @param {string} directory */
function gitTracked(directory) {
  const result = spawnSync('git', ['ls-files', '-z', '--', '.'], {
    cwd: directory,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split('\0').filter(Boolean).sort();
}

describe('the packed templates', () => {
  test('hold the 14 recipes and a manifest entry for each', async () => {
    const folders = (await readdir(templates, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const recipes = (await readdir(repository.recipesDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    assert.equal(folders.length, 14);
    assert.deepEqual(folders, recipes);
    assert.deepEqual(manifest.templates.map((entry) => entry.name).sort(), folders);
    assert.equal(manifest.astroAeo, '^9.8.7');
    for (const entry of manifest.templates) {
      assert.equal(typeof entry.description, 'string');
      assert.ok(entry.description.length > 10, entry.name);
      assert.equal(typeof entry.database, 'boolean');
    }
    const written = JSON.parse(await readFile(join(templates, 'manifest.json'), 'utf8'));
    assert.deepEqual(written, manifest);
  });

  test('are exactly the tracked recipe files, with .gitignore renamed to _gitignore', async () => {
    let renamed = 0;
    for (const entry of manifest.templates) {
      const recipe = join(repository.recipesDir, entry.name);
      const tracked = gitTracked(recipe);
      const files = await filesBelow(join(templates, entry.name));
      assert.deepEqual(files, tracked.map(templatePath).sort(), entry.name);
      assert.ok(!files.some((file) => file.endsWith('.gitignore')), entry.name);
      if (tracked.includes('.gitignore')) {
        renamed++;
        assert.ok(
          (await readFile(join(templates, entry.name, '_gitignore'))).equals(
            await readFile(join(recipe, '.gitignore')),
          ),
        );
      }
    }
    assert.equal(renamed, 6);
  });

  test('pin astro-aeo to the packed version and contain no build output', async () => {
    for (const entry of manifest.templates) {
      const pkg = JSON.parse(await readFile(join(templates, entry.name, 'package.json'), 'utf8'));
      assert.equal(pkg.dependencies['astro-aeo'], '^9.8.7', entry.name);
      assert.equal(pkg.name, `astro-aeo-recipe-${entry.name}`);
    }
    const all = await filesBelow(templates);
    const generated = all.filter((file) =>
      file
        .split('/')
        .some((segment) =>
          [
            'node_modules',
            'dist',
            '.astro',
            '.wrangler',
            '.vercel',
            '.netlify',
            '.emdash',
          ].includes(segment),
        ),
    );
    assert.deepEqual(generated, []);
    assert.ok(!all.some((file) => /(^|\/)data\.db/.test(file)));
  });
});

describe('scaffolding from the packed templates', () => {
  test('reads templates/ instead of the repository', async () => {
    const source = await openTemplates(packedRoot);
    assert.equal(source.origin, 'packed');
    assert.deepEqual(source.entries, manifest.templates);
    await assert.rejects(source.files('../package'), /unknown template/);
  });

  test('produces the same project as the repository source, offline', async () => {
    const packed = await openTemplates(packedRoot);
    const repositorySource = await openTemplates(PACKAGE_ROOT);
    assert.equal(repositorySource.origin, 'repository');
    for (const entry of packed.entries) {
      const fromPack = await packed.files(entry.name);
      const fromRepository = await repositorySource.files(entry.name);
      assert.deepEqual(
        fromPack.map((file) => file.path),
        fromRepository.map((file) => file.path),
        entry.name,
      );
      for (const [index, file] of fromPack.entries()) {
        if (file.path === 'package.json') continue;
        assert.ok(file.data.equals(fromRepository[index].data), `${entry.name}/${file.path}`);
      }
    }
  });

  test('the CLI scaffolds an EmDash project with its .gitignore restored', async () => {
    const sink = () =>
      new Writable({
        write(_chunk, _encoding, done) {
          done();
        },
      });
    const code = await run(['site', '--template', 'emdash-blog', '--yes'], {
      cwd: scratch,
      env: {},
      stdin: new PassThrough(),
      stdout: sink(),
      stderr: sink(),
      packageRoot: packedRoot,
    });
    assert.equal(code, 0);
    const files = await filesBelow(join(scratch, 'site'));
    assert.ok(files.includes('.gitignore'));
    assert.ok(!files.includes('_gitignore'));
    const pkg = JSON.parse(await readFile(join(scratch, 'site', 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'site');
    assert.equal(pkg.dependencies['astro-aeo'], '^9.8.7');
  });
});
