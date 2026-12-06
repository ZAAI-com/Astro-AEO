// @ts-check
// Paths shared by tests. Resolve fixtures and tools through these instead of a
// per-file `REPO` constant, so a later file move changes one line here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installedBin } from '../ops/lib/commands.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

export { PACKAGE_ROOT, REPO_ROOT };

// A package's CLI entry as installed for a project, to spawn with `process.execPath`.
export { installedBin };

/** Absolute path of the fixtures folder. */
export const FIXTURES = join(PACKAGE_ROOT, 'fixtures');

/**
 * Absolute path of a fixture, for example `fixture('sites', 'demo')`.
 *
 * @param {...string} segments
 * @returns {string}
 */
export function fixture(...segments) {
  return join(FIXTURES, ...segments);
}

/** Absolute path of the Astro CLI entry, for spawning `astro` with `process.execPath`. */
export const ASTRO_BIN = installedBin(PACKAGE_ROOT, 'astro');

const ownPackage = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));

/** Absolute path of the `astro-aeo` CLI entry, read from `package.json` `bin`, so it follows the bin file. */
export const CLI_BIN = join(PACKAGE_ROOT, ownPackage.bin['astro-aeo']);
