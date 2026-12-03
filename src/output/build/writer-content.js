// @ts-check
// Stateless helpers for artifact owners and contents: the owner order table,
// owner normalization, content snapshots and types, and owner labels.
import { readFileSync } from 'node:fs';

/** @typedef {import('./artifacts.js').Artifact} Artifact */
/** @typedef {import('./artifacts.js').ArtifactOwner} ArtifactOwner */

/** @type {ArtifactOwner[]} */
export const OWNER_ORDER = [
  'dotmd',
  'llmsTxt',
  'llmsFullTxt',
  'robotsTxt',
  'domainProfile',
  'urlMap',
  'sitemapAlias',
  'edgeManifest',
];

/** @param {unknown} owner */
export function generatedOwner(owner) {
  // biome-ignore format: the formatter would move a JSDoc cast onto a wider expression
  if (
    owner &&
    typeof owner === 'object' &&
    (/** @type {any} */ (owner).kind === 'core' || /** @type {any} */ (owner).kind === 'plugin') &&
    typeof /** @type {any} */ (owner).name === 'string' &&
    /** @type {any} */ (owner).name
  ) {
    return {
      kind: /** @type {any} */ (owner).kind,
      name: /** @type {any} */ (owner).name,
      ...(typeof /** @type {any} */ (owner).claimId === 'string'
        ? { claimId: /** @type {any} */ (owner).claimId }
        : {}),
    };
  }
  return { kind: /** @type {const} */ ('core'), name: String(owner ?? 'unknown') };
}

/** @param {Artifact} artifact */
export function artifactContent(artifact) {
  if (artifact.representation) {
    if (
      typeof artifact.representation.body !== 'string' ||
      !validContentType(artifact.representation.contentType)
    ) {
      return null;
    }
    return {
      contents: artifact.representation.body,
      contentType: artifact.representation.contentType,
    };
  }
  if (artifact.copyFrom) {
    // Snapshot copy sources when the claim is registered. The ownership hash
    // and the committed bytes must describe the same candidate even if another
    // integration mutates its source before the final transaction.
    return { contents: readFileSync(artifact.copyFrom), contentType: contentTypeFor(artifact) };
  }
  if (
    artifact.contents === undefined ||
    typeof artifact.contents === 'string' ||
    artifact.contents instanceof Uint8Array
  ) {
    return {
      contents:
        artifact.contents instanceof Uint8Array
          ? Buffer.from(artifact.contents)
          : (artifact.contents ?? ''),
      contentType: contentTypeFor(artifact),
    };
  }
  return null;
}

/** @param {string} value */
function validContentType(value) {
  return (
    typeof value === 'string' &&
    !/[\0-\x1f\x7f]/.test(value) &&
    /^[!#$%&'*+.^_`|~\w-]+\/[!#$%&'*+.^_`|~\w-]+(?:\s*;[^\r\n]+)*$/.test(value)
  );
}

/** @param {Artifact} artifact */
function contentTypeFor(artifact) {
  if (artifact.contentType && validContentType(artifact.contentType)) return artifact.contentType;
  const owner = typeof artifact.owner === 'string' ? artifact.owner : artifact.owner?.name;
  if (owner === 'dotmd' || owner === 'urlMap') return 'text/markdown; charset=utf-8';
  if (owner === 'domainProfile') return 'application/json; charset=utf-8';
  if (owner === 'sitemapAlias') return 'application/xml; charset=utf-8';
  const pathname = artifact.pathname ?? artifact.route ?? '';
  if (pathname.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathname.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (pathname.endsWith('.gz')) return 'application/gzip';
  return 'text/plain; charset=utf-8';
}

/** @param {any} owner */
export function ownerLabel(owner) {
  if (owner.kind === 'project-route') return 'a project route';
  if (owner.kind === 'public-file') return 'public/';
  return 'existing build output';
}

/** @param {{ owner: { kind: string; name: string } }} a @param {{ owner: { kind: string; name: string } }} b */
export function compareClaimants(a, b) {
  return `${a.owner.kind}:${a.owner.name}`.localeCompare(`${b.owner.kind}:${b.owner.name}`);
}

/** @param {{ kind: string; name: string }} owner */
export function ownerCountKey(owner) {
  return owner.kind === 'plugin' ? `plugin:${owner.name}` : owner.name;
}
