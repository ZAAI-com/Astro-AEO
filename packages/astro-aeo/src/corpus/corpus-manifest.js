// @ts-check
import { normalizePublishedText } from './corpus-tokenizer.js';
import { sha256Digest } from '../shared/hash.js';
import { compareCodeUnits } from '../shared/compare.js';

/**
 * Normalize and sort the versioned public manifest. Input records are cloned;
 * caller-owned arrays and page chunk lists are never mutated.
 * @param {any} manifest
 */
export function normalizeCorpusManifest(manifest) {
  const locales = manifest.locales
    .map((/** @type {any} */ entry) => ({
      origin: entry.origin,
      locale: entry.locale ?? null,
      language: entry.language ?? null,
      canonicalArtifact: entry.canonicalArtifact,
      ...(entry.version === undefined ? {} : { version: entry.version }),
    }))
    .sort(compareLocaleRecords);

  const pages = manifest.pages
    .map((/** @type {any} */ entry) => ({
      origin: entry.origin,
      id: entry.id,
      canonicalUrl: entry.canonicalUrl,
      markdownUrl: entry.markdownUrl ?? null,
      locale: entry.locale ?? null,
      language: entry.language ?? null,
      section: entry.section,
      tokenCount: entry.tokenCount ?? null,
      hash: entry.hash ?? null,
      sourceStrategy: entry.sourceStrategy,
      ...(entry.modified === undefined ? {} : { modified: entry.modified }),
      ...(entry.version === undefined ? {} : { version: entry.version }),
      ...(entry.versionGroup === undefined ? {} : { versionGroup: entry.versionGroup }),
      ...(entry.versionAlternates === undefined
        ? {}
        : {
            versionAlternates: entry.versionAlternates.map((/** @type {any} */ alternate) => ({
              kind: 'version',
              version: alternate.version,
              url: alternate.url,
            })),
          }),
      chunks: [...entry.chunks].sort(compareChunkReferences),
    }))
    .sort(comparePageRecords);

  const artifacts = manifest.artifacts
    .map((/** @type {any} */ entry) => ({
      origin: entry.origin,
      pathname: entry.pathname,
      kind: entry.kind,
      locale: entry.locale ?? null,
      section: entry.section ?? null,
      part: entry.part ?? null,
      tokenCount: entry.tokenCount,
      hash: entry.hash,
      encoding: entry.encoding,
      sourcePathname: entry.sourcePathname ?? null,
      ...(entry.version === undefined ? {} : { version: entry.version }),
    }))
    .sort(compareArtifactRecords);

  return {
    version: /** @type {1} */ (1),
    origin: manifest.origin,
    base: manifest.base,
    tokenizer: {
      name: manifest.tokenizer.name,
      version: manifest.tokenizer.version,
      approximate: manifest.tokenizer.approximate,
    },
    ...(manifest.tokenizerFallback
      ? { tokenizerFallback: { reason: manifest.tokenizerFallback.reason } }
      : {}),
    ...(manifest.versions
      ? { versions: { current: manifest.versions.current, order: [...manifest.versions.order] } }
      : {}),
    locales,
    pages,
    artifacts,
  };
}

/** @param {any} manifest */
export function serializeCorpusManifest(manifest) {
  return `${JSON.stringify(normalizeCorpusManifest(manifest), null, 2)}\n`;
}

/**
 * Build a public manifest from records that still carry their source bytes.
 * `markdown` and `contents` are consumed for hashes and never returned.
 * Pages without a published companion pass `markdown: null` and receive a
 * null hash / tokenCount / markdownUrl.
 *
 * @param {{
 *   origin: string;
 *   base: string;
 *   tokenizer: { name: string; version: string; approximate: boolean };
 *   tokenizerFallback?: { reason: 'preflight'|'count' };
 *   locales: any[];
 *   pages: Array<any & { markdown: string | null }>;
 *   artifacts: Array<any & { contents: string | Uint8Array }>;
 * }} input
 */
export async function createCorpusManifest(input) {
  const pages = await Promise.all(
    input.pages.map(async ({ markdown, ...entry }) => ({
      ...entry,
      hash: markdown == null ? null : await sha256Digest(normalizePublishedText(markdown)),
    })),
  );
  const artifacts = await Promise.all(
    input.artifacts.map(async ({ contents, ...entry }) => ({
      ...entry,
      hash: await sha256Digest(contents),
    })),
  );
  return normalizeCorpusManifest({
    version: 1,
    origin: input.origin,
    base: input.base,
    tokenizer: input.tokenizer,
    tokenizerFallback: input.tokenizerFallback,
    locales: input.locales,
    pages,
    artifacts,
  });
}

/** @param {any} left @param {any} right */
function compareLocaleRecords(left, right) {
  return compareTuple(
    [
      left.origin,
      left.locale ?? '',
      left.language ?? '',
      left.version ?? '',
      left.canonicalArtifact,
    ],
    [
      right.origin,
      right.locale ?? '',
      right.language ?? '',
      right.version ?? '',
      right.canonicalArtifact,
    ],
  );
}

/** @param {any} left @param {any} right */
function comparePageRecords(left, right) {
  return compareTuple(
    [left.origin, left.id, left.canonicalUrl, left.locale ?? '', left.section],
    [right.origin, right.id, right.canonicalUrl, right.locale ?? '', right.section],
  );
}

/** @param {any} left @param {any} right */
function compareArtifactRecords(left, right) {
  return compareTuple(
    [
      left.origin,
      left.pathname,
      left.encoding,
      left.kind,
      left.locale ?? '',
      left.section ?? '',
      String(left.part ?? ''),
    ],
    [
      right.origin,
      right.pathname,
      right.encoding,
      right.kind,
      right.locale ?? '',
      right.section ?? '',
      String(right.part ?? ''),
    ],
  );
}

/** Sort chunk pathnames by path prefix, then by numeric part, then by spelling. */
function compareChunkReferences(/** @type {string} */ left, /** @type {string} */ right) {
  const leftMatch = /^(.*-)(\d+)(\.txt)$/u.exec(left);
  const rightMatch = /^(.*-)(\d+)(\.txt)$/u.exec(right);
  if (leftMatch && rightMatch && leftMatch[1] === rightMatch[1] && leftMatch[3] === rightMatch[3]) {
    const byPart = Number(leftMatch[2]) - Number(rightMatch[2]);
    if (byPart !== 0) return byPart < 0 ? -1 : 1;
  }
  return compareCodeUnits(left, right);
}

/** @param {string[]} left @param {string[]} right */
function compareTuple(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const comparison = compareCodeUnits(left[index] ?? '', right[index] ?? '');
    if (comparison !== 0) return comparison;
  }
  return 0;
}
