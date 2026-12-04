// @ts-check
// Paths shared by tests. Resolve fixtures and tools through these instead of a
// per-file `REPO` constant, so a later file move changes one line here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_ROOT, REPO_ROOT } from '../../kit/scripts/lib/paths.mjs';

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

const astroPackage = JSON.parse(
  readFileSync(join(PACKAGE_ROOT, 'node_modules/astro/package.json'), 'utf8'),
);
const astroBinName =
  typeof astroPackage.bin === 'string' ? astroPackage.bin : astroPackage.bin.astro;

/** Absolute path of the Astro CLI entry, for spawning `astro` with `process.execPath`. */
export const ASTRO_BIN = join(PACKAGE_ROOT, 'node_modules/astro', astroBinName);

const ownPackage = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));

/** Absolute path of the `astro-aeo` CLI entry, read from `package.json` `bin`, so it follows the bin file. */
export const CLI_BIN = join(PACKAGE_ROOT, ownPackage.bin['astro-aeo']);
