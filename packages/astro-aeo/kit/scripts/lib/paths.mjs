// @ts-check
// The two roots every tool resolves from. They are found by walking up from this
// file to a marker, never by counting `..`, so a script keeps working when it
// moves to another folder or the package moves into a monorepo.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Nearest ancestor of this file's directory (itself included) that contains `marker`.
 *
 * @param {string} marker
 * @returns {string}
 */
function findUp(marker) {
  let directory = HERE;
  for (;;) {
    if (existsSync(join(directory, marker))) return directory;
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`astro-aeo paths: no ${marker} found in ${HERE} or any parent directory`);
    }
    directory = parent;
  }
}

/**
 * Root of the published package: the nearest directory with a `package.json`.
 * Package files live here: `src`, `schema`, `package.json`, `CHANGELOG.md`.
 * Today it is the repository root; after the monorepo move it is `packages/astro-aeo`.
 */
export const PACKAGE_ROOT = findUp('package.json');

/**
 * Root of the git repository: the nearest directory with a `pnpm-workspace.yaml`.
 * Repository files live here: `.changeset`, `.github`, `action.yml`, `docs`, `recipes`,
 * `kit/config` (the shared tool configuration and `.tool-versions`), `.context`.
 */
export const REPO_ROOT = findUp('pnpm-workspace.yaml');
