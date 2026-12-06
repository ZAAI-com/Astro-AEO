// @ts-check
// The kernel the build-time module resolvers share (plugin runtimes, Markdown renderers,
// the corpus tokenizer, page catalogs). Each resolver keeps its own policy for errors,
// URL instances, Windows paths and remote schemes. Node only.
import { pathToFileURL } from 'node:url';

/** A specifier spelled as a `file:` URL, in any letter case. */
export const FILE_URL = /^file:/i;

/** A specifier that starts with a URL scheme. */
export const URL_SCHEME = /^[a-z][a-z\d+.-]*:/i;

/**
 * Split a local specifier at its first `?` or `#`, so the path can become a file URL and
 * the query or hash suffix is kept as written.
 *
 * @param {string} specifier
 * @returns {{ pathname: string; suffix: string }}
 */
export function splitSpecifierSuffix(specifier) {
  const suffixAt = specifier.search(/[?#]/);
  const pathname = suffixAt === -1 ? specifier : specifier.slice(0, suffixAt);
  const suffix = suffixAt === -1 ? '' : specifier.slice(suffixAt);
  return { pathname, suffix };
}

/**
 * Whether a Windows absolute path is rooted without a drive letter, such as `\site\x.mjs`.
 * Windows resolves it on the current drive; another platform has no drive to use, so each
 * caller rejects it there with its own error. Two leading separators (a UNC or device
 * path) do not count.
 * @param {string} pathname
 */
export function isRootedWithoutDrive(pathname) {
  return /^[\\/](?![\\/])/.test(pathname);
}

/**
 * Convert a Windows absolute path when validation runs on another platform.
 * On Windows, each caller's platform-native pathToFileURL branch owns this case.
 * A path rooted without a drive letter throws a TypeError: it would become a UNC host.
 * @param {string} pathname
 */
export function portableWindowsFileUrl(pathname) {
  if (isRootedWithoutDrive(pathname)) throw new TypeError('A Windows path without a drive letter cannot be resolved on this platform.');
  const normalized = pathname.replace(/\\/g, '/');
  if (/^[a-z]:\//i.test(normalized)) return pathToFileURL(`/${normalized}`).href;
  const [host, ...segments] = normalized.replace(/^\/+/, '').split('/');
  const url = pathToFileURL(`/${segments.join('/')}`);
  url.hostname = host;
  return url.href;
}
