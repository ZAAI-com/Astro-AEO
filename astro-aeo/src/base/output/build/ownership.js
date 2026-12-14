// @ts-check
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { exactPathnameIdentity } from '../artifact-path.js';
import { isRecord } from '../../shared/object.js';

export const OWNERSHIP_MANIFEST_VERSION = 1;
export const OWNERSHIP_MANIFEST_FILENAME = 'ownership-v1.json';

/** A supplied directory must not escape through itself or any ancestor. @param {string} path */
export function isUnlinkedDirectory(path) {
  try {
    return lstatSync(path).isDirectory() && realpathSync(path) === resolve(path);
  } catch {
    return false;
  }
}

/** @param {string} projectRoot @returns {string} */
export function ownershipManifestPath(projectRoot) {
  return join(projectRoot, '.astro', 'aeo-cache', OWNERSHIP_MANIFEST_FILENAME);
}

/**
 * The manifest must not disclose an absolute build path. A stable digest is
 * enough to keep ownership from one outDir from authorizing writes in another.
 * @param {string} outputRoot
 */
export function outputRootId(outputRoot) {
  return `sha256:${createHash('sha256').update(outputRoot).digest('hex')}`;
}

/** @param {string | Buffer} value */
export function representationMetadata(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  return {
    byteLength: bytes.byteLength,
    etag: `"${createHash('sha256').update(bytes).digest('hex')}"`,
  };
}

/** @param {string} path @returns {string | null} */
export function fileEtag(path) {
  try {
    return representationMetadata(readFileSync(path)).etag;
  } catch {
    return null;
  }
}

/** Astro supplies directory URLs with a trailing separator, while CLIs resolve
 * directory arguments without one. Accept only those two spellings of the
 * same absolute output directory; do not change existing writer identities.
 * @param {unknown} identity @param {string} outputRoot */
export function matchesOutputRootId(identity, outputRoot) {
  const root = resolve(outputRoot);
  return identity === outputRootId(root) || identity === outputRootId(root.endsWith(sep) ? root : root + sep);
}

/** Where a build writes its files, relative to the project: Astro's `dist`, the client half of a
 * server build, and the assets folder @astrojs/cloudflare 15 deploys. */
export const OUTPUT_FOLDERS = Object.freeze(['dist', 'dist/client', '.cloudflare/output/v1/workers/default/assets']);

/**
 * The folders of a ledger's base path (`/docs/` is `['docs']`, `/` is none), decoded as the file
 * system names them (the ledger records `/café/` as `/caf%C3%A9/`), or null when the base is not a
 * plain path: a part that decodes to nothing (`//`), `.`, `..`, or holds a slash, a backslash or a
 * NUL could lead out of the output folder, and a malformed escape names no folder. The slashes
 * around it are trimmed by index, so a long run of them costs one pass.
 * @param {unknown} base
 * @returns {string[] | null}
 */
function baseFolders(base) {
  if (typeof base !== 'string') return null;
  let start = 0;
  let end = base.length;
  while (start < end && base[start] === '/') start++;
  while (end > start && base[end - 1] === '/') end--;
  if (start === end) return [];
  const parts = [];
  for (const raw of base.slice(start, end).split('/')) {
    let part;
    try {
      part = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (part === '' || part === '.' || part === '..' || part.includes('/') || part.includes('\\') || part.includes('\0')) return null;
    parts.push(part);
  }
  return parts;
}

/**
 * The output folder, relative to the project, whose path the ledger records as the build's output,
 * or null when none of `OUTPUT_FOLDERS` matches. Each is tried as is and with the base appended
 * (Cloudflare 15 builds into `assets/<base>`), the base only when it is a plain path
 * (`baseFolders`), so a ledger cannot name a folder outside them. Astro hashes the path it built
 * with: usually the real one, the typed one through a link, so callers pass both.
 * The ledger only names the folder here; callers still validate what they read from it.
 *
 * @param {unknown} identity The ledger's `outputRootId`. @param {unknown} base The ledger's `base`.
 * @param {string[]} projectRoots The project folder, as real and as typed.
 * @returns {string | null}
 */
export function recordedOutputFolder(identity, base, projectRoots) {
  if (typeof identity !== 'string') return null;
  const parts = baseFolders(base);
  const candidates = OUTPUT_FOLDERS.flatMap((folder) => (parts?.length ? [folder, join(folder, ...parts)] : [folder]));
  return candidates.find((candidate) => projectRoots.some((root) => matchesOutputRootId(identity, resolve(root, candidate)))) ?? null;
}

/**
 * The build the project's own ledger records, or null: what a command reads when it is given no
 * build folder. `folder` is relative to the project (`recordedOutputFolder`); `base` is the
 * ledger's base path, decoded, when it is a plain path below the root (`/docs`, `/café`), else
 * undefined.
 * A project that is itself a link is refused; links above it, such as macOS `/tmp`, are resolved.
 * The ledger is read only as a regular file of at most 16 MiB with no link below the project,
 * and only in its complete versioned shape. A folder that is missing, or has a link at or below
 * the project (a linked `dist` above `dist/client`), is refused, so the ledger cannot lead a
 * command's reads outside the project or to a folder deleted since the build.
 * @param {string} projectRoot
 * @returns {{ folder: string; base: string | undefined } | null}
 */
export function readRecordedBuild(projectRoot) {
  try {
    const typed = resolve(projectRoot);
    if (lstatSync(typed).isSymbolicLink()) return null;
    const real = realpathSync(typed);
    const path = ownershipManifestPath(real);
    const stat = lstatSync(path);
    if (!isSafeOutputPath(real, path) || !stat.isFile() || stat.size > 16 * 1024 * 1024) return null;
    const ledger = readOwnershipManifest(real);
    const folder = ledger ? recordedOutputFolder(ledger.outputRootId, ledger.base, [real, typed]) : null;
    if (folder === null || !usableFolder(real, folder)) return null;
    const parts = baseFolders(ledger.base);
    return { folder, base: parts?.length ? `/${parts.join('/')}` : undefined };
  } catch {
    return null;
  }
}

/**
 * The build folder, relative to the project, that the project's own ledger records, or null
 * (`readRecordedBuild`).
 * @param {string} projectRoot
 * @returns {string | null}
 */
export function readRecordedOutputFolder(projectRoot) {
  return readRecordedBuild(projectRoot)?.folder ?? null;
}

/**
 * Whether `folder` exists below `root` with every part a folder and not a link. A recorded folder
 * that is gone (deleted since the build) is not usable either, so the commands read `dist`.
 * @param {string} root @param {string} folder
 */
function usableFolder(root, folder) {
  let current = root;
  for (const part of folder.split(/[\\/]/)) {
    current = join(current, part);
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Load only the narrow, versioned shape needed for stale-output arbitration.
 * A malformed or future manifest never grants overwrite/delete authority.
 * @param {string | undefined} projectRoot
 * @returns {any | null}
 */
export function readOwnershipManifest(projectRoot) {
  if (!projectRoot) return null;
  try {
    const parsed = JSON.parse(readFileSync(ownershipManifestPath(projectRoot), 'utf8'));
    if (!isOwnershipManifest(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Decode the complete authority-bearing shape. A single malformed nested
 * entry makes the prior ledger unusable so untrusted JSON can never grant
 * overwrite or deletion rights.
 * @param {unknown} value
 */
function isOwnershipManifest(value) {
  if (!isRecord(value)) return false;
  if (value.version !== OWNERSHIP_MANIFEST_VERSION) return false;
  if (typeof value.outputRootId !== 'string' || !/^sha256:[a-f\d]{64}$/.test(value.outputRootId)) return false;
  if (typeof value.base !== 'string' || !value.base.startsWith('/')) return false;
  if (!Array.isArray(value.artifacts) || !value.artifacts.every(isOwnershipArtifact)) return false;
  if (!Array.isArray(value.groups) || !value.groups.every(isOwnershipGroup)) return false;
  return value.generatedAt === undefined || (typeof value.generatedAt === 'string' && !Number.isNaN(Date.parse(value.generatedAt)));
}

/** @param {unknown} value */
function isOwnershipArtifact(value) {
  if (!isRecord(value) || typeof value.pathname !== 'string') return false;
  if (!safeManifestPathname(value.pathname)) return false;
  if (!['emitted', 'runtime', 'preserved', 'conflict', 'group-skipped'].includes(value.status)) return false;
  if (value.group !== undefined && (typeof value.group !== 'string' || !value.group)) return false;
  if (value.status === 'conflict') {
    return Array.isArray(value.claimants) && value.claimants.every((entry) => isRecord(entry) && isGeneratedOwner(entry.owner) && Number.isSafeInteger(entry.count) && entry.count > 0);
  }
  if (!isGeneratedOwner(value.owner)) return false;
  if (value.status === 'emitted') {
    return (
      safeRecordedPath(value.outputPath) &&
      isRecord(value.representation) &&
      typeof value.representation.contentType === 'string' &&
      Number.isSafeInteger(value.representation.byteLength) &&
      value.representation.byteLength >= 0 &&
      typeof value.representation.etag === 'string' &&
      /^"[a-f\d]{64}"$/.test(value.representation.etag)
    );
  }
  if (value.status === 'preserved') {
    return Array.isArray(value.blockingOwners) && value.blockingOwners.every(isBlockingOwner);
  }
  if (value.status === 'group-skipped') {
    return typeof value.group === 'string' && Array.isArray(value.causedBy) && value.causedBy.every(safeManifestPathname);
  }
  return true;
}

/** @param {unknown} value */
function isOwnershipGroup(value) {
  return Boolean(isRecord(value) && typeof value.id === 'string' && value.id && value.mode === 'all-or-none' && (value.status === 'emitted' || value.status === 'skipped') && Array.isArray(value.pathnames) && value.pathnames.every(safeManifestPathname));
}

/** @param {unknown} value */
function isGeneratedOwner(value) {
  return Boolean(isRecord(value) && (value.kind === 'core' || value.kind === 'plugin') && typeof value.name === 'string' && value.name && (value.claimId === undefined || typeof value.claimId === 'string'));
}

/** @param {unknown} value */
function isBlockingOwner(value) {
  return Boolean(isRecord(value) && ['project-route', 'public-file', 'existing-output'].includes(value.kind) && (value.rendering === undefined || value.rendering === 'prerendered' || value.rendering === 'on-demand'));
}

/** @param {unknown} value */
function safeManifestPathname(value) {
  if (typeof value !== 'string') return false;
  try {
    exactPathnameIdentity(value, 'ownership pathname');
    return true;
  } catch {
    return false;
  }
}

/** @param {unknown} value */
function safeRecordedPath(value) {
  return typeof value === 'string' && Boolean(value) && !value.startsWith('/') && !value.includes('\\') && value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** @param {unknown} manifest @returns {string} */
export function serializeOwnershipManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Return a manifest-safe POSIX path relative to outDir, or null if the target
 * escapes it. Never trust a previous manifest path for filesystem resolution.
 * @param {string} outputRoot
 * @param {string} path
 */
export function relativeOutputPath(outputRoot, path) {
  const value = relative(outputRoot, path);
  if (!value || value === '..' || value.startsWith(`..${sep}`)) return null;
  return value.split(sep).join('/');
}

/**
 * Resolve a previously recorded relative output path only after confinement
 * checks. This intentionally supports files, not the output root itself.
 * @param {string} outputRoot
 * @param {unknown} value
 */
export function resolveRecordedOutputPath(outputRoot, value) {
  if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('\\') || value.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    return null;
  }
  const path = join(outputRoot, ...value.split('/'));
  if (relativeOutputPath(outputRoot, path) !== value) return null;

  // A lexical child can still escape through an existing symlinked directory.
  // The final component itself may be a symlink because rename/delete acts on
  // that directory entry, but no ancestor may redirect traversal elsewhere.
  let ancestor = outputRoot;
  for (const part of value.split('/').slice(0, -1)) {
    ancestor = join(ancestor, part);
    try {
      const stat = lstatSync(ancestor);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    } catch (error) {
      if (/** @type {any} */ (error)?.code !== 'ENOENT') return null;
      // A missing ancestor is safe only for this inspection. Transaction callers
      // must revalidate immediately before staging and applying filesystem work.
      break;
    }
  }
  return path;
}

/**
 * Recheck that a concrete destination is still lexically confined and has no
 * symlinked ancestor below its trusted output root.
 * @param {string} outputRoot
 * @param {string} path
 */
export function isSafeOutputPath(outputRoot, path) {
  const outputPath = relativeOutputPath(outputRoot, path);
  return outputPath !== null && resolveRecordedOutputPath(outputRoot, outputPath) !== null;
}
