// @ts-check
// Claim resolution for the deferred artifact writer: arbitrates every claim
// against its peers, project routes, public/ and existing output, reporting
// each finding through `report` at the point it is decided.
import { dirname } from 'node:path';
import { fileEtag, relativeOutputPath, representationMetadata } from './ownership.js';
import { compareCodeUnits } from '../../shared/compare.js';
import { compareClaimants, ownerLabel } from './writer-content.js';
import {
  displayPath,
  normalizeArtifactPathname,
  pathEntryExists,
  pathEntryIsDirectory,
  pathEntryIsRegularFile,
  pathWithin,
  patternMatches,
  physicalArtifactPath,
  withoutBase,
} from './writer-paths.js';

/**
 * The writer facts claim resolution and stale output detection read, built once
 * per writer and frozen.
 * @typedef {object} ClaimEnv
 * @property {string} root
 * @property {string | undefined} publicRoot
 * @property {string | undefined} projectRoot
 * @property {string} base
 * @property {string} previousBase
 * @property {any} previousUsable
 * @property {Set<string>} projectRoutes
 * @property {import('./artifacts.js').RouteMatcher[]} routeMatchers
 * @property {Set<string>} replacements
 */

/**
 * @typedef {(code: string, severity: 'info'|'warning'|'error', message: string, pathname?: string) => void} ReportDiagnostic
 */

/**
 * Resolve every registered claim. Findings are reported as they are decided, and
 * each core producer reruns against the final decisions, on every call.
 * @param {ClaimEnv} env
 * @param {any[]} claims
 * @param {ReportDiagnostic} report
 */
export function resolveClaimSet(env, claims, report) {
  const { publicRoot, replacements } = env;
  /** @type {Map<number, any>} */
  const decisions = new Map();
  /** @type {Map<number, Set<number>>} */
  const conflictPeers = new Map();
  /** @type {Map<string, any[]>} */
  const byServed = new Map();
  /** @type {Map<string, any[]>} */
  const byDestination = new Map();
  const reportedConflictGroups = new Set();

  for (const claim of claims) {
    if (claim.served) {
      const list = byServed.get(claim.served.key) ?? [];
      list.push(claim);
      byServed.set(claim.served.key, list);
    }
    // Middleware-only claims reserve served pathnames but never create a
    // filesystem entry. Their synthetic destination must not participate in
    // file-versus-directory ancestry checks.
    if (!claim.artifact.runtime) {
      const physical = byDestination.get(claim.artifact.path) ?? [];
      physical.push(claim);
      byDestination.set(claim.artifact.path, physical);
    }
  }

  const markConflict = (/** @type {any[]} */ related, /** @type {string} */ label) => {
    if (related.length < 2) return;
    for (const claim of related) {
      const peers = conflictPeers.get(claim.id) ?? new Set();
      for (const peer of related) peers.add(peer.id);
      conflictPeers.set(claim.id, peers);
      decisions.set(claim.id, { status: 'conflict' });
    }
    const conflictKey = related
      .map((claim) => claim.id)
      .sort((a, b) => a - b)
      .join(',');
    if (reportedConflictGroups.has(conflictKey)) return;
    reportedConflictGroups.add(conflictKey);
    const pathname = related.find((claim) => claim.served)?.served.pathname;
    const claimants = related
      .map(
        (claim) =>
          `${claim.owner.kind} "${claim.owner.name}"` +
          (claim.owner.claimId ? ` claim "${claim.owner.claimId}"` : ''),
      )
      .sort()
      .join(', ');
    report(
      'artifact-generated-conflict',
      'error',
      `astro-aeo: generated artifact claims from ${claimants} conflict at ${label}; no claimant was emitted. Change one claimant's exact output pathname.`,
      pathname,
    );
  };
  for (const [key, related] of byServed) markConflict(related, related[0].served.pathname ?? key);
  for (const [path, related] of byDestination) markConflict(related, artifactPathLabel(env, path));
  const destinations = [...byDestination.entries()];
  const comparisonKey = (/** @type {string} */ path) =>
    process.platform === 'win32' ? path.toLowerCase() : path;
  /** @type {Map<string, number[]>} */
  const destinationOrder = new Map();
  destinations.forEach(([path], index) => {
    const key = comparisonKey(path);
    const indices = destinationOrder.get(key) ?? [];
    indices.push(index);
    destinationOrder.set(key, indices);
  });
  /** @type {{ left: number; right: number }[]} */
  const overlaps = [];
  for (let index = 0; index < destinations.length; index++) {
    const [path] = destinations[index];
    let ancestor = dirname(path);
    while (ancestor !== path) {
      for (const prior of destinationOrder.get(comparisonKey(ancestor)) ?? []) {
        overlaps.push({ left: Math.min(prior, index), right: Math.max(prior, index) });
      }
      const parent = dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
  }
  // Report actual overlaps in the same insertion-pair order as before, while
  // ordinary sibling destinations require only path-depth work.
  overlaps.sort((a, b) => a.left - b.left || a.right - b.right);
  for (const { left, right } of overlaps) {
    const [leftPath, leftClaims] = destinations[left];
    const [rightPath, rightClaims] = destinations[right];
    markConflict(
      [...leftClaims, ...rightClaims],
      `${artifactPathLabel(env, leftPath)} and ${artifactPathLabel(env, rightPath)}`,
    );
  }

  for (const claim of claims) {
    if (decisions.has(claim.id)) continue;
    if (!claim.served) {
      const destinationExists = pathEntryExists(claim.artifact.path);
      if (destinationExists && claim.artifact.onConflict !== 'overwrite') {
        decisions.set(claim.id, { status: 'preserved', blockers: [{ kind: 'existing-output' }] });
        report(
          'url-map-existing-output',
          'warning',
          `astro-aeo: ${artifactPathLabel(env, claim.artifact.path)} already exists; the project-root URL map was preserved. Choose a different output path.`,
        );
      } else {
        decisions.set(claim.id, { status: 'emit', blockers: [] });
        // A project-root claim never reaches externalOwnersFor, which only inspects served
        // keys, so an output configured inside public/ would otherwise overwrite a committed
        // source file with no build-time notice. Warn even under the overwrite policy.
        if (destinationExists && publicRoot && pathWithin(publicRoot, claim.artifact.path)) {
          report(
            'url-map-public-file',
            'warning',
            `astro-aeo: ${artifactPathLabel(env, claim.artifact.path)} also exists in public/. ` +
              'Astro-AEO overwrote the committed file; remove it, or choose a different output path.',
          );
        }
      }
      continue;
    }

    const blockers = externalOwnersFor(env, claim);
    const stale =
      blockers.length === 1 && blockers[0].kind === 'existing-output' && isPriorOwned(env, claim);
    if (stale) blockers.length = 0;
    const authorized =
      claim.owner.kind === 'plugin'
        ? claim.artifact.replace === true
        : replacements.has(claim.served.key);
    if (blockers.length && !authorized) {
      decisions.set(claim.id, { status: 'preserved', blockers });
      report(
        'artifact-external-owner-preserved',
        'warning',
        `astro-aeo: ${claim.served.pathname} is owned by ${blockers.map(ownerLabel).join(' and ')}. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.`,
        claim.served.pathname,
      );
    } else {
      decisions.set(claim.id, { status: 'emit', blockers });
      if (blockers.length) {
        report(
          'artifact-external-owner-replaced',
          'info',
          `astro-aeo: ${claim.served.pathname} replaced ${blockers.map(ownerLabel).join(' and ')} by exact authorization.`,
          claim.served.pathname,
        );
      }
    }
  }

  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const claim of claims) {
    if (!claim.group) continue;
    const list = groups.get(claim.group) ?? [];
    list.push(claim);
    groups.set(claim.group, list);
  }
  for (const [group, members] of groups) {
    const causes = members.filter((member) => decisions.get(member.id)?.status !== 'emit');
    if (!causes.length) continue;
    const causedBy = causes.flatMap((member) => (member.served ? [member.served.pathname] : []));
    for (const member of members) {
      if (decisions.get(member.id)?.status === 'emit') {
        decisions.set(member.id, { status: 'group-skipped', group, causedBy });
      }
    }
    report(
      'artifact-group-skipped',
      'warning',
      `astro-aeo: atomic artifact group ${group} was skipped because not every member could be emitted.`,
    );
  }

  // Produced bodies are computed from the final decisions, before anything hashes them.
  for (const claim of claims) {
    if (!claim.produce || decisions.get(claim.id)?.status !== 'emit') continue;
    claim.content = {
      ...claim.content,
      contents: claim.produce((/** @type {string} */ pathname, /** @type {string} */ ownerName) => {
        const served = normalizeArtifactPathname(pathname);
        return (
          served !== null &&
          (byServed.get(served.key) ?? []).some(
            (candidate) =>
              candidate.owner.kind === 'core' &&
              candidate.owner.name === ownerName &&
              decisions.get(candidate.id)?.status === 'emit',
          )
        );
      }),
    };
  }

  const manifestEntries = buildManifestEntries(env, claims, byServed, decisions, conflictPeers);
  const manifestGroups = [...groups.entries()]
    .map(([id, members]) => ({
      id,
      mode: 'all-or-none',
      pathnames: members
        .flatMap((member) => (member.served ? [member.served.pathname] : []))
        .sort(),
      status: members.every((member) => decisions.get(member.id)?.status === 'emit')
        ? 'emitted'
        : 'skipped',
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const value = { decisions, manifestEntries, manifestGroups, byServed };
  return value;
}

/** @param {ClaimEnv} env @param {any} claim */
function externalOwnersFor(env, claim) {
  const { publicRoot, base } = env;
  /** @type {any[]} */
  const owners = [];
  if (projectRouteOwns(env, claim.served.key)) {
    owners.push({ kind: 'project-route', rendering: projectRendering(env, claim.served.key) });
  }
  const publicPath = publicRoot
    ? physicalArtifactPath(publicRoot, claim.served.key, base)
    : undefined;
  if (
    publicPath &&
    pathEntryExists(publicPath) &&
    (!claim.artifact.runtime || !pathEntryIsDirectory(publicPath))
  ) {
    owners.push({ kind: 'public-file' });
  }
  if (!claim.artifact.runtime && pathEntryExists(claim.artifact.path) && owners.length === 0) {
    owners.push({ kind: 'existing-output' });
  }
  return owners;
}

/** @param {ClaimEnv} env @param {string} servedKey @param {string} [servedBase] */
export function projectRouteOwns(env, servedKey, servedBase = env.base) {
  const { root, projectRoutes, routeMatchers } = env;
  const appPath = withoutBase(servedKey, servedBase);
  if (!appPath) return false;
  if (projectRoutes.has(appPath)) return true;
  return routeMatchers.some(({ pattern, prerendered }) => {
    const physicalPath = physicalArtifactPath(root, servedKey, servedBase);
    if (prerendered && (!physicalPath || !pathEntryExists(physicalPath))) return false;
    return patternMatches(pattern, appPath) || patternMatches(pattern, servedKey);
  });
}

/** @param {ClaimEnv} env @param {string} servedKey @returns {'prerendered'|'on-demand'} */
function projectRendering(env, servedKey) {
  const { base, routeMatchers } = env;
  const appPath = withoutBase(servedKey, base) ?? servedKey;
  return routeMatchers.some(
    ({ pattern, prerendered }) =>
      !prerendered && (patternMatches(pattern, appPath) || patternMatches(pattern, servedKey)),
  )
    ? 'on-demand'
    : 'prerendered';
}

/** @param {ClaimEnv} env @param {any} claim */
function isPriorOwned(env, claim) {
  const { root, previousUsable } = env;
  if (!previousUsable || !claim.served) return false;
  const outputPath = relativeOutputPath(root, claim.artifact.path);
  if (!outputPath) return false;
  const previous = previousUsable.artifacts.find(
    (/** @type {any} */ entry) => entry?.status === 'emitted' && entry.outputPath === outputPath,
  );
  return Boolean(
    previous?.representation?.etag &&
      pathEntryIsRegularFile(claim.artifact.path) &&
      fileEtag(claim.artifact.path) === previous.representation.etag,
  );
}

/** @param {ClaimEnv} env @param {any[]} claims @param {Map<string, any[]>} byServed @param {Map<number, any>} decisions @param {Map<number, Set<number>>} conflictPeers */
function buildManifestEntries(env, claims, byServed, decisions, conflictPeers) {
  const { root } = env;
  const entries = [];
  for (const related of byServed.values()) {
    const claim = related[0];
    const decision = decisions.get(claim.id);
    if (decision.status === 'conflict') {
      const peers = [...(conflictPeers.get(claim.id) ?? new Set([claim.id]))].map(
        (id) => claims[id],
      );
      const owners = new Map();
      for (const peer of peers) {
        const key = `${peer.owner.kind}:${peer.owner.name}`;
        const value = owners.get(key) ?? { owner: peer.owner, count: 0 };
        value.count++;
        owners.set(key, value);
      }
      entries.push({
        pathname: claim.served.pathname,
        status: 'conflict',
        claimants: [...owners.values()].sort(compareClaimants),
        ...(claim.group ? { group: claim.group } : {}),
      });
      continue;
    }
    if (decision.status === 'preserved') {
      entries.push({
        pathname: claim.served.pathname,
        status: 'preserved',
        owner: claim.owner,
        blockingOwners: decision.blockers,
        ...(claim.group ? { group: claim.group } : {}),
      });
      continue;
    }
    if (decision.status === 'group-skipped') {
      entries.push({
        pathname: claim.served.pathname,
        status: 'group-skipped',
        owner: claim.owner,
        group: claim.group,
        causedBy: decision.causedBy,
      });
      continue;
    }
    if (claim.artifact.runtime) {
      entries.push({
        pathname: claim.served.pathname,
        status: 'runtime',
        owner: claim.owner,
        ...(decision.blockers.length ? { replacedOwners: decision.blockers } : {}),
        ...(claim.group ? { group: claim.group } : {}),
      });
      continue;
    }
    const outputPath = relativeOutputPath(root, claim.artifact.path);
    if (!outputPath) continue;
    entries.push({
      pathname: claim.served.pathname,
      status: 'emitted',
      owner: claim.owner,
      outputPath,
      representation: {
        contentType: claim.content.contentType,
        ...representationMetadata(claim.content.contents),
      },
      ...(decision.blockers.length ? { replacedOwners: decision.blockers } : {}),
      ...(claim.group ? { group: claim.group } : {}),
    });
  }
  return entries.sort((a, b) => compareCodeUnits(a.pathname, b.pathname));
}

/** @param {ClaimEnv} env @param {string} path */
function artifactPathLabel(env, path) {
  const { root, projectRoot } = env;
  if (pathWithin(root, path)) return displayPath(root, path);
  if (projectRoot && pathWithin(projectRoot, path)) return displayPath(projectRoot, path);
  return '<external artifact path>';
}
