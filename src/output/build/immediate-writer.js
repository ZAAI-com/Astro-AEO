// @ts-check
// The immediate artifact writer: each write touches the output at once.
import { writeFileSync, mkdirSync, copyFileSync, constants, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath } from '../../shared/match.js';
import { OWNER_ORDER } from './writer-content.js';
import {
  displayPath,
  isAlreadyExistsError,
  pathEntryExists,
  pathWithin,
  patternMatches,
} from './writer-paths.js';

/** @typedef {import('./artifacts.js').Artifact} Artifact */
/** @typedef {import('./artifacts.js').ArtifactOwner} ArtifactOwner */

/** @param {Parameters<typeof import('./artifacts.js').createArtifactWriter>[0]} deps */
export function createImmediateArtifactWriter({
  distDir,
  logger,
  routePaths,
  routeMatchers,
  publicDir,
}) {
  const root = fileURLToPath(distDir);
  const routes = routePaths ? new Set([...routePaths].map(normalizePath)) : undefined;
  const matchers = routeMatchers ?? [];
  /** @type {Map<string, ArtifactOwner>} */
  const claimed = new Map();
  /** @type {Set<string>} */
  const prerenderedRouteDestinations = new Set();
  /** @type {Map<ArtifactOwner, number>} */
  const counts = new Map();

  /**
   * @param {Artifact} artifact
   * @returns {boolean} whether bytes were written
   */
  function write(artifact) {
    const { path, owner, route, onConflict, conflictMessage } = artifact;
    if (!path) throw new Error('astro-aeo: immediate artifact writes require an output path');
    const ownerKey = typeof owner === 'string' ? owner : /** @type {ArtifactOwner} */ (owner.name);

    const priorOwner = claimed.get(path);
    const destinationExists = pathEntryExists(path);
    const normalizedRoute = route ? normalizePath(route) : undefined;
    const onDemandRouteCollision = Boolean(
      normalizedRoute &&
        matchers.some(
          ({ pattern, prerendered }) => !prerendered && patternMatches(pattern, normalizedRoute),
        ),
    );
    const prerenderedRouteCollision = Boolean(
      normalizedRoute &&
        matchers.some(
          ({ pattern, prerendered }) => prerendered && patternMatches(pattern, normalizedRoute),
        ),
    );
    if (!priorOwner && destinationExists && prerenderedRouteCollision) {
      prerenderedRouteDestinations.add(path);
    }
    const projectRouteCollision = Boolean(
      normalizedRoute &&
        (routes?.has(normalizedRoute) ||
          onDemandRouteCollision ||
          prerenderedRouteDestinations.has(path)),
    );
    const publicRoot = publicDir ? fileURLToPath(publicDir) : undefined;
    const publicFile = publicRoot
      ? route
        ? join(publicRoot, route.replace(/^\/+/, ''))
        : pathWithin(publicRoot, path)
          ? path
          : undefined
      : undefined;
    const publicCollision = Boolean(publicFile && pathEntryExists(publicFile));

    const skipCollision =
      onConflict === 'skip' &&
      Boolean(destinationExists || priorOwner || projectRouteCollision || publicCollision);

    if (skipCollision) {
      if (destinationExists && conflictMessage) logger.warn(conflictMessage);
      if (priorOwner && priorOwner !== ownerKey) {
        logger.warn(
          `astro-aeo: ${ownerKey} and ${priorOwner} both claim ${displayPath(root, path)}. ` +
            `The existing ${priorOwner} output was retained by the skip policy.`,
        );
      }
      if (projectRouteCollision) {
        logger.warn(
          `astro-aeo: ${displayPath(root, path)} is also produced by a route in this project. ` +
            `The project route output was retained; turn off the ${ownerKey} output to remove this collision.`,
        );
      }
      if (publicCollision) {
        logger.warn(
          `astro-aeo: ${displayPath(root, path)} also exists in public/. ` +
            `The copied public file was retained; turn off the ${ownerKey} output to remove this collision.`,
        );
      }
      return false;
    }

    if (priorOwner && priorOwner !== ownerKey) {
      logger.warn(
        `astro-aeo: ${ownerKey} and ${priorOwner} both write ${displayPath(root, path)}. ` +
          'Change one of their output paths; the later write wins and the earlier output is lost.',
      );
    }

    if (projectRouteCollision) {
      logger.warn(
        `astro-aeo: ${displayPath(root, path)} is also produced by a route in this project. ` +
          `Astro-AEO overwrote it; remove the route, or turn off the ${ownerKey} output.`,
      );
    }

    if (publicCollision) {
      logger.warn(
        `astro-aeo: ${displayPath(root, path)} also exists in public/. ` +
          `Astro-AEO overwrote the copied file; remove it, or turn off the ${ownerKey} output.`,
      );
    }

    if (destinationExists) {
      if (onConflict === 'warn-overwrite' && conflictMessage) logger.warn(conflictMessage);
    }

    mkdirSync(dirname(path), { recursive: true });
    if (artifact.copyFrom) {
      try {
        copyFileSync(artifact.copyFrom, path, constants.COPYFILE_EXCL);
      } catch (err) {
        if (isAlreadyExistsError(err) && onConflict === 'skip') {
          if (conflictMessage) logger.warn(conflictMessage);
          return false;
        }
        throw err;
      }
    } else {
      writeFileSync(path, artifact.contents ?? '', 'utf8');
    }

    claimed.set(path, ownerKey);
    counts.set(ownerKey, (counts.get(ownerKey) ?? 0) + 1);
    return true;
  }

  /** @param {string} path @param {(contents: string) => string} transform */
  function applyTransform(path, transform) {
    let contents;
    try {
      contents = readFileSync(path, 'utf8');
    } catch {
      return false;
    }
    const updated = transform(contents);
    if (updated !== contents) writeFileSync(path, updated, 'utf8');
    return updated !== contents;
  }

  /** @returns {{ total: number; byOwner: Partial<Record<ArtifactOwner, number>> }} */
  function ownershipReport() {
    /** @type {Partial<Record<ArtifactOwner, number>>} */
    const byOwner = {};
    let total = 0;
    for (const owner of OWNER_ORDER) {
      const count = counts.get(owner) ?? 0;
      if (!count) continue;
      byOwner[owner] = count;
      total += count;
    }
    return { total, byOwner };
  }

  return {
    isDeferred: false,
    write,
    /**
     * @param {Artifact[]} artifacts
     * @returns {{ written: number; skipped: Artifact[] }}
     */
    writeAll(artifacts) {
      let written = 0;
      /** @type {Artifact[]} */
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
    /** @returns {{ total: number; byOwner: Partial<Record<ArtifactOwner, number>> }} */
    report() {
      const value = ownershipReport();

      const details = OWNER_ORDER.flatMap((owner) =>
        value.byOwner[owner] ? [`${owner}=${value.byOwner[owner]}`] : [],
      ).join(', ');
      logger.info(
        `astro-aeo: artifact registry wrote ${value.total} artifact(s)` +
          (details ? `: ${details}` : ''),
      );
      return value;
    },
    commit() {
      return ownershipReport();
    },
    /** @param {string} path @param {string} _owner @param {(contents: string) => string} transform */
    stageTransform(path, _owner, transform) {
      return applyTransform(path, transform);
    },
    /** @param {string} path @param {string} _owner @param {(contents: string) => string} transform */
    stageRedaction(path, _owner, transform) {
      return applyTransform(path, transform);
    },
    /** @param {string} _pathname */
    isPlannedStaleDeletion(_pathname) {
      return false;
    },
  };
}
