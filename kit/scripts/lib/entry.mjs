// @ts-check
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Whether the module with this `import.meta.url` is the script Node was started with.
 *
 * Node resolves symbolic links for the module URL but leaves `process.argv[1]` as it
 * was typed, so a plain string comparison is false when the script is reached through
 * a link (`/tmp` on macOS, a linked checkout). A release check guarded that way would
 * then do nothing and still exit 0. Both sides are compared as real paths instead.
 *
 * @param {string} metaUrl The caller's `import.meta.url`.
 * @param {string | undefined} [argv1] Defaults to `process.argv[1]`.
 * @returns {boolean}
 */
export function isEntryPoint(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
