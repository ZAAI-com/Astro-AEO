// @ts-check
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  INDEXNOW_ACK_FILENAME,
  INDEXNOW_PENDING_FILENAME,
  INDEXNOW_PREPARE_INPUT_FILENAME,
  createIndexNowStateManifest,
  parseIndexNowAcknowledgment,
  parseIndexNowPrepareInput,
  parseIndexNowQueue,
  parseIndexNowStateManifest,
  prepareIndexNowQueue,
  serializeIndexNowAcknowledgment,
  serializeIndexNowQueue,
} from '../build/indexnow-state.js';
import { IndexNowInvocationError, attachWarnings, errorMessage, readJsonFile, writePrivateFile } from './indexnow-io.js';
import { createSafeHttpsTransport, MAX_INDEXNOW_STATE_BYTES } from './indexnow-submit.js';
import { INDEXNOW_PREPARE_PROVIDER, acquireIndexNowLock, indexNowLockReleaseDiagnostic } from '../build/indexnow.js';
import { compareCodeUnits } from '../../../base/shared/compare.js';
import { readRecordedOutputFolder } from '../../../base/output/build/ownership.js';

/**
 * @typedef {{
 *   source?: 'cache'|'config';
 *   input?: string;
 *   projectRoot?: string;
 *   fetch?: typeof globalThis.fetch;
 *   transport?: import('./indexnow-submit.js').IndexNowTransport;
 *   loadConfig?: (root: string) => Promise<unknown>;
 * }} PrepareOptions
 */

/**
 * Recompute the pending queue without resolving any key material. Builds call
 * the same state helpers directly; this command exists for deployment jobs that
 * need to refresh acknowledgment input before transferring the private queue.
 * @param {string | undefined} distDir The build folder; without one, the folder the project's
 * ledger records (`dist/client`, a Cloudflare 15 assets folder), else `dist`.
 * @param {PrepareOptions} [options]
 */
export async function prepareIndexNow(distDir, options = {}) {
  const source = options.source ?? 'cache';
  if (!['cache', 'config'].includes(source)) throw new IndexNowInvocationError('indexnow prepare --source must be cache or config');
  if (source === 'config' && options.input) throw new IndexNowInvocationError('--input is valid only with --source cache');
  const root = resolve(options.projectRoot ?? process.cwd());
  /** @type {unknown[]} */
  const releaseErrors = [];
  let release;
  try {
    release = acquireIndexNowLock(root, (error) => releaseErrors.push(error));
  } catch {
    throw new IndexNowInvocationError('IndexNow notification state is locked or unsafe');
  }
  /** @param {unknown[]} errors */
  const lockWarnings = (errors) => errors.map((error) => indexNowLockReleaseDiagnostic(error).message);
  let result;
  try {
    result = await prepareIndexNowLocked(distDir ?? join(root, readRecordedOutputFolder(root) ?? 'dist'), options, source, root);
  } catch (error) {
    release();
    // A failed run can leave the lock behind too; report it with the error.
    throw attachWarnings(error, lockWarnings(releaseErrors));
  }
  release();
  // The lock outlives a failed release and keeps later builds read-only, so say so.
  // The work itself completed, so the exit status does not change.
  result.warnings.push(...lockWarnings(releaseErrors));
  return result;
}

/**
 * @param {string} distDir
 * @param {PrepareOptions} options
 * @param {'cache'|'config'} source
 * @param {string} root
 */
async function prepareIndexNowLocked(distDir, options, source, root) {
  const cacheDir = join(root, '.astro', 'aeo-cache', 'indexnow');
  const inputPath = resolve(options.input ?? join(cacheDir, INDEXNOW_PREPARE_INPUT_FILENAME));
  const outputRoot = resolve(distDir);
  const input = source === 'cache' ? parseInput(readJsonFile(inputPath)) : parseInput(await loadConfigInput(root, outputRoot, options.loadConfig));
  const ackPath = join(cacheDir, INDEXNOW_ACK_FILENAME);
  const queuePath = join(cacheDir, INDEXNOW_PENDING_FILENAME);
  const priorAck = readOptionalAcknowledgment(ackPath, root);
  const priorQueue = readOptionalQueue(queuePath, root);
  const fetchImpl = options.fetch;
  const transport = options.transport ?? (fetchImpl ? undefined : createSafeHttpsTransport());
  // Cache state may outlive configuration. Current URLs, acknowledgments, and
  // pending operations for origins no longer in input.origins must not be
  // re-prepared with the input-wide key and submission mode.
  const configuredOrigins = configuredOriginMap(input);
  const scoped = scopeToConfiguredOrigins(input, priorAck, priorQueue);
  const staleOriginWarnings = scoped.staleOrigins.map((origin) => `IndexNow ignored stale state for ${origin}: the origin is no longer configured.`);
  const localPublicState = input.mode === 'public' ? readLocalPublicState(outputRoot, input.statePathname, input.base) : undefined;
  const byOrigin = groupCurrentOrigins(scoped.current);
  const allOrigins = [...new Set([...byOrigin.keys(), ...configuredOrigins.keys()])].sort(compareCodeUnits);
  const warnings = [...staleOriginWarnings];
  /** @type {Map<string, import('../build/indexnow-state.js').UrlFingerprint[]>} */
  const publicAcknowledgments = new Map();

  for (const origin of allOrigins) {
    const privateAck = priorAck.origins.find((item) => item.origin === origin)?.acknowledged;
    const hasPrivate = Array.isArray(privateAck) && privateAck.length > 0;
    const stateUrl = new URL(input.statePathname, `${origin}/`).href;
    if (!hasPrivate && input.mode === 'public') {
      try {
        const deployed = fetchImpl ? await fetchPublicState(fetchImpl, stateUrl, origin) : await requestPublicState(/** @type {import('./indexnow-submit.js').IndexNowTransport} */ (transport), stateUrl, origin);
        publicAcknowledgments.set(origin, deployed.acknowledged.urls);
        const baseline = missingBaselineWarning(origin, deployed, scoped.current);
        if (baseline) warnings.push(baseline);
      } catch (error) {
        warnings.push(`IndexNow could not use deployed state for ${origin}: ${errorMessage(error)}`);
      }
    }
  }

  const targetDigests = new Map();
  if (localPublicState) targetDigests.set(localPublicState.origin, localPublicState.digest);
  const prepared = prepareIndexNowQueue(
    { ...input, current: scoped.current },
    {
      acknowledgment: scoped.acknowledgment,
      priorQueue: scoped.priorQueue,
      publicAcknowledgments,
      targetDigests,
    },
  );
  warnings.push(...prepared.warnings);
  writePrivateFile(queuePath, serializeIndexNowQueue(prepared.queue), root);
  // Persist only origins whose acknowledgment was actually resolved. Empty
  // private entries are treated as unresolved so poisoned state can recover.
  writePrivateFile(ackPath, serializeIndexNowAcknowledgment(prepared.acknowledgment), root);
  return {
    queuePath,
    acknowledgmentPath: ackPath,
    origins: prepared.queue.origins.length,
    operations: prepared.queue.origins.reduce((total, item) => total + item.operations.length, 0),
    warnings,
    distDir: outputRoot,
  };
}

/**
 * A release built without the previous ledger publishes an empty acknowledged list, so
 * the next release built the same way finds nothing acknowledged and queues every
 * current URL again. Only called in public mode for an origin whose local ledger
 * acknowledges nothing. The deployed file counts as an earlier release only when its current pages
 * differ from this build's: after this build is deployed, the file is this build's own
 * state, and a first release must not be told it lost a baseline it never had. A build with
 * no page for the origin queues nothing, so it is not warned either.
 * @param {string} origin
 * @param {ReturnType<typeof createIndexNowStateManifest>} deployed
 * @param {import('../build/indexnow-state.js').UrlFingerprint[]} current every current URL of this build
 */
function missingBaselineWarning(origin, deployed, current) {
  if (deployed.current.urls.length === 0 || deployed.acknowledged.urls.length > 0) return undefined;
  const own = current.filter((item) => new URL(item.url).origin === origin);
  if (own.length === 0 || createIndexNowStateManifest(origin, own, []).current.digest === deployed.current.digest) return undefined;
  return `IndexNow found no acknowledged URLs for ${origin}, so every current URL is queued again: the local ledger has none, and the deployed state of an earlier release lists ${deployed.current.urls.length} page(s) but acknowledges none. Carry the ledger folder .astro/aeo-cache/indexnow/ from one release's "astro-aeo indexnow submit" to the next release's build.`;
}

/** @param {string} outputRoot @param {string} statePathname @param {string} base */
function readLocalPublicState(outputRoot, statePathname, base) {
  const normalizedBase = base === '/' ? '' : base.replace(/\/$/u, '');
  const relativePathname = normalizedBase && statePathname.startsWith(`${normalizedBase}/`) ? statePathname.slice(normalizedBase.length) : statePathname;
  const path = join(outputRoot, ...relativePathname.replace(/^\/+/, '').split('/'));
  if (!existsSync(path)) return undefined;
  const value = readJsonFile(path);
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.origin !== 'string') {
    throw new IndexNowInvocationError('the built public IndexNow state has an invalid shape');
  }
  try {
    return parseIndexNowStateManifest(value, value.origin);
  } catch (error) {
    throw new IndexNowInvocationError(`the built public IndexNow state is invalid: ${errorMessage(error)}`);
  }
}

/** @param {unknown} value */
function parseInput(value) {
  try {
    return parseIndexNowPrepareInput(value);
  } catch (error) {
    throw new IndexNowInvocationError(`invalid IndexNow prepare input: ${errorMessage(error)}`);
  }
}

/** @param {string} root @param {string} distDir @param {PrepareOptions['loadConfig']} loader */
async function loadConfigInput(root, distDir, loader) {
  if (loader) return loader(root);
  try {
    const packagePath = fileURLToPath(import.meta.resolve('astro/package.json'));
    const configModuleUrl = pathToFileURL(join(dirname(packagePath), 'dist', 'core', 'config', 'config.js'));
    const configModule = await import(configModuleUrl.href);
    const loaded = await configModule.resolveConfig({ root }, 'build');
    const integrations = /** @type {any[]} */ (loaded?.userConfig?.integrations ?? []);
    const integration = integrations.find((item) => item?.name === 'astro-aeo');
    const provider = integration?.[INDEXNOW_PREPARE_PROVIDER];
    if (typeof provider === 'function') {
      return provider({ root, distDir, astroConfig: loaded.astroConfig });
    }
    if (provider && typeof provider === 'object') return provider;
  } catch (error) {
    throw new IndexNowInvocationError(`cannot load Astro config: ${errorMessage(error)}`);
  }
  throw new IndexNowInvocationError('the loaded Astro config has no enabled Astro-AEO IndexNow prepare provider');
}

/** @param {string} path @param {string} [root] */
function readOptionalAcknowledgment(path, root) {
  if (!existsSync(path)) return { version: /** @type {const} */ (1), origins: [] };
  try {
    return parseIndexNowAcknowledgment(readJsonFile(path, root));
  } catch (error) {
    throw new IndexNowInvocationError(`invalid IndexNow acknowledgment ledger: ${errorMessage(error)}`);
  }
}

/** @param {string} path @param {string} [root] */
function readOptionalQueue(path, root) {
  if (!existsSync(path)) return { version: /** @type {const} */ (1), origins: [] };
  try {
    return parseIndexNowQueue(readJsonFile(path, root));
  } catch (error) {
    throw new IndexNowInvocationError(`invalid IndexNow pending queue: ${errorMessage(error)}`);
  }
}

/** @param {import('../build/indexnow-state.js').IndexNowPrepareInputV1} input */
function configuredOriginMap(input) {
  return new Map(input.origins.map((item) => [item.origin, item]));
}

/**
 * Filter stale cache state against the origins the prepare input still
 * configures, so retired origins cannot inherit its key and submission mode.
 * @param {import('../build/indexnow-state.js').IndexNowPrepareInputV1} input
 * @param {import('../build/indexnow-state.js').IndexNowAcknowledgmentV1} priorAck
 * @param {import('../build/indexnow-state.js').IndexNowQueueV1} priorQueue
 */
function scopeToConfiguredOrigins(input, priorAck, priorQueue) {
  // Scope against every eligible origin, not only the per-origin overrides.
  // An Astro i18n domain is notifiable without an override, so filtering on
  // `origins` alone discards all of its current URLs. Older prepare inputs
  // carry no `eligibleOrigins`, and fall back to the previous behavior.
  const configured = new Set(input.eligibleOrigins ?? input.origins.map((item) => item.origin));
  const stale = new Set([...priorAck.origins.map((item) => item.origin), ...priorQueue.origins.map((item) => item.origin)]);
  return {
    current: input.current.filter((item) => {
      try {
        return configured.has(new URL(item.url).origin);
      } catch {
        return false;
      }
    }),
    acknowledgment: {
      version: /** @type {const} */ (1),
      origins: priorAck.origins.filter((item) => configured.has(item.origin)),
    },
    priorQueue: {
      version: /** @type {const} */ (1),
      origins: priorQueue.origins.filter((item) => configured.has(item.origin)),
    },
    staleOrigins: [...stale].filter((origin) => !configured.has(origin)).sort(compareCodeUnits),
  };
}

/** @param {import('../build/indexnow-state.js').UrlFingerprint[]} values */
function groupCurrentOrigins(values) {
  const output = new Set();
  for (const item of values) {
    output.add(new URL(item.url).origin);
  }
  return output;
}

/** @param {typeof globalThis.fetch} fetchImpl @param {string} url @param {string} origin */
async function fetchPublicState(fetchImpl, url, origin) {
  let response;
  try {
    response = await fetchImpl(url, { redirect: 'error', headers: { accept: 'application/json' } });
  } catch (error) {
    throw new Error(`fetch failed: ${errorMessage(error)}`);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (response.url && new URL(response.url).origin !== origin) throw new Error('response origin changed');
  let parsed;
  try {
    parsed = await response.json();
  } catch {
    throw new Error('response was not valid JSON');
  }
  return parseIndexNowStateManifest(parsed, origin);
}

/** @param {import('./indexnow-submit.js').IndexNowTransport} transport @param {string} url @param {string} origin */
async function requestPublicState(transport, url, origin) {
  const response = await transport.request(url, {
    headers: { accept: 'application/json' },
    maxBytes: MAX_INDEXNOW_STATE_BYTES,
  });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new Error('response was not valid JSON');
  }
  return parseIndexNowStateManifest(parsed, origin);
}
