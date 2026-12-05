// @ts-check
import { INDEXNOW_PREPARE_PROVIDER } from '../discovery/indexnow/build/indexnow.js';
import { createIntegrationState } from '../integration/state.js';
import { onServerStart } from '../integration/runtime-snapshot.js';
import { onConfigSetup } from '../integration/hooks/config-setup.js';
import { onConfigDone } from '../integration/hooks/config-done.js';
import { onRoutesResolved } from '../integration/hooks/routes-resolved.js';
import { onAstroBuildDone } from '../integration/hooks/astro-build-done.js';
import { indexNowPrepareInput } from '../integration/indexnow-provider.js';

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
    value: (args) => indexNowPrepareInput(state, args),
  });
  return integration;
}
