// @ts-check
// The single writer for everything the build emits into dist. This facade keeps
// the public names and types; the writers and their helpers live beside it.
import { createDeferredArtifactWriter } from './deferred-writer.js';
import { createImmediateArtifactWriter } from './immediate-writer.js';

export { ArtifactValidationError } from './deferred-writer.js';
export { normalizeArtifactPathname } from './writer-paths.js';

/**
 * @typedef {'dotmd'|'llmsTxt'|'llmsFullTxt'|'robotsTxt'|'domainProfile'|'urlMap'|'sitemapAlias'|'edgeManifest'} ArtifactOwner
 */

/**
 * @typedef {object} Artifact
 * @property {string} [path]              Absolute legacy/internal output path.
 * @property {ArtifactOwner | { kind: 'core'|'plugin'; name: string; claimId?: string }} owner
 * @property {string} [route]             Root-relative URL, for the route and public checks.
 * @property {string} [pathname]          Canonical served URL for public/plugin claims.
 * @property {string | Uint8Array} [contents] Mutually exclusive with `copyFrom`.
 * @property {string} [copyFrom]          Byte-copy source; keeps the copy at the filesystem level.
 * @property {{ body: string; contentType: string }} [representation]
 * @property {(emitted: (pathname: string, owner: string) => boolean) => string} [produce]
 *   Core only. Replaces `representation.body` once ownership is resolved, for an
 *   artifact that describes what the build actually emitted. It is a claim like any
 *   other, so arbitration, stale cleanup and rollback are unchanged.
 * @property {string} [contentType]        Internal binary/text content type override.
 * @property {boolean} [replace]           Plugin-owned exact replacement authorization.
 * @property {boolean} [runtime]           Reserve ownership for middleware without emitting a file.
 * @property {string} [group]              Internal all-or-none group.
 * @property {'overwrite'|'warn-overwrite'|'skip'} [onConflict]
 * @property {string} [conflictMessage]   Emitted verbatim for 'warn-overwrite' and 'skip'.
 */

/** @typedef {{ pattern: RegExp; prerendered: boolean }} RouteMatcher */

/**
 * Both writers have the same methods, so callers type the writer as
 * `ReturnType<typeof createArtifactWriter>`. `commit()` and `report()` write;
 * `abort(error)` ends a writer that will never commit (redactions only, then
 * it settles) and always throws.
 *
 * @param {object} deps
 * @param {URL} deps.distDir
 * @param {{ info: (m: string) => void; warn: (m: string) => void }} deps.logger
 * @param {Set<string>} [deps.routePaths]   Concrete route pathnames from astro:routes:resolved.
 * @param {RouteMatcher[]} [deps.routeMatchers] Dynamic project routes from astro:routes:resolved.
 * @param {URL} [deps.publicDir]            Astro's publicDir, for committed-file detection.
 * @param {boolean} [deps.deferred]          Collect and resolve every claim before writing.
 * @param {string} [deps.projectRoot]        Enables the private ownership manifest.
 * @param {string} [deps.base]               Astro base, used to form served pathnames.
 * @param {Iterable<string>} [deps.replacePaths] Exact core replacement authorizations.
 * @param {import('../../../entries/index.js').Diagnostic[]} [deps.diagnostics]
 * @param {'off'|'warning'|'error'} [deps.failOn]
 * @param {'artifacts'|'recommended'|'off'} [deps.validationOnBuild]
 * @param {() => import('../../../entries/index.js').Diagnostic[]} [deps.diagnosticsProvider]
 *   Supplies page-local diagnostics at commit time, after every staged lifecycle has run.
 * @param {() => void} [deps.onDiagnostics] Persist the sanitized diagnostics attempt.
 * @param {(operation: any, index: number) => void} [deps.beforeApply] Test seam for rollback.
 * @param {(result: { committed: boolean }) => void} [deps.onSettled] Release build-session resources.
 * @param {boolean} [deps.staleDeletion] False while the processing cache is read-only (locked or
 *   invalid): stale outputs from the prior ledger are kept, and stay in the ledger for a later build.
 */
export function createArtifactWriter(deps) {
  return deps.deferred ? createDeferredArtifactWriter(deps) : createImmediateArtifactWriter(deps);
}
