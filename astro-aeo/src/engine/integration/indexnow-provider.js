// @ts-check
import { lstatSync, readFileSync } from 'node:fs';
import { resolveConfig } from '../config/config.js';
import { createLocaleSnapshot } from '../../base/shared/locale.js';
import { eligibleIndexNowOrigins, indexNowPaths, indexNowStatePathname, normalizeIndexNowOrigin } from '../../discovery/indexnow/build/indexnow.js';
import { parseIndexNowPrepareInput } from '../../discovery/indexnow/build/indexnow-state.js';

/** @typedef {import('./state.js').IntegrationState} IntegrationState */

/**
 * The config-mode IndexNow prepare input. `aeo()` exposes it under
 * `INDEXNOW_PREPARE_PROVIDER` as a non-enumerable property of the integration,
 * where the IndexNow CLI reads it.
 * @param {IntegrationState} state
 * @param {{ root: string; astroConfig?: Partial<import('astro').AstroConfig> }} args
 */
export function indexNowPrepareInput(state, { root, astroConfig }) {
  const resolved = resolveConfig(state.userConfig);
  if (!resolved.discovery.indexNow.enabled) {
    throw new Error('astro-aeo: discovery.indexNow.enabled is false in the loaded config');
  }
  const path = indexNowPaths(root).prepareInput;
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('astro-aeo: the cached IndexNow prepare input is not a safe regular file');
  }
  const cached = parseIndexNowPrepareInput(JSON.parse(readFileSync(path, 'utf8')));
  const nextBase = astroConfig?.base && astroConfig.base !== '/' ? astroConfig.base : '';
  const configured = new Map(resolved.discovery.indexNow.origins.map((item) => [item.origin, item]));
  // The cached input records the origins the build could notify. Configuration
  // may have retired one since, including an Astro i18n domain that never
  // carried an override, and retained cache state is scoped against this set.
  // Recompute it from the config just loaded; keep the cached set only when
  // this config names no usable site to recompute from.
  let eligibleOrigins;
  /** @type {Set<string> | undefined} */
  let recomputed;
  try {
    recomputed = eligibleIndexNowOrigins({
      primaryOrigin: normalizeIndexNowOrigin(String(astroConfig?.site ?? '')),
      i18nOrigins: createLocaleSnapshot(astroConfig?.i18n, String(astroConfig?.site ?? '')).origins,
      overrides: resolved.discovery.indexNow.origins,
      mode: resolved.discovery.indexNow.state,
    });
    eligibleOrigins = [...recomputed].sort();
  } catch {
    eligibleOrigins = cached.eligibleOrigins;
  }
  // A recomputed set also scopes the origins, as the build does: a cached
  // origin the config retired, or an override outside the set (any origin but
  // the primary one in `public` mode), is neither fetched nor queued.
  /** @param {string} origin */
  const eligible = (origin) => !recomputed || recomputed.has(origin);
  const origins = cached.origins
    .filter((item) => eligible(item.origin))
    .map((item) => {
      const override = configured.get(item.origin);
      return {
        origin: item.origin,
        ...(override?.key ? { key: override.key } : {}),
        ...(override?.keyLocation ? { keyLocation: override.keyLocation } : {}),
        ...(item.targetDigest ? { targetDigest: item.targetDigest } : {}),
      };
    });
  for (const item of resolved.discovery.indexNow.origins) {
    if (eligible(item.origin) && !origins.some((candidate) => candidate.origin === item.origin)) origins.push({ ...item });
  }
  return {
    ...cached,
    projectRoot: root,
    mode: resolved.discovery.indexNow.state,
    submit: resolved.discovery.indexNow.submit,
    strict: resolved.discovery.indexNow.strict,
    base: nextBase,
    statePathname: indexNowStatePathname(nextBase),
    key: resolved.discovery.indexNow.key,
    ...(resolved.discovery.indexNow.keyLocation ? { keyLocation: resolved.discovery.indexNow.keyLocation } : { keyLocation: undefined }),
    ...(eligibleOrigins ? { eligibleOrigins } : { eligibleOrigins: undefined }),
    origins,
  };
}
