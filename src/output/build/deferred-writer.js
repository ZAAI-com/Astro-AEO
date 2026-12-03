// @ts-check
// The deferred artifact writer: claims are collected, arbitrated and committed
// in one transaction. Its commit, redaction and settle paths share mutable state,
// so they stay together in one closure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  fileEtag,
  outputRootId,
  ownershipManifestPath,
  readOwnershipManifest,
  relativeOutputPath,
  resolveRecordedOutputPath,
  serializeOwnershipManifest,
} from './ownership.js';
import { commitFileTransaction } from './transaction.js';
import { compareCodeUnits } from '../../shared/compare.js';
import { uniqueDiagnostics } from '../../shared/diagnostics.js';
import { projectRouteOwns, resolveClaimSet } from './claim-resolution.js';
import { artifactContent, generatedOwner, ownerCountKey } from './writer-content.js';
import {
  canonicalBase,
  internalPathKey,
  isMissingError,
  normalizeArtifactPathname,
  pathEntryExists,
  pathEntryIsDirectory,
  pathEntryIsRegularFile,
  pathWithin,
  physicalArtifactPath,
  withBase,
} from './writer-paths.js';

/** @typedef {import('./artifacts.js').Artifact} Artifact */
/** @typedef {import('./artifacts.js').ArtifactOwner} ArtifactOwner */

// These findings describe invalid or ambiguous write authority, not optional
// quality advice. They remain build-blocking even when validation.onBuild is
// disabled so a configuration switch cannot authorize an unsafe commit.
const MANDATORY_ARTIFACT_CODES = new Set([
  'artifact-invalid-replacement-path',
  'artifact-invalid-representation',
  'artifact-invalid-pathname',
  'artifact-invalid-destination',
  'artifact-generated-conflict',
  'plugin-build-complete-isolated',
  'indexnow-site-required',
  'indexnow-state-unavailable',
]);

export class ArtifactValidationError extends Error {
  /** @param {number} findings */
  constructor(findings) {
    super(`astro-aeo: artifact validation failed with ${findings} blocking diagnostic(s).`);
    this.name = 'ArtifactValidationError';
    this.findings = findings;
  }
}

/**
 * Deferred registry used by the integration build. Its `write()` method keeps
 * the existing generator API but records a claim instead of touching the file.
 * @param {Parameters<typeof import('./artifacts.js').createArtifactWriter>[0]} deps
 */
export function createDeferredArtifactWriter(deps) {
  const {
    distDir,
    logger,
    routePaths,
    routeMatchers = [],
    publicDir,
    projectRoot,
    base = '',
    diagnostics = [],
    failOn = 'off',
    validationOnBuild = 'artifacts',
    diagnosticsProvider,
    onDiagnostics,
    beforeApply,
    onSettled,
  } = deps;
  let staleDeletion = deps.staleDeletion !== false;
  let staleRetentionReason = 'the processing cache is read-only';
  const root = fileURLToPath(distDir);
  const publicRoot = publicDir ? fileURLToPath(publicDir) : undefined;
  const outputId = outputRootId(root);
  const previousManifest = readOwnershipManifest(projectRoot);
  const previousUsable = previousManifest?.outputRootId === outputId ? previousManifest : null;
  const previousBase = previousUsable && typeof previousUsable.base === 'string'
    ? previousUsable.base
    : base;
  const projectRoutes = new Set(
    [...(routePaths ?? [])].map(internalPathKey),
  );
  /** @type {Set<string>} */
  const replacements = new Set();
  /** @type {import('./claim-resolution.js').ClaimEnv} */
  const env = Object.freeze({
    root,
    publicRoot,
    projectRoot,
    base,
    previousUsable,
    projectRoutes,
    routeMatchers,
    replacements,
  });
  /** @type {any[]} */
  const claims = [];
  /** @type {Map<string, { owner: string; transform: (contents: string) => string; redaction: boolean }[]>} */
  const transforms = new Map();
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {{ kind: 'write'; path: string; contents: string | Buffer | (() => string | Buffer); mode?: number; confineTo?: string }[]} */
  const privateWrites = [];
  /** @type {{ kind: 'delete'; path: string; confineTo?: string }[]} */
  const privateDeletes = [];
  /** @type {any} */
  let resolution;
  let committed = false;
  let settled = false;
  const diagnosticStart = diagnostics.length;
  const reportedDiagnosticKeys = new Set();

  for (const value of deps.replacePaths ?? []) {
    const normalized = normalizeArtifactPathname(value);
    if (normalized) replacements.add(normalized.key);
    else reportDiagnostic('artifact-invalid-replacement-path', 'error', `Invalid exact artifact replacement pathname: ${String(value)}`);
  }

  /** @param {string} code @param {'info'|'warning'|'error'} severity @param {string} message @param {string} [pathname] */
  function reportDiagnostic(code, severity, message, pathname) {
    const key = JSON.stringify([code, severity, message, pathname ?? null]);
    if (reportedDiagnosticKeys.has(key)) return;
    reportedDiagnosticKeys.add(key);
    diagnostics.push({ version: 1, code, severity, message, ...(pathname ? { pathname } : {}) });
    if (severity === 'warning' || severity === 'error') logger.warn(message);
  }

  /** @param {Artifact} artifact */
  function write(artifact) {
    if (committed || resolution) {
      throw new Error('astro-aeo: cannot register an artifact after ownership resolution');
    }
    const owner = generatedOwner(artifact.owner);
    // A producer is a core facility. The plugin envelope stays a string body, so no
    // plugin can defer its bytes past arbitration.
    const produce = typeof artifact.produce === 'function' && owner.kind === 'core' ? artifact.produce : undefined;
    const content = artifact.runtime
      ? { contents: '', contentType: 'application/octet-stream' }
      : artifactContent(produce
        ? { ...artifact, representation: { body: '', contentType: artifact.representation?.contentType ?? '' } }
        : artifact);
    if (!content) {
      reportDiagnostic('artifact-invalid-representation', 'error', 'astro-aeo: an artifact returned an invalid representation.');
      return false;
    }
    const rawPathname = artifact.pathname ?? (artifact.route ? withBase(artifact.route, base) : undefined);
    const served = rawPathname === undefined ? null : normalizeArtifactPathname(rawPathname);
    if (rawPathname !== undefined && !served) {
      reportDiagnostic('artifact-invalid-pathname', 'error', `astro-aeo: invalid exact artifact pathname ${String(rawPathname)}.`);
      return false;
    }
    // A served pathname is the sole authority for its output location. Do not
    // let a plugin smuggle a second filesystem destination alongside a safe URL.
    // Legacy core callers still pass `path`, but route claims are intentionally
    // remapped here. The configured base remains part of the served pathname;
    // Astro mounts the physical client output at that base already.
    let destination = served
      ? physicalArtifactPath(root, served.key, base)
      : artifact.path;
    if (!destination) {
      reportDiagnostic(
        'artifact-invalid-destination',
        'error',
        served
          ? `astro-aeo: ${served.pathname} cannot be mapped to a safe build-output destination.`
          : 'astro-aeo: an internal project-file artifact requires a destination.',
        served?.pathname,
      );
      return false;
    }
    claims.push({
      id: claims.length,
      artifact: { ...artifact, path: destination },
      owner,
      served,
      content,
      ...(produce ? { produce } : {}),
      group: typeof artifact.group === 'string' && artifact.group ? artifact.group : undefined,
    });
    return true;
  }

  /** @param {string} path @param {string} owner @param {(contents: string) => string} transform */
  function stageTransform(path, owner, transform) {
    if (committed || resolution) {
      throw new Error('astro-aeo: cannot register an HTML transform after ownership resolution');
    }
    const list = transforms.get(path) ?? [];
    list.push({ owner, transform, redaction: false });
    transforms.set(path, list);
    return true;
  }

  /**
   * Register a confidentiality transform. Redactions run last on success and
   * are the only transforms applied before a validation or commit error is
   * rethrown, so collection markers cannot leak into failed build output.
   * @param {string} path
   * @param {string} owner
   * @param {(contents: string) => string} transform
   */
  function stageRedaction(path, owner, transform) {
    if (committed || resolution) {
      throw new Error('astro-aeo: cannot register a redaction after ownership resolution');
    }
    const list = transforms.get(path) ?? [];
    list.push({ owner, transform, redaction: true });
    transforms.set(path, list);
    return true;
  }

  /**
   * Stage a private build-state write in the same rollback boundary as public
   * artifacts and ownership. The value may be produced at commit time so the
   * final diagnostic/ownership decisions are represented.
   * @param {string} path
   * @param {string | Buffer | (() => string | Buffer)} contents
   * @param {{ mode?: number; confineTo?: string }} [options]
   */
  function stagePrivateWrite(path, contents, options = {}) {
    if (committed || resolution) {
      throw new Error('astro-aeo: cannot register private state after ownership resolution');
    }
    if (typeof path !== 'string' || !path) {
      throw new TypeError('astro-aeo: private state requires a non-empty destination');
    }
    if (
      typeof contents !== 'string' &&
      !Buffer.isBuffer(contents) &&
      typeof contents !== 'function'
    ) {
      throw new TypeError('astro-aeo: private state must be text, bytes, or a producer');
    }
    privateWrites.push({ kind: 'write', path, contents, ...options });
    return true;
  }

  /**
   * Stage deletion of a coordinator-owned private state file.
   * @param {string} path
   * @param {{ confineTo?: string }} [options]
   */
  function stagePrivateDelete(path, options = {}) {
    if (committed || resolution) {
      throw new Error('astro-aeo: cannot register private state after ownership resolution');
    }
    if (typeof path !== 'string' || !path) {
      throw new TypeError('astro-aeo: private state requires a non-empty destination');
    }
    privateDeletes.push({ kind: 'delete', path, ...options });
    return true;
  }

  /** @param {boolean} [finalize] */
  function resolveClaims(finalize = true) {
    if (resolution) return resolution;
    const value = resolveClaimSet(env, claims, reportDiagnostic);
    if (finalize) resolution = value;
    return value;
  }

  function commit() {
    if (committed) return ownershipReport();
    let resolved;
    let recommendedDiagnostics = diagnostics;
    try {
      resolved = resolveClaims();
      if (validationOnBuild === 'recommended' && diagnosticsProvider) {
        recommendedDiagnostics = uniqueDiagnostics([
          ...diagnostics,
          ...diagnosticsProvider(),
        ]);
      }
      onDiagnostics?.();
    } catch (error) {
      throwAfterRedactions(error);
    }
    const validationDiagnostics = validationOnBuild === 'recommended'
      ? recommendedDiagnostics
      : validationOnBuild === 'artifacts'
        ? diagnostics.slice(diagnosticStart)
        : [];
    const thresholdBlocking = validationDiagnostics.filter((diagnostic) =>
      failOn === 'warning'
        ? diagnostic.severity === 'warning' || diagnostic.severity === 'error'
        : failOn === 'error'
          ? diagnostic.severity === 'error'
          : false,
    );
    const mandatory = diagnostics
      .slice(diagnosticStart)
      .filter((diagnostic) => MANDATORY_ARTIFACT_CODES.has(diagnostic.code));
    const blocking = uniqueDiagnostics([...thresholdBlocking, ...mandatory]);
    if (blocking.length) {
      throwAfterRedactions(new ArtifactValidationError(blocking.length));
    }

    try {
      /** @type {import('./transaction.js').FileOperation[]} */
      const operations = [];
      counts.clear();
      for (const claim of claims) {
        if (resolved.decisions.get(claim.id)?.status !== 'emit') continue;
        if (claim.artifact.runtime) {
          if (
            pathEntryExists(claim.artifact.path) &&
            !pathEntryIsDirectory(claim.artifact.path)
          ) {
            operations.push({ kind: 'delete', path: claim.artifact.path });
          }
          continue;
        }
        operations.push({
          kind: 'write',
          path: claim.artifact.path,
          contents: claim.content.contents,
        });
        const key = ownerCountKey(claim.owner);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }

      operations.push(...transformOperations(false));
      operations.push(...staleCleanupOperations(resolved.byServed));
      const kept = keptOutputs(resolved);

      for (const operation of privateWrites) {
        const contents = typeof operation.contents === 'function'
          ? operation.contents()
          : operation.contents;
        operations.push({
          kind: 'write',
          path: operation.path,
          contents,
          mode: operation.mode ?? 0o600,
          ...(operation.confineTo ? { confineTo: operation.confineTo } : {}),
        });
      }
      operations.push(...privateDeletes);

      if (projectRoot) {
        const manifest = {
          version: 1,
          generatedAt: new Date().toISOString(),
          base: canonicalBase(base) || '/',
          outputRootId: outputId,
          ...ledgerWithKept(resolved, kept),
        };
        operations.push({
          kind: 'write',
          path: ownershipManifestPath(projectRoot),
          contents: serializeOwnershipManifest(manifest),
          mode: 0o600,
        });
      }

      commitFileTransaction(operations.map((operation) => confineOperation(
        operation.kind === 'write' ? { ...operation, skipIdentical: true } : operation,
      )), { beforeApply });
      committed = true;
      if (kept.length) {
        logger.warn(
          `astro-aeo: ${staleRetentionReason}, so ${kept.length} stale output(s) from the previous build were kept; ` +
            'the next build with a writable cache removes them.',
        );
      }
    } catch (error) {
      counts.clear();
      reportDiagnostic(
        'artifact-commit-failed',
        'error',
        'astro-aeo: the artifact transaction failed and was rolled back.',
      );
      // A staged transform can discover a diagnostic after the initial
      // manifest snapshot. Persist again only after the transaction failure
      // finding has joined it, so the failed attempt remains fully auditable.
      throwAfterRedactions(error, true);
    } finally {
      settle(committed);
    }
    return ownershipReport();
  }

  /** @param {boolean} didCommit */
  function settle(didCommit) {
    if (settled) return;
    settled = true;
    onSettled?.({ committed: didCommit });
  }

  /**
   * @param {boolean} redactionsOnly
   * @returns {import('./transaction.js').FileOperation[]}
   */
  function transformOperations(redactionsOnly) {
    /** @type {import('./transaction.js').FileOperation[]} */
    const operations = [];
    for (const [path, edits] of transforms) {
      const selected = redactionsOnly
        ? edits.filter((edit) => edit.redaction)
        : [
            ...edits.filter((edit) => !edit.redaction),
            ...edits.filter((edit) => edit.redaction),
          ];
      if (!selected.length) continue;
      let contents;
      try {
        contents = readFileSync(path, 'utf8');
      } catch (error) {
        if (isMissingError(error)) continue;
        throw error;
      }
      let updated = contents;
      for (const edit of selected) updated = edit.transform(updated);
      if (typeof updated !== 'string') {
        throw new TypeError(`astro-aeo: ${selected[0].owner} returned a non-string HTML transform.`);
      }
      if (updated !== contents) operations.push({ kind: 'write', path, contents: updated });
    }
    return operations;
  }

  /**
   * Confidentiality cleanup is intentionally per file: one unreadable output
   * must not stop markers from being removed from every other page.
   * @returns {unknown[]}
   */
  function applyEmergencyRedactions() {
    /** @type {unknown[]} */
    const failures = [];
    for (const operation of transformOperationsSafely()) {
      if ('error' in operation) {
        failures.push(operation.error);
        continue;
      }
      try {
        commitFileTransaction([confineOperation(operation)]);
      } catch (error) {
        failures.push(error);
      }
    }
    return failures;
  }

  /** @returns {({ kind: 'write'; path: string; contents: string } | { error: unknown })[]} */
  function transformOperationsSafely() {
    const results = [];
    for (const [path, edits] of transforms) {
      const redactions = edits.filter((edit) => edit.redaction);
      if (!redactions.length) continue;
      try {
        let contents;
        try {
          contents = readFileSync(path, 'utf8');
        } catch (error) {
          if (isMissingError(error)) continue;
          throw error;
        }
        let updated = contents;
        for (const edit of redactions) updated = edit.transform(updated);
        if (typeof updated !== 'string') {
          throw new TypeError(`astro-aeo: ${redactions[0].owner} returned a non-string redaction.`);
        }
        if (updated !== contents) results.push({ kind: /** @type {const} */ ('write'), path, contents: updated });
      } catch (error) {
        results.push({ error });
      }
    }
    return results;
  }

  /**
   * @param {unknown} error
   * @param {boolean} [persistDiagnostics]
   * @returns {never}
   */
  function throwAfterRedactions(error, persistDiagnostics = false) {
    const failures = applyEmergencyRedactions();
    if (failures.length) {
      reportDiagnostic(
        'artifact-redaction-failed',
        'error',
        `astro-aeo: ${failures.length} mandatory marker redaction(s) failed while aborting the build.`,
      );
    }
    if (persistDiagnostics) {
      try {
        onDiagnostics?.();
      } catch (diagnosticError) {
        failures.push(diagnosticError);
      }
    }
    if (failures.length) {
      settle(false);
      throw new AggregateError(
        [error, ...failures],
        'astro-aeo: the build failed and one or more mandatory marker redactions could not be completed.',
      );
    }
    settle(false);
    throw error;
  }

  /** @param {Map<string, any[]>} currentClaims */
  function staleCleanupOperations(currentClaims) {
    if (!staleDeletion) return [];
    return staleOutputs(currentClaims).map(({ path }) => ({ kind: /** @type {const} */ ('delete'), path }));
  }

  /** Stale outputs this build keeps because it may not delete them.
   * @param {{ byServed: Map<string, any[]> }} resolved */
  function keptOutputs(resolved) {
    return staleDeletion ? [] : staleOutputs(resolved.byServed);
  }

  /**
   * The current ledger, plus the prior entries and groups of stale outputs a
   * read-only build kept, so a later build still has the authority to remove
   * them. Entries recorded under another base would name the wrong pathname.
   * @param {{ manifestEntries: any[]; manifestGroups: any[] }} resolved
   * @param {{ entry: any }[]} kept
   */
  function ledgerWithKept(resolved, kept) {
    if (!kept.length || previousBase !== (canonicalBase(base) || '/')) {
      return { artifacts: resolved.manifestEntries, groups: resolved.manifestGroups };
    }
    const current = new Set(resolved.manifestEntries.map((entry) => entry.pathname));
    const carried = kept.map(({ entry }) => entry).filter((entry) => !current.has(entry.pathname));
    const currentGroups = new Set(resolved.manifestGroups.map((group) => group.id));
    const carriedGroupIds = new Set(carried.flatMap((entry) => entry.group ? [entry.group] : []));
    const carriedGroups = (previousUsable?.groups ?? []).filter(
      (/** @type {any} */ group) => carriedGroupIds.has(group.id) && !currentGroups.has(group.id),
    );
    return {
      artifacts: [...resolved.manifestEntries, ...carried]
        .sort((a, b) => compareCodeUnits(a.pathname, b.pathname)),
      groups: [...resolved.manifestGroups, ...carriedGroups]
        .sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  /**
   * Prior-ledger outputs this build no longer claims and could safely remove.
   * @param {Map<string, any[]>} currentClaims
   * @returns {{ entry: any; path: string }[]}
   */
  function staleOutputs(currentClaims) {
    if (!previousUsable) return [];
    const currentOutputPaths = new Set(
      [...currentClaims.values()].flatMap((related) =>
        related.flatMap((claim) => {
          const outputPath = relativeOutputPath(root, claim.artifact.path);
          return outputPath ? [outputPath] : [];
        }),
      ),
    );
    const candidates = previousUsable.artifacts.filter(
      (/** @type {any} */ entry) => {
        return entry?.status === 'emitted' && !currentOutputPaths.has(entry.outputPath);
      },
    );
    /** @type {Map<string, any[]>} */
    const priorGroups = new Map();
    const ungrouped = [];
    for (const entry of candidates) {
      if (entry.group) {
        const list = priorGroups.get(entry.group) ?? [];
        list.push(entry);
        priorGroups.set(entry.group, list);
      } else {
        ungrouped.push(entry);
      }
    }
    const safe = (/** @type {any} */ entry) => {
      const served = normalizeArtifactPathname(entry.pathname);
      const path = resolveRecordedOutputPath(root, entry.outputPath);
      if (!served || !path || projectRouteOwns(env, served.key, previousBase)) return null;
      const publicPath = publicRoot
        ? physicalArtifactPath(publicRoot, served.key, previousBase)
        : undefined;
      if (publicPath && pathEntryExists(publicPath)) return null;
      if (!pathEntryIsRegularFile(path)) return null;
      if (fileEtag(path) !== entry.representation?.etag) return null;
      return path;
    };
    const stale = ungrouped.flatMap((entry) => {
      const path = safe(entry);
      return path ? [{ entry, path }] : [];
    });
    for (const entries of priorGroups.values()) {
      const paths = entries.map(safe);
      if (paths.every(Boolean)) {
        entries.forEach((entry, index) => stale.push({ entry, path: /** @type {string} */ (paths[index]) }));
      }
    }
    return stale;
  }

  /** @param {string} pathname */
  function isPlannedStaleDeletion(pathname) {
    const served = normalizeArtifactPathname(withBase(pathname, base));
    if (!served) return false;
    const destination = physicalArtifactPath(root, served.key, base);
    if (!destination) return false;
    /** @type {Map<string, any[]>} */
    const currentClaims = new Map();
    for (const claim of claims) {
      if (!claim.served) continue;
      const related = currentClaims.get(claim.served.key) ?? [];
      related.push(claim);
      currentClaims.set(claim.served.key, related);
    }
    return staleCleanupOperations(currentClaims).some(
      (operation) => operation.kind === 'delete' && operation.path === destination,
    );
  }

  /** @param {import('./transaction.js').FileOperation} operation */
  function confineOperation(operation) {
    const confineTo = pathWithin(root, operation.path)
      ? root
      : projectRoot && pathWithin(projectRoot, operation.path)
        ? projectRoot
        : undefined;
    return confineTo ? { ...operation, confineTo } : operation;
  }

  function ownershipReport() {
    /** @type {Record<string, number>} */
    const byOwner = {};
    let total = 0;
    for (const [owner, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
      byOwner[owner] = count;
      total += count;
    }
    return { total, byOwner };
  }

  function report() {
    const value = commit();
    const details = Object.entries(value.byOwner).map(([owner, count]) => `${owner}=${count}`).join(', ');
    logger.info(
      `astro-aeo: artifact registry wrote ${value.total} artifact(s)` +
        (details ? `: ${details}` : ''),
    );
    return value;
  }

  return {
    isDeferred: true,
    write,
    /** @param {Artifact[]} artifacts */
    writeAll(artifacts) {
      let written = 0;
      const skipped = [];
      for (const artifact of artifacts) {
        if (write(artifact)) written++;
        else skipped.push(artifact);
      }
      return { written, skipped };
    },
    /** @param {ArtifactOwner} owner */
    count(owner) {
      return counts.get(owner) ?? 0;
    },
    stageTransform,
    stageRedaction,
    stagePrivateWrite,
    stagePrivateDelete,
    isPlannedStaleDeletion,
    withholdStaleDeletion() {
      if (resolution || committed) throw new Error('astro-aeo: cannot change stale deletion authority after resolution');
      staleDeletion = false;
      staleRetentionReason = 'the page inventory is incomplete';
    },
    commit,
    report,
    resolve: resolveClaims,
    /** The exact artifact list the ownership ledger records, kept entries included.
     * Private evidence derived from ownership must hash this list, not the
     * current claims alone, or kept outputs make the files disagree. */
    ledgerArtifacts() {
      const resolved = resolveClaims();
      return ledgerWithKept(resolved, keptOutputs(resolved)).artifacts;
    },
    /** @param {string} path */
    transformOwners(path) { return (transforms.get(path) ?? []).map((edit) => edit.owner); },
    /** Safe public output actions for private evidence, without filesystem paths. */
    outputActions() {
      const resolved = resolveClaims();
      const priorPaths = new Set((previousUsable?.artifacts ?? [])
        .filter((/** @type {any} */ entry) => entry.status === 'emitted')
        .map((/** @type {any} */ entry) => entry.pathname));
      const actions = resolved.manifestEntries.map((/** @type {any} */ entry) => {
        if (entry.status !== 'emitted') return { pathname: entry.pathname, action: entry.status };
        const claim = (resolved.byServed.get(internalPathKey(entry.pathname)) ?? [])
          .find((/** @type {any} */ value) => resolved.decisions.get(value.id)?.status === 'emit');
        const previous = claim ? fileEtag(claim.artifact.path) : null;
        const ownedBefore = priorPaths.has(entry.pathname);
        return { pathname: entry.pathname, action: previous === entry.representation.etag
          ? 'preserved' : previous === null && ownedBefore ? 'restored' : 'generated' };
      });
      for (const { entry } of staleOutputs(resolved.byServed)) {
        actions.push({ pathname: entry.pathname, action: staleDeletion ? 'removed' : 'preserved' });
      }
      return actions.sort((/** @type {any} */ a, /** @type {any} */ b) => compareCodeUnits(a.pathname, b.pathname));
    },
    preview() {
      return resolveClaims(false);
    },
  };
}
