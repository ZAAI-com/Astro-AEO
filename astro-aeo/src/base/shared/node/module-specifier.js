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
 * Convert a Windows absolute path when validation runs on another platform.
 * On Windows, each caller's platform-native pathToFileURL branch owns this case.
 * @param {string} pathname
 */
export function portableWindowsFileUrl(pathname) {
  const normalized = pathname.replace(/\\/g, '/');
  if (/^[a-z]:\//i.test(normalized)) return pathToFileURL(`/${normalized}`).href;
  const [host, ...segments] = normalized.replace(/^\/+/, '').split('/');
  const url = pathToFileURL(`/${segments.join('/')}`);
  url.hostname = host;
  return url.href;
}
