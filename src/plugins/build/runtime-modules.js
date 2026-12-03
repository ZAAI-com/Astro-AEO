// @ts-check
import { isAbsolute, resolve, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AeoConfigError } from '../../shared/errors.js';
import {
  FILE_URL,
  URL_SCHEME,
  portableWindowsFileUrl,
  splitSpecifierSuffix,
} from '../../shared/node/module-specifier.js';

/**
 * Resolve the runtime half of configured plugins into literal imports for the
 * consumer's Vite graph. Relative paths belong to the Astro project root and
 * bare specifiers remain package imports. Remote URL modules are rejected so
 * plugin loading can never become a network operation.
 *
 * @param {{ version: 1; plugins: readonly { name: string; entrypoint: string; options?: import('../../index.js').JsonValue; stages: readonly string[]; hookManifest?: readonly { stage: string; ordinal: number; cache?: import('../../index.js').CacheDeclaration; recoverable?: boolean }[]; claims: readonly { id: string; pathname: string; replace?: boolean }[] }[] }} manifest
 * @param {string} projectRoot
 */
export function runtimePluginModules(manifest, projectRoot) {
  return manifest.plugins.map((plugin) => ({
    name: plugin.name,
    module: plugin.entrypoint,
    specifier: resolveRuntimePluginSpecifier(plugin.entrypoint, projectRoot),
    ...(Object.prototype.hasOwnProperty.call(plugin, 'options') ? { options: plugin.options } : {}),
    stages: [...plugin.stages],
    ...(plugin.hookManifest
      ? {
          hookManifest: plugin.hookManifest.map((hook) => ({
            ...hook,
            ...(hook.cache ? { cache: { ...hook.cache } } : {}),
          })),
        }
      : {}),
    claims: plugin.claims.map((claim) => ({ ...claim })),
  }));
}

/**
 * @param {string} value
 * @param {string} projectRoot
 */
export function resolveRuntimePluginSpecifier(value, projectRoot) {
  const specifier = value.trim();
  if (FILE_URL.test(specifier)) {
    try {
      const url = new URL(specifier);
      if (url.protocol !== 'file:') throw new TypeError('not a file URL');
      return url.href;
    } catch {
      throw new AeoConfigError(
        `astro-aeo: runtime plugin entrypoint "${value}" must be a valid local file URL.`,
      );
    }
  }
  if (specifier.startsWith('.') || isAbsolute(specifier) || win32.isAbsolute(specifier)) {
    const { pathname, suffix } = splitSpecifierSuffix(specifier);
    const url =
      win32.isAbsolute(pathname) && !isAbsolute(pathname)
        ? portableWindowsFileUrl(pathname)
        : pathToFileURL(resolve(projectRoot, pathname)).href;
    return `${url}${suffix}`;
  }
  if (URL_SCHEME.test(specifier)) {
    throw new AeoConfigError(
      `astro-aeo: runtime plugin entrypoint "${value}" must be a local file or package module; remote modules are not supported.`,
    );
  }
  return specifier;
}
