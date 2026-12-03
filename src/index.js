// @ts-check
import { lstatSync, readFileSync } from 'node:fs';
import { resolveConfig } from './config/config.js';
import { createLocaleSnapshot } from './shared/locale.js';
import {
  INDEXNOW_PREPARE_PROVIDER,
  eligibleIndexNowOrigins,
  indexNowPaths,
  indexNowStatePathname,
  normalizeIndexNowOrigin,
} from './discovery/indexnow/build/indexnow.js';
import { parseIndexNowPrepareInput } from './discovery/indexnow/build/indexnow-state.js';
import { createIntegrationState } from './integration/state.js';
import { onServerStart } from './integration/runtime-snapshot.js';
import { onConfigSetup } from './integration/hooks/config-setup.js';
import { onConfigDone } from './integration/hooks/config-done.js';
import { onRoutesResolved } from './integration/hooks/routes-resolved.js';
import { onAstroBuildDone } from './integration/hooks/astro-build-done.js';

/**
 * @param {import('./index.js').AstroAeoConfig} [userConfig]
 * @returns {import('astro').AstroIntegration}
 */
export default function aeo(userConfig = {}) {
  const state = createIntegrationState(userConfig);
  const integration = {
    name: 'astro-aeo',
    hooks: {
      'astro:config:setup': (args) => onConfigSetup(state, args),
      'astro:server:start': (args) => onServerStart(state, args),
      'astro:config:done': (args) => onConfigDone(state, args),
      'astro:routes:resolved': (args) => onRoutesResolved(state, args),
      'astro:build:done': (options) => onAstroBuildDone(state, options),
    },
  };
  state.integration = integration;
  Object.defineProperty(integration, INDEXNOW_PREPARE_PROVIDER, {
    enumerable: false,
    value: ({ root, astroConfig }) => {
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
      try {
        eligibleOrigins = [...eligibleIndexNowOrigins({
          primaryOrigin: normalizeIndexNowOrigin(String(astroConfig?.site ?? '')),
          i18nOrigins: createLocaleSnapshot(astroConfig?.i18n, String(astroConfig?.site ?? '')).origins,
          overrides: resolved.discovery.indexNow.origins,
          mode: resolved.discovery.indexNow.state,
        })].sort();
      } catch { eligibleOrigins = cached.eligibleOrigins; }
      const origins = cached.origins.map((item) => {
        const override = configured.get(item.origin);
        return {
          origin: item.origin,
          ...(override?.key ? { key: override.key } : {}),
          ...(override?.keyLocation ? { keyLocation: override.keyLocation } : {}),
          ...(item.targetDigest ? { targetDigest: item.targetDigest } : {}),
        };
      });
      for (const item of resolved.discovery.indexNow.origins) {
        if (!origins.some((candidate) => candidate.origin === item.origin)) origins.push({ ...item });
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
        ...(resolved.discovery.indexNow.keyLocation
          ? { keyLocation: resolved.discovery.indexNow.keyLocation }
          : { keyLocation: undefined }),
        ...(eligibleOrigins ? { eligibleOrigins } : { eligibleOrigins: undefined }),
        origins,
      };
    },
  });
  return integration;
}
