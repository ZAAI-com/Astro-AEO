#!/usr/bin/env node
// @ts-check
// Packs the starter package, packages/create-astro-aeo, and checks the tarball: its command
// and every module it reaches, README.md and LICENSE, and every recipe as a template (the
// files git tracks in it, `.gitignore` renamed to `_gitignore`) listed in
// templates/manifest.json; no test, tsconfig.json, `.gitignore`, build output or other file.
//
// Unless --inspect-only, it then packs astro-aeo too, runs the packed starter to scaffold the
// `blog` and `starlight` templates into scratch folders, installs each with the astro-aeo
// tarball in place of the registry version, and requires `astro build` and
// `astro-aeo audit` to pass with no audit errors.
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isEntryPoint } from '../lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';
import { FORBIDDEN, derivePackRequirements } from './package-smoke.mjs';

/** The starter package folder. */
export const STARTER_ROOT = join(REPO_ROOT, 'packages', 'create-astro-aeo');

/** Templates the full check scaffolds, builds and audits from the packed starter. */
export const SMOKE_TEMPLATES = ['blog', 'starlight'];

/** Path segments only build output, installs or local state produce. */
const GENERATED = new Set(['node_modules', 'dist', '.astro', '.wrangler', '.vercel', '.netlify']);

/**
 * The template path of a recipe file, as create-astro-aeo writes it.
 *
 * @param {string} path
 */
function templatePath(path) {
  return path === '.gitignore' || path.endsWith('/.gitignore')
    ? `${path.slice(0, -'.gitignore'.length)}_gitignore`
    : path;
}

/**
 * Checks a starter tarball's file list. Pure: every input is given.
 *
 * @param {{
 *   files: string[],
 *   required: Map<string, string>,
 *   shipped: string[],
 *   recipes: Map<string, string[]>,
 * }} input `files` is the tarball's package-relative list; `required` what the code reaches
 *   (from `derivePackRequirements`); `shipped` the other tracked files `files` in package.json
 *   selects; `recipes` the files git tracks in each recipe, recipe-relative.
 * @returns {string[]} One message per problem; empty when the contents are right.
 */
export function checkStarterPack({ files, required, shipped, recipes }) {
  const packed = new Set(files);
  /** @type {Map<string, string>} */
  const expected = new Map(required);
  for (const path of shipped) if (!expected.has(path)) expected.set(path, 'listed in files');
  expected.set('templates/manifest.json', 'the template manifest');
  for (const [name, tracked] of recipes) {
    for (const file of tracked) {
      expected.set(`templates/${name}/${templatePath(file)}`, `tracked in recipes/${name}`);
    }
  }
  const errors = [];
  if (recipes.size === 0) errors.push('no recipes found to compare the templates with');
  for (const [path, reason] of expected) {
    if (!packed.has(path)) errors.push(`required starter file is absent: ${path} (${reason})`);
  }
  for (const path of files) {
    if (!expected.has(path)) errors.push(`unexpected file in the starter tarball: ${path}`);
    for (const [pattern, kind] of FORBIDDEN) {
      if (pattern.test(path)) errors.push(`forbidden starter file is present: ${path} (${kind})`);
    }
    if (path.split('/').pop() === '.gitignore') {
      errors.push(`a .gitignore is in the starter tarball (npm would drop it): ${path}`);
    }
    const generated = path.split('/').find((segment) => GENERATED.has(segment));
    if (generated) errors.push(`build output is in the starter tarball: ${path}`);
  }
  return errors;
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, capture?: boolean }} options
 */
function run(command, args, { cwd, capture = false }) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
  });
  if (result.status !== 0) {
    if (capture) process.stderr.write(`${result.stdout ?? ''}${result.stderr ?? ''}`);
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? 'no status'}`);
  }
  return result.stdout ?? '';
}

/**
 * Packs the package in `root` into `destination` and returns npm's metadata for it.
 *
 * @param {string} root
 * @param {string} destination
 * @returns {{ filename: string, size: number, unpackedSize: number, entryCount: number, files: Array<{ path: string }> }}
 */
function pack(root, destination) {
  const output = run('npm', ['pack', '--json', '--pack-destination', destination], {
    cwd: root,
    capture: true,
  });
  return JSON.parse(output.slice(output.indexOf('[')))[0];
}

/**
 * Files git tracks below `directory`, relative to it.
 *
 * @param {string} directory
 */
function tracked(directory) {
  return run('git', ['ls-files', '-z', '--', '.'], { cwd: directory, capture: true })
    .split('\0')
    .filter(Boolean);
}

// Importable for its pure check; runs only as a script.
if (isEntryPoint(import.meta.url)) await main();

async function main() {
  const inspectOnly = process.argv.includes('--inspect-only');
  const temporary = await mkdtemp(join(tmpdir(), 'create-astro-aeo-smoke-'));
  const packs = join(temporary, 'pack');
  await mkdir(packs);
  try {
    const starter = pack(STARTER_ROOT, packs);
    const pkg = JSON.parse(await readFile(join(STARTER_ROOT, 'package.json'), 'utf8'));
    const requirements = derivePackRequirements(pkg, STARTER_ROOT);
    const recipesDir = join(REPO_ROOT, 'recipes');
    const manifest = JSON.parse(
      run('tar', ['-xzOf', join(packs, starter.filename), 'package/templates/manifest.json'], {
        cwd: temporary,
        capture: true,
      }),
    );
    /** @type {Map<string, string[]>} */
    const recipes = new Map();
    for (const { name } of manifest.templates) recipes.set(name, tracked(join(recipesDir, name)));
    const errors = [
      ...requirements.problems,
      ...checkStarterPack({
        files: starter.files.map((file) => file.path),
        required: requirements.required,
        shipped: tracked(STARTER_ROOT).filter(
          (path) =>
            path.startsWith('src/') &&
            !path.endsWith('.test.js') &&
            path !== 'src/tsconfig.json' &&
            path !== 'src/pack-templates.js',
        ),
        recipes,
      }),
    ];
    const recipeFolders = tracked(recipesDir)
      .map((path) => path.split('/'))
      .filter((segments) => segments.length > 1)
      .map(([name]) => name);
    for (const name of new Set(recipeFolders)) {
      if (!recipes.has(name)) errors.push(`recipe ${name} is missing from the template manifest`);
    }
    const version = JSON.parse(await readFile(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;
    if (manifest.astroAeo !== `^${version}`) {
      errors.push(`the manifest pins astro-aeo ${manifest.astroAeo}, not ^${version}`);
    }
    if (errors.length > 0) throw new Error(errors.join('\n'));
    console.log(
      `Packed ${starter.filename}: ${starter.size} bytes packed, ${starter.unpackedSize} bytes unpacked, ${starter.entryCount} files, ${recipes.size} templates pinning astro-aeo ${manifest.astroAeo}.`,
    );
    if (inspectOnly) return;

    const astroAeo = pack(PACKAGE_ROOT, packs);
    const tarball = join(packs, astroAeo.filename);
    const extracted = join(temporary, 'starter');
    await mkdir(extracted);
    run('tar', ['-xzf', join(packs, starter.filename), '-C', extracted], { cwd: temporary });
    const command = join(extracted, 'package', 'src', 'create-astro-aeo.js');
    for (const template of SMOKE_TEMPLATES) {
      const project = join(temporary, `${template}-site`);
      console.log(`\nScaffolding ${template} with the packed starter.`);
      run(process.execPath, [command, project, '--template', template, '--yes', '--no-install'], {
        cwd: temporary,
      });
      const manifestPath = join(project, 'package.json');
      const projectPackage = JSON.parse(await readFile(manifestPath, 'utf8'));
      if (projectPackage.dependencies['astro-aeo'] !== `^${version}`) {
        throw new Error(
          `${template} declares astro-aeo ${projectPackage.dependencies['astro-aeo']}`,
        );
      }
      projectPackage.dependencies['astro-aeo'] = `file:${tarball}`;
      await writeFile(manifestPath, `${JSON.stringify(projectPackage, null, 2)}\n`);
      // The same install settings as package-smoke.mjs: approve esbuild's script, decline
      // sharp's (it ships prebuilt binaries), and leave astro-aeo's optional peers alone.
      await writeFile(
        join(project, 'pnpm-workspace.yaml'),
        'allowBuilds:\n  esbuild: true\n  sharp: false\n',
      );
      await writeFile(join(project, '.npmrc'), 'auto-install-peers=false\n');
      run('pnpm', ['install', '--prefer-offline'], { cwd: project });
      const installed = await realpath(join(project, 'node_modules', 'astro-aeo'));
      if (installed.startsWith(await realpath(REPO_ROOT))) {
        throw new Error(`${template} resolved astro-aeo to the working tree, not the tarball`);
      }
      run(join(project, 'node_modules', '.bin', 'astro'), ['build'], { cwd: project });
      run(join(project, 'node_modules', '.bin', 'astro-aeo'), ['audit', 'dist'], {
        cwd: project,
      });
      console.log(`${template}: scaffolded from the packed starter, built, and audited clean.`);
    }
    console.log(
      `\nThe packed starter scaffolds ${SMOKE_TEMPLATES.join(' and ')} that build and audit clean.`,
    );
  } finally {
    if (process.env.AEO_KEEP_PACKAGE_SMOKE === '1') console.log(`Kept ${temporary}`);
    else await rm(resolve(temporary), { recursive: true, force: true });
  }
}
