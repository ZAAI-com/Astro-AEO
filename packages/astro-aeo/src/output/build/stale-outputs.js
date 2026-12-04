// @ts-check
// Stale output detection for the deferred artifact writer: which outputs the
// prior ownership ledger recorded that this build no longer claims, and the
// ledger a read-only build writes so a later build can still remove them.
import { fileEtag, relativeOutputPath, resolveRecordedOutputPath } from './ownership.js';
import { compareCodeUnits } from '../../shared/compare.js';
import { projectRouteOwns } from './claim-resolution.js';
import {
  canonicalBase,
  normalizeArtifactPathname,
  pathEntryExists,
  pathEntryIsRegularFile,
  physicalArtifactPath,
} from './writer-paths.js';

/** @typedef {import('./claim-resolution.js').ClaimEnv} ClaimEnv */

/**
 * The current ledger, plus the prior entries and groups of stale outputs a
 * read-only build kept, so a later build still has the authority to remove
 * them. Entries recorded under another base would name the wrong pathname.
 * @param {ClaimEnv} env
 * @param {{ manifestEntries: any[]; manifestGroups: any[] }} resolved
 * @param {{ entry: any }[]} kept
 */
export function ledgerWithKept(env, resolved, kept) {
  const { base, previousBase, previousUsable } = env;
  if (!kept.length || previousBase !== (canonicalBase(base) || '/')) {
    return { artifacts: resolved.manifestEntries, groups: resolved.manifestGroups };
  }
  const current = new Set(resolved.manifestEntries.map((entry) => entry.pathname));
  const carried = kept.map(({ entry }) => entry).filter((entry) => !current.has(entry.pathname));
  const currentGroups = new Set(resolved.manifestGroups.map((group) => group.id));
  const carriedGroupIds = new Set(carried.flatMap((entry) => (entry.group ? [entry.group] : [])));
  const carriedGroups = (previousUsable?.groups ?? []).filter(
    (/** @type {any} */ group) => carriedGroupIds.has(group.id) && !currentGroups.has(group.id),
  );
  return {
    artifacts: [...resolved.manifestEntries, ...carried].sort((a, b) =>
      compareCodeUnits(a.pathname, b.pathname),
    ),
    groups: [...resolved.manifestGroups, ...carriedGroups].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/**
 * Prior-ledger outputs this build no longer claims and could safely remove.
 * @param {ClaimEnv} env
 * @param {Map<string, any[]>} currentClaims
 * @returns {{ entry: any; path: string }[]}
 */
export function staleOutputs(env, currentClaims) {
  const { root, publicRoot, previousBase, previousUsable } = env;
  if (!previousUsable) return [];
  const currentOutputPaths = new Set(
    [...currentClaims.values()].flatMap((related) =>
      related.flatMap((claim) => {
        const outputPath = relativeOutputPath(root, claim.artifact.path);
        return outputPath ? [outputPath] : [];
      }),
    ),
  );
  const candidates = previousUsable.artifacts.filter((/** @type {any} */ entry) => {
    return entry?.status === 'emitted' && !currentOutputPaths.has(entry.outputPath);
  });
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
      entries.forEach((entry, index) =>
        stale.push({ entry, path: /** @type {string} */ (paths[index]) }),
      );
    }
  }
  return stale;
}
