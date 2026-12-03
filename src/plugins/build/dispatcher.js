// @ts-check
import { AeoConfigError } from '../../shared/errors.js';
import { cloneJsonValue, deepFreeze, immutableJsonValue } from '../../shared/json-value.js';
import { assertExactPathname } from '../../output/artifact-path.js';
import { recoveredHookDiagnostic } from '../plugin-recovery.js';

export const PLUGIN_STAGES = /** @type {const} */ ([
  'page:discovered',
  'page:extract',
  'page:transform',
  'page:metadata',
  'graph:build',
  'rag:record',
  'artifact:generate',
  'artifact:validate',
  'build:complete',
]);

/**
 * Isolating a page for one of these means the build lost a page that is still live,
 * as opposed to `plugin-scope-isolated`, which is a plugin deliberately excluding one.
 * Consumers that reason about inventory completeness read this rather than restating it.
 */
export const PLUGIN_PAGE_LOSS_CODES = Object.freeze([
  'plugin-hook-failed',
  'plugin-invalid-result',
  'plugin-invalid-replacement',
  'plugin-invalid-diagnostics',
]);

const STAGE_SET = new Set(PLUGIN_STAGES);
// Edit together with the `on()` overload's stage union in src/index.d.ts.
const CACHEABLE_STAGES = new Set([
  'rag:record',
  'page:discovered',
  'page:extract',
  'page:transform',
  'page:metadata',
  'graph:build',
]);

/**
 * Set up the internal and public plugins once, preserving registration order.
 *
 * @param {object} input
 * @param {import('../../index.js').AstroAeoPlugin[]} [input.plugins]
 * @param {import('../../index.js').AstroAeoPlugin[]} [input.internalPlugins]
 * @param {'dev'|'build'|'preview'} input.command
 */
export async function createPluginDispatcher({ plugins = [], internalPlugins = [], command }) {
  /** @type {Map<import('../../index.js').AstroAeoPluginStage, { plugin: string; hook: import('../../index.js').AstroAeoPluginHook<any>; cache?: import('../../index.js').CacheDeclaration; ordinal: number; recoverable?: boolean }[]>} */
  const hooks = new Map(PLUGIN_STAGES.map((stage) => [stage, []]));
  /** @type {(import('../../index.js').PluginArtifactClaim & { plugin: string })[]} */
  const claims = [];
  const runtime = [];
  /** Declared runtime options per plugin, part of every hook cache identity.
   * The entrypoint is left out: it is usually an absolute path, which would
   * tie cache keys to the checkout location.
   * @type {Map<string, import('../../index.js').JsonValue>} */
  const runtimeOptions = new Map();
  const names = new Set();
  const userHookStages = new Set();

  for (const entry of [
    ...internalPlugins.map((plugin) => ({ plugin, internal: true })),
    ...plugins.map((plugin) => ({ plugin, internal: false })),
  ]) {
    const { plugin, internal } = entry;
    validateDefinition(plugin, internal, names);
    names.add(plugin.name);
    const claimIds = new Set();
    let active = true;
    const api = Object.freeze({
      command,
      /** @param {import('../../index.js').AstroAeoPluginStage} stage @param {import('../../index.js').AstroAeoPluginHook<any>} hook @param {{ cache?: import('../../index.js').CacheDeclaration; recoverable?: boolean }} [options] */
      on(stage, hook, options = {}) {
        if (!active) throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" registered a hook after setup completed.`);
        if (!STAGE_SET.has(stage) || typeof hook !== 'function') {
          throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" registered an invalid ${String(stage)} hook.`);
        }
        const cache = validateCacheDeclaration(plugin.name, stage, options.cache);
        if (options.recoverable !== undefined && typeof options.recoverable !== 'boolean') {
          throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" hook recoverable must be a boolean.`);
        }
        const registrations = hooks.get(stage) ?? [];
        registrations.push({
          plugin: plugin.name,
          hook,
          ordinal: registrations.filter((entry) => entry.plugin === plugin.name).length,
          ...(cache ? { cache } : {}),
          ...(options.recoverable === true ? { recoverable: true } : {}),
        });
        hooks.set(stage, registrations);
        if (!internal) userHookStages.add(stage);
      },
      /** @param {import('../../index.js').PluginArtifactClaim} claim */
      claimArtifact(claim) {
        if (!active) throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" claimed an artifact after setup completed.`);
        const normalized = validateClaim(plugin.name, claim);
        if (claimIds.has(normalized.id)) {
          throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" declared duplicate artifact id "${normalized.id}".`);
        }
        claimIds.add(normalized.id);
        claims.push({ ...normalized, plugin: plugin.name });
      },
    });

    try {
      const result = await plugin.setup(api);
      if (result !== undefined) {
        throw new TypeError('setup must not return a value');
      }
    } catch {
      throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" failed during setup.`);
    } finally {
      active = false;
    }

    if (plugin.runtime) {
      const options = plugin.runtime.options === undefined
        ? undefined
        : cloneJsonValue(plugin.runtime.options, `plugin ${plugin.name} runtime options`);
      if (options !== undefined) runtimeOptions.set(plugin.name, options);
      runtime.push({
        name: plugin.name,
        apiVersion: 1,
        entrypoint: plugin.runtime.entrypoint instanceof URL
          ? plugin.runtime.entrypoint.href
          : plugin.runtime.entrypoint,
        ...(options === undefined ? {} : { options }),
        stages: PLUGIN_STAGES.filter((stage) => hooks.get(stage)?.some((item) => item.plugin === plugin.name)),
        hookManifest: PLUGIN_STAGES.flatMap((stage) =>
          (hooks.get(stage) ?? [])
            .filter((item) => item.plugin === plugin.name)
            .map((item) => ({ stage, ordinal: item.ordinal, ...(item.cache ? { cache: item.cache } : {}), ...(item.recoverable ? { recoverable: true } : {}) })),
        ),
        claims: claims
          .filter((claim) => claim.plugin === plugin.name)
          .map(({ plugin: _plugin, ...claim }) => claim),
      });
    }
  }

  return {
    claims: deepFreeze(claims.map((claim) => ({ ...claim }))),
    runtimeManifest: deepFreeze({ version: 1, plugins: runtime }),
    /** @param {import('../../index.js').AstroAeoPluginStage} stage */
    hasUserHooks(stage) {
      return userHookStages.has(stage);
    },
    /** @param {import('../../index.js').AstroAeoPluginStage} stage */
    cacheIdentity(stage) {
      const registrations = hooks.get(stage) ?? [];
      if (registrations.some((entry) => !entry.cache)) return null;
      // Declared runtime options configure the plugin, so they key its hooks:
      // changing them must not reuse output produced under the old options.
      return registrations.map(({ plugin, ordinal, cache, recoverable }) => ({
        plugin, ordinal, version: cache?.version, recoverable: recoverable === true,
        options: runtimeOptions.get(plugin),
      }));
    },
    /**
     * @template T
     * @param {import('../../index.js').AstroAeoPluginStage} stage
     * @param {T} initial
     * @param {{ pathname?: string; mode?: 'build'|'runtime'; validate?: (value: unknown) => boolean }} [context]
     * @returns {Promise<{ value: T; diagnostics: import('../../index.js').Diagnostic[]; isolated: boolean; dropped?: boolean }>}
     */
    async run(stage, initial, context = {}) {
      let value = /** @type {T} */ (immutablePipelineInput(initial, `${stage} input`));
      /** @type {import('../../index.js').Diagnostic[]} */
      const diagnostics = [];
      for (const registration of hooks.get(stage) ?? []) {
        let result;
        try {
          result = await registration.hook(Object.freeze({
            value,
            ...(context.pathname ? { pathname: context.pathname } : {}),
            mode: context.mode ?? 'build',
          }));
        } catch {
          if (registration.recoverable) {
            diagnostics.push(recoveredHookDiagnostic(registration.plugin, stage, context.pathname));
            continue;
          }
          diagnostics.push(failure(registration.plugin, stage, context.pathname, 'plugin-hook-failed'));
          return { value, diagnostics, isolated: true };
        }

        let normalized;
        try {
          normalized = normalizeResult(result, registration.plugin, stage, context.pathname);
        } catch {
          diagnostics.push(failure(registration.plugin, stage, context.pathname, 'plugin-invalid-result'));
          return { value, diagnostics, isolated: true };
        }
        diagnostics.push(...normalized.diagnostics);
        if (!normalized.invalid && normalized.action === 'drop') return { value, diagnostics, isolated: false, dropped: true };
        if (normalized.invalid || normalized.action === 'isolate') {
          if (normalized.action === 'isolate' && normalized.diagnostics.length === 0) {
            diagnostics.push(failure(registration.plugin, stage, context.pathname, 'plugin-scope-isolated'));
          }
          return { value, diagnostics, isolated: true };
        }
        if (normalized.action === 'replace') {
          try {
            const replacement = immutableJsonValue(
              normalized.value,
              `${registration.plugin} ${stage} replacement`,
            );
            if (context.validate && !context.validate(replacement)) {
              throw new TypeError('invalid plugin replacement');
            }
            value = /** @type {T} */ (replacement);
          } catch {
            diagnostics.push(failure(registration.plugin, stage, context.pathname, 'plugin-invalid-replacement'));
            return { value, diagnostics, isolated: true };
          }
        }
      }
      return { value, diagnostics, isolated: false };
    },
  };
}

/** @param {string} plugin @param {string} stage @param {unknown} value */
function validateCacheDeclaration(plugin, stage, value) {
  if (value === undefined) return undefined;
  if (!CACHEABLE_STAGES.has(stage)) {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin}" cannot declare cache behavior for ${stage}.`);
  }
  if (
    !value || typeof value !== 'object' || Array.isArray(value) ||
    /** @type {any} */ (value).pure !== true ||
    typeof /** @type {any} */ (value).version !== 'string' ||
    !/** @type {any} */ (value).version.trim()
  ) {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin}" registered an invalid cache declaration for ${stage}.`);
  }
  return Object.freeze({ pure: /** @type {const} */ (true), version: /** @type {any} */ (value).version.trim() });
}

/**
 * Trusted normalized pipeline records can contain own optional properties set
 * to undefined. Crossing the public lifecycle omits those properties exactly as
 * serialization would, then applies the strict clone/freeze rules used for
 * plugin replacements.
 * @param {unknown} value
 * @param {string} label
 */
function immutablePipelineInput(value, label) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must be serializable.`);
  }
  if (serialized === undefined) throw new TypeError(`${label} must be serializable.`);
  return immutableJsonValue(JSON.parse(serialized), label);
}

/** @param {import('../../index.js').AstroAeoPlugin} plugin @param {boolean} internal @param {Set<string>} names */
function validateDefinition(plugin, internal, names) {
  if (!plugin || typeof plugin !== 'object' || typeof plugin.name !== 'string' || !plugin.name.trim()) {
    throw new AeoConfigError('astro-aeo: every plugin must have a non-empty name.');
  }
  if (!internal && plugin.name.startsWith('astro-aeo:')) {
    throw new AeoConfigError(`astro-aeo: plugin name "${plugin.name}" uses a reserved prefix.`);
  }
  if (names.has(plugin.name)) throw new AeoConfigError(`astro-aeo: duplicate plugin name "${plugin.name}".`);
  if (plugin.apiVersion !== 1 || typeof plugin.setup !== 'function') {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin.name}" must implement API version 1 setup.`);
  }
}

/** @param {string} plugin @param {import('../../index.js').PluginArtifactClaim} claim */
function validateClaim(plugin, claim) {
  if (!claim || typeof claim !== 'object' || typeof claim.id !== 'string' || !claim.id.trim()) {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin}" artifact claims require a non-empty id.`);
  }
  try {
    assertExactPathname(claim.pathname, 'artifact pathname');
  } catch {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin}" artifact "${claim.id}" must claim one exact app-relative pathname.`);
  }
  if (claim.replace !== undefined && typeof claim.replace !== 'boolean') {
    throw new AeoConfigError(`astro-aeo: plugin "${plugin}" artifact "${claim.id}" replace must be boolean.`);
  }
  return { id: claim.id, pathname: claim.pathname, ...(claim.replace ? { replace: true } : {}) };
}

/**
 * @param {unknown} result
 * @param {string} plugin
 * @param {string} stage
 * @param {string | undefined} pathname
 */
function normalizeResult(result, plugin, stage, pathname) {
  if (result === undefined) return { action: 'keep', diagnostics: [] };
  if (!result || typeof result !== 'object' || !['keep', 'replace', 'isolate', ...(stage === 'rag:record' ? ['drop'] : [])].includes(/** @type {any} */ (result).action)) {
    return { action: 'isolate', diagnostics: [failure(plugin, stage, pathname, 'plugin-invalid-result')], invalid: true };
  }
  const action = /** @type {any} */ (result).action;
  const diagnostics = sanitizeDiagnostics(/** @type {any} */ (result).diagnostics, plugin, stage, pathname);
  if (diagnostics === null) {
    return {
      action: 'isolate',
      diagnostics: [failure(plugin, stage, pathname, 'plugin-invalid-diagnostics')],
      invalid: true,
    };
  }
  if (action === 'replace' && !Object.prototype.hasOwnProperty.call(result, 'value')) {
    return { action, diagnostics: [...diagnostics, failure(plugin, stage, pathname, 'plugin-invalid-result')], invalid: true };
  }
  return { action, value: /** @type {any} */ (result).value, diagnostics };
}

/** @param {unknown} input @param {string} plugin @param {string} stage @param {string | undefined} pathname */
function sanitizeDiagnostics(input, plugin, stage, pathname) {
  if (input === undefined) return [];
  if (!Array.isArray(input)) return null;
  const diagnostics = [];
  for (const diagnostic of input) {
    if (!diagnostic || typeof diagnostic !== 'object') return null;
    const item = /** @type {any} */ (diagnostic);
    if (typeof item.code !== 'string' || !item.code.trim() ||
      typeof item.message !== 'string' || !item.message.trim() ||
      (item.severity !== undefined && !['info', 'warning', 'error'].includes(item.severity))) {
      return null;
    }
    diagnostics.push({
      version: /** @type {const} */ (1),
      code: safeToken(item.code) || 'plugin-diagnostic',
      severity: item.severity ?? 'warning',
      // A plugin-authored message is an arbitrary payload and can echo source
      // bodies, entity values, markers, or credentials. Preserve the useful
      // machine code and trusted lifecycle context, but never persist that
      // free-form value in Astro-AEO diagnostics.
      message: safeDiagnosticMessage(plugin, stage, item.code),
      ...(pathname ? { pathname } : {}),
      details: { plugin, stage },
    });
  }
  return diagnostics;
}

/** @param {string} plugin @param {string} stage @param {string | undefined} pathname @param {string} code */
function failure(plugin, stage, pathname, code) {
  return {
    version: /** @type {const} */ (1),
    code,
    severity: /** @type {const} */ ('error'),
    message: `Plugin "${plugin}" could not complete ${stage}; its affected output was isolated.`,
    ...(pathname ? { pathname } : {}),
    details: { plugin, stage },
  };
}

/** @param {unknown} value */
function safeToken(value) {
  return typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 80) : '';
}

/** @param {string} plugin @param {string} stage @param {unknown} code */
function safeDiagnosticMessage(plugin, stage, code) {
  const safePlugin = safeContext(plugin, 'plugin');
  const safeStage = safeContext(stage, 'lifecycle stage');
  const safeCode = safeToken(code) || 'plugin-diagnostic';
  return `Plugin "${safePlugin}" reported ${safeCode} during ${safeStage}.`;
}

/** @param {unknown} value @param {string} fallback */
function safeContext(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/[^A-Za-z0-9._:@/-]/g, '-').slice(0, 100);
  return normalized || fallback;
}
