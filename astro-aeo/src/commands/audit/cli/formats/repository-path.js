// @ts-check
import { PROJECT_FILE } from '../../finding.js';

/**
 * A finding's file from the repository root, for `--sarif-root` (SARIF and GitHub annotations): a
 * build file below `sarifRoot`, a build diagnostic's source file (`PROJECT_FILE`) below its parent
 * folder, the project root the audit read the manifests from. `undefined` when the file lies outside
 * the repository (a source file when the build root is the repository root). `sarifRoot` is
 * already normalized: no `.`, `..` or empty segment.
 *
 * @param {import('../../../../entries/index.js').Finding} finding A finding with a `file`.
 * @param {string} sarifRoot
 */
export function repositoryPath(finding, sarifRoot) {
  const file = /** @type {string} */ (finding.file);
  const projectFile = /** @type {any} */ (finding)[PROJECT_FILE] === true;
  // A source path may come from Windows; a build file name keeps any backslash.
  const segments = (projectFile ? file.replaceAll('\\', '/') : file).split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.includes('..')) return undefined;
  const root = sarifRoot === '' ? [] : sarifRoot.split('/');
  if (projectFile && root.length === 0) return undefined;
  return [...(projectFile ? root.slice(0, -1) : root), ...segments].join('/');
}
