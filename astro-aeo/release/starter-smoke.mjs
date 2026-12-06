#!/usr/bin/env node
// @ts-check
// Proves that a project the starter (bundles/create-astro-aeo, a private repository tool)
// scaffolds works outside the repository. It packs astro-aeo, runs the starter from source to
// scaffold the `blog` and `starlight` templates into scratch folders outside the repository,
// installs each with the astro-aeo tarball in place of the registry version, and requires
// `astro build` and `astro-aeo audit` to pass with no audit errors.
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installedBin, npmCommand, pnpmCommand } from '../ops/lib/commands.mjs';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

/** The starter's command, run from the working tree. */
export const STARTER_COMMAND = join(REPO_ROOT, 'bundles', 'create-astro-aeo', 'src', 'create-astro-aeo.js');

/** Templates this check scaffolds, builds and audits. */
export const SMOKE_TEMPLATES = ['blog', 'starlight'];

/**
 * A scaffolded project's `package.json` with `astro-aeo` taken from a tarball instead of the
 * registry. Fails unless the starter pinned `astro-aeo` to `^<version>`.
 *
 * @param {string} source The scaffolded `package.json`.
 * @param {{ version: string, tarball: string }} options `version` is astro-aeo's; `tarball` an
 *   absolute path.
 * @returns {string}
 */
export function withTarball(source, { version, tarball }) {
  const manifest = JSON.parse(source);
  const declared = manifest.dependencies?.['astro-aeo'];
  if (declared !== `^${version}`) {
    throw new Error(`the scaffolded project declares astro-aeo ${declared}, not ^${version}`);
  }
  manifest.dependencies['astro-aeo'] = `file:${tarball}`;
  return `${JSON.stringify(manifest, null, 2)}\n`;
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

// Importable for its pure parts; runs only as a script.
if (isEntryPoint(import.meta.url)) await main();

async function main() {
  const temporary = await mkdtemp(join(tmpdir(), 'create-astro-aeo-smoke-'));
  const packs = join(temporary, 'pack');
  await mkdir(packs);
  try {
    const output = run(...npmCommand(['pack', '--json', '--pack-destination', packs]), {
      cwd: PACKAGE_ROOT,
      capture: true,
    });
    const tarball = join(packs, JSON.parse(output.slice(output.indexOf('[')))[0].filename);
    const version = JSON.parse(await readFile(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;
    for (const template of SMOKE_TEMPLATES) {
      const project = join(temporary, `${template}-site`);
      console.log(`\nScaffolding ${template} with the starter from the working tree.`);
      run(process.execPath, [STARTER_COMMAND, project, '--template', template, '--yes', '--no-install'], {
        cwd: temporary,
      });
      const manifestPath = join(project, 'package.json');
      await writeFile(manifestPath, withTarball(await readFile(manifestPath, 'utf8'), { version, tarball }));
      // The same install settings as package-smoke.mjs: approve esbuild's script, decline
      // sharp's (it ships prebuilt binaries), and leave astro-aeo's optional peers alone.
      await writeFile(join(project, 'pnpm-workspace.yaml'), 'allowBuilds:\n  esbuild: true\n  sharp: false\n');
      await writeFile(join(project, '.npmrc'), 'auto-install-peers=false\n');
      run(...pnpmCommand(['install', '--prefer-offline']), { cwd: project });
      const installed = await realpath(join(project, 'node_modules', 'astro-aeo'));
      if (installed.startsWith(await realpath(REPO_ROOT))) {
        throw new Error(`${template} resolved astro-aeo to the working tree, not the tarball`);
      }
      run(process.execPath, [installedBin(project, 'astro'), 'build'], { cwd: project });
      run(process.execPath, [installedBin(project, 'astro-aeo'), 'audit', 'dist'], {
        cwd: project,
      });
      console.log(`${template}: scaffolded by the starter, built, and audited clean.`);
    }
    console.log(`\nThe starter scaffolds ${SMOKE_TEMPLATES.join(' and ')} that build and audit clean outside the repository.`);
  } finally {
    if (process.env.AEO_KEEP_PACKAGE_SMOKE === '1') console.log(`Kept ${temporary}`);
    else await rm(resolve(temporary), { recursive: true, force: true });
  }
}
