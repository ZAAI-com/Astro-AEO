// @ts-check
import { INDEXNOW_PUBLIC_PATH, collectIndexNowFingerprints, eligibleIndexNowOrigins, ensureIndexNowPrivateDirectory, indexNowStatePathname, normalizeIndexNowOrigin } from '../../../discovery/indexnow/build/indexnow.js';
import { prepareIndexNowQueue, serializeIndexNowAcknowledgment, serializeIndexNowPrepareInput, serializeIndexNowQueue, serializeIndexNowStateManifest } from '../../../discovery/indexnow/build/indexnow-state.js';

/** @typedef {import('../build-done.js').BuildEnv} BuildEnv */

/**
 * Stage IndexNow public and private state without resolving a secret or sending
 * a request. Every byte joins the same deferred transaction as build artifacts.
 * @param {{
 *   config: import('../../../entries/index.js').ResolvedAstroAeoConfig;
 *   env: BuildEnv;
 *   pages: import('../../../content/page/page-model.js').AeoPageRecord[];
 *   semanticPages: { page: import('../../../entries/index.js').AeoPageRecord; graph: import('../../../entries/schema.js').AeoGraph }[];
 *   writer: ReturnType<typeof import('../../../base/output/build/artifacts.js').createArtifactWriter>;
 *   privateState: ReturnType<typeof import('../../../discovery/indexnow/build/indexnow.js').readIndexNowPrivateState>;
 *   processingReadOnly: boolean;
 *   inventoryComplete: boolean;
 *   diagnostics: import('../../../entries/index.js').Diagnostic[];
 * }} options
 */
export function stageIndexNowBuild(options) {
  const { config, env, writer, privateState, processingReadOnly, inventoryComplete, diagnostics } = options;
  let primaryOrigin;
  try {
    primaryOrigin = normalizeIndexNowOrigin(env.siteUrl);
  } catch {
    diagnostics.push({
      version: 1,
      code: 'indexnow-site-required',
      severity: 'error',
      message: 'IndexNow requires Astro site to be a public HTTPS origin.',
    });
    return;
  }

  // An incomplete inventory withholds removals inside the diff itself, so additions
  // still reach the queue. read-only is now reserved for state this build cannot write
  // at all: a locked or invalid private ledger, or a read-only processing cache.
  const stateUnavailable = processingReadOnly || privateState.readOnly;
  const readOnly = stateUnavailable;
  /** @type {import('../../../discovery/indexnow/build/indexnow-state.js').IndexNowAcknowledgmentV1} */
  const priorAck = stateUnavailable ? { version: 1, origins: [] } : privateState.acknowledgment;
  /** @type {import('../../../discovery/indexnow/build/indexnow-state.js').IndexNowQueueV1} */
  const priorQueue = stateUnavailable ? { version: 1, origins: [] } : privateState.queue;
  const stateMode = config.discovery.indexNow.state;
  const configuredOrigins = eligibleIndexNowOrigins({
    primaryOrigin,
    i18nOrigins: env.i18n?.origins ?? [],
    overrides: config.discovery.indexNow.origins,
    mode: stateMode,
  });
  const eligiblePages =
    stateMode === 'public'
      ? options.pages.filter((page) => {
          try {
            return new URL(page.canonicalUrl ?? page.url).origin === primaryOrigin;
          } catch {
            return true;
          }
        })
      : options.pages;
  const semanticGraphs = new Map(options.semanticPages.map((entry) => [`${entry.page.origin ?? primaryOrigin}\u0000${entry.page.id}`, entry.graph]));
  const acknowledged = priorAck.origins.filter((item) => configuredOrigins.has(item.origin)).flatMap((item) => item.acknowledged);
  const fingerprints = collectIndexNowFingerprints(eligiblePages, {
    acknowledged,
    origins: configuredOrigins,
    graphFor(page) {
      return semanticGraphs.get(`${page.origin ?? primaryOrigin}\u0000${page.id}`) ?? null;
    },
  });
  diagnostics.push(...fingerprints.diagnostics);

  const originOverrides = config.discovery.indexNow.origins.filter((item) => stateMode !== 'public' || item.origin === primaryOrigin).map((item) => ({ ...item }));
  if (!originOverrides.some((item) => item.origin === primaryOrigin)) {
    originOverrides.push({ origin: primaryOrigin });
  }
  const input = {
    version: /** @type {const} */ (1),
    projectRoot: env.projectRoot,
    mode: stateMode,
    submit: config.discovery.indexNow.submit,
    strict: config.discovery.indexNow.strict,
    base: env.base,
    statePathname: indexNowStatePathname(env.base),
    key: config.discovery.indexNow.key,
    ...(config.discovery.indexNow.keyLocation ? { keyLocation: config.discovery.indexNow.keyLocation } : {}),
    origins: originOverrides,
    // Every origin this build may notify, including Astro i18n domains that
    // carry no explicit override. The CLI scopes retained cache state against
    // this set; scoping against `origins` alone drops secondary-domain URLs.
    eligibleOrigins: [...configuredOrigins].sort(),
    current: fingerprints.current,
    inventoryComplete,
  };
  const prepared = prepareIndexNowQueue(input, {
    acknowledgment: {
      version: 1,
      origins: priorAck.origins.filter((item) => configuredOrigins.has(item.origin)),
    },
    priorQueue: {
      version: 1,
      origins: priorQueue.origins.filter((item) => configuredOrigins.has(item.origin)),
    },
  });
  // Cannot fire in a build: validateIndexNowOptions resolves the one combination that
  // warns (stateless with submit "changed") first. It stays because the rule ID is
  // registered (a frozen surface) and `astro-aeo indexnow prepare` still reaches the text.
  for (const warning of prepared.warnings)
    diagnostics.push({
      version: 1,
      code: 'indexnow-state-mode-adjusted',
      severity: 'warning',
      message: warning,
    });

  if (!inventoryComplete) {
    diagnostics.push({
      version: 1,
      code: 'indexnow-inventory-incomplete',
      severity: 'warning',
      message: 'This build could not see every page, so IndexNow withheld removals. New and changed pages were queued normally.',
    });
  }

  // A read-only build must not publish a state manifest either. Its digest would
  // advance while the pending queue kept the previous target, and `indexnow submit`
  // rejects that mismatch for the whole origin.
  if (readOnly) {
    diagnostics.push({
      version: 1,
      code: 'indexnow-state-read-only',
      severity: 'warning',
      message: 'IndexNow state was not advanced because reusable build state is locked or invalid.',
    });
    return;
  }

  let publicAccepted = true;
  if (stateMode === 'public') {
    const manifest = prepared.manifests.find((item) => item.origin === primaryOrigin);
    if (!manifest) {
      diagnostics.push({
        version: 1,
        code: 'indexnow-state-unavailable',
        severity: 'error',
        message: 'IndexNow could not create a host-local public state manifest.',
      });
      return;
    }
    writer.write({
      route: INDEXNOW_PUBLIC_PATH,
      owner: { kind: 'core', name: 'indexNowState' },
      representation: {
        body: serializeIndexNowStateManifest(manifest),
        contentType: 'application/json; charset=utf-8',
      },
    });
    const deployedPath = indexNowStatePathname(env.base);
    const preview = /** @type {any} */ (writer).preview?.();
    publicAccepted = Boolean(preview?.manifestEntries?.some((/** @type {any} */ entry) => entry.pathname === deployedPath && entry.status === 'emitted'));
    if (!publicAccepted) {
      diagnostics.push({
        version: 1,
        code: 'indexnow-state-unavailable',
        severity: 'error',
        message: 'The public IndexNow state path is owned by the project or another artifact; notification state was not advanced.',
        pathname: deployedPath,
      });
    }
  }

  if (!publicAccepted) return;

  try {
    ensureIndexNowPrivateDirectory(env.projectRoot);
  } catch {
    diagnostics.push({
      version: 1,
      code: 'indexnow-state-unavailable',
      severity: 'error',
      message: 'The private IndexNow state directory could not be prepared safely.',
    });
    return;
  }
  const targets = new Map(prepared.manifests.map((item) => [item.origin, item.digest]));
  const stagedInput = {
    ...input,
    origins: input.origins.map((item) => ({
      ...item,
      ...(targets.get(item.origin) ? { targetDigest: targets.get(item.origin) } : {}),
    })),
  };
  const deferred = /** @type {any} */ (writer);
  deferred.stagePrivateWrite(privateState.paths.prepareInput, serializeIndexNowPrepareInput(stagedInput), { mode: 0o600, confineTo: env.projectRoot });
  deferred.stagePrivateWrite(privateState.paths.pending, serializeIndexNowQueue(prepared.queue), { mode: 0o600, confineTo: env.projectRoot });
  deferred.stagePrivateWrite(privateState.paths.acknowledgment, serializeIndexNowAcknowledgment(prepared.acknowledgment), { mode: 0o600, confineTo: env.projectRoot });
}
