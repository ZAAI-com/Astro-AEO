// @ts-check
// Paths shared by tests. Resolve fixtures and tools through these instead of a
// per-file `REPO` constant, so a later file move changes one line here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_ROOT, REPO_ROOT } from '../../ops/scripts/lib/paths.mjs';

export { PACKAGE_ROOT, REPO_ROOT };

/** Absolute path of the fixtures folder. */
export const FIXTURES = join(PACKAGE_ROOT, 'test', 'fixtures');

/**
 * Absolute path of a fixture, for example `fixture('sites', 'demo')`.
 *
 * @param {...string} segments
 * @returns {string}
 */
export function fixture(...segments) {
  return join(FIXTURES, ...segments);
}

/**
 * Absolute path of a command's entry file in the package `name` as installed for the
 * project at `root`, for spawning it with `process.execPath`. A workspace member such as
 * an example has its own `node_modules`, so it runs the copies it declares.
 *
 * @param {string} root Project directory whose `node_modules` holds the package.
 * @param {string} name Package name.
 * @param {string} [command] Bin name, when the package has several. Defaults to `name`.
 * @returns {string}
 */
export function installedBin(root, name, command = name) {
  const directory = join(root, 'node_modules', name);
  const { bin } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  return join(directory, typeof bin === 'string' ? bin : bin[command]);
}

/** Absolute path of the Astro CLI entry, for spawning `astro` with `process.execPath`. */
export const ASTRO_BIN = installedBin(PACKAGE_ROOT, 'astro');

const ownPackage = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));

/** Absolute path of the `astro-aeo` CLI entry, read from `package.json` `bin`, so it follows the bin file. */
export const CLI_BIN = join(PACKAGE_ROOT, ownPackage.bin['astro-aeo']);
