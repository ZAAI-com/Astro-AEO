// @ts-check
import { randomUUID } from 'node:crypto';
import { closeSync, constants, lstatSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @typedef {object} AeoDiagnosticManifestV1
 * @property {1} version
 * @property {string} generatedAt
 * @property {{ pathname: string; source?: string; sourcePath?: string; extraction?: import('../../entries/index.js').ExtractionDiagnostics; diagnostics: import('../../entries/index.js').Diagnostic[] }[]} pages
 * @property {import('../../entries/index.js').Diagnostic[]} diagnostics
 */

/**
 * Persist build diagnostics privately. Only selected metadata is copied from a
 * page record: source and rendered content must never enter this manifest.
 *
 * Like the build's writer for its `confineTo` writes, it refuses (throws) when
 * `.astro` or `.astro/aeo-cache` is a symbolic link or not a directory at the
 * time of the write. That is a check, not an atomic guarantee: a concurrent
 * process that swaps either folder for a link after the check can still
 * redirect the write (Node has no descriptor-relative open or rename). The
 * temporary file has a unique name and is created exclusively without
 * following a link.
 *
 * @param {string} projectRoot
 * @param {import('../../content/page/page-model.js').BuildPage[]} pages
 * @param {import('../../entries/index.js').Diagnostic[]} [diagnostics]
 * @param {Date} [now]
 * @returns {string} final manifest path
 */
export function writeDiagnosticsManifest(projectRoot, pages, diagnostics = [], now = new Date()) {
  const directory = join(projectRoot, '.astro', 'aeo-cache');
  const output = diagnosticsManifestPath(projectRoot);
  const temporary = join(directory, `.diagnostics-v1.${process.pid}.${randomUUID()}.tmp`);
  // Check before creating anything: a recursive mkdir follows a symlinked ancestor.
  assertSafeAncestry(projectRoot, output, true);
  mkdirSync(directory, { recursive: true });
  assertSafeAncestry(projectRoot, output, false);

  const contents = serializeDiagnosticsManifest(pages, diagnostics, now);

  const fd = openSync(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  try {
    try {
      writeFileSync(fd, contents, 'utf8');
    } finally {
      closeSync(fd);
    }
    // Renaming replaces the final entry itself, never the target of a link there.
    renameSync(temporary, output);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return output;
}

/**
 * Throw unless every folder between the project root and the manifest is a real directory.
 * @param {string} projectRoot
 * @param {string} output
 * @param {boolean} allowMissing whether a missing folder (created next) is acceptable
 */
function assertSafeAncestry(projectRoot, output, allowMissing) {
  let ancestor = projectRoot;
  for (const part of ['.astro', 'aeo-cache']) {
    ancestor = join(ancestor, part);
    let stat;
    try {
      stat = lstatSync(ancestor);
    } catch (error) {
      if (allowMissing && /** @type {any} */ (error)?.code === 'ENOENT') return;
      throw error;
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`astro-aeo: diagnostics manifest destination ancestry is unsafe: ${output}`);
  }
}

/** @param {string} projectRoot */
export function diagnosticsManifestPath(projectRoot) {
  return join(projectRoot, '.astro', 'aeo-cache', 'diagnostics-v1.json');
}

/**
 * @param {import('../../content/page/page-model.js').BuildPage[]} pages
 * @param {import('../../entries/index.js').Diagnostic[]} [diagnostics]
 * @param {Date} [now]
 */
export function serializeDiagnosticsManifest(pages, diagnostics = [], now = new Date()) {
  /** @type {AeoDiagnosticManifestV1} */
  const manifest = {
    version: 1,
    generatedAt: now.toISOString(),
    pages: pages.map((page) => ({
      pathname: page.pathname,
      ...(page.source ? { source: sourceStrategy(page.source) } : {}),
      ...(sourcePath(page.source) ? { sourcePath: sourcePath(page.source) } : {}),
      ...(page.extraction && typeof page.extraction === 'object' ? { extraction: extractionDiagnostics(page.extraction) } : {}),
      diagnostics: sanitizeDiagnostics(page.diagnostics),
    })),
    diagnostics: sanitizeDiagnostics(diagnostics),
  };

  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** @param {unknown} diagnostics @returns {import('../../entries/index.js').Diagnostic[]} */
export function sanitizeDiagnostics(diagnostics) {
  if (!Array.isArray(diagnostics)) return [];
  return diagnostics.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const diagnostic = /** @type {any} */ (value);
    if (diagnostic.version !== 1 || typeof diagnostic.code !== 'string' || !['info', 'warning', 'error'].includes(diagnostic.severity) || typeof diagnostic.message !== 'string') {
      return [];
    }
    return [
      {
        version: 1,
        code: diagnostic.code,
        severity: diagnostic.severity,
        message: diagnostic.message,
        ...(typeof diagnostic.pathname === 'string' ? { pathname: diagnostic.pathname } : {}),
        ...(typeof diagnostic.sourcePath === 'string' ? { sourcePath: diagnostic.sourcePath } : {}),
      },
    ];
  });
}

/**
 * Keep only the declared `ExtractionDiagnostics` fields, each with its declared type: a catalog
 * or a plugin can hand over an object with any other key.
 * @param {object} value
 * @returns {import('../../entries/index.js').ExtractionDiagnostics}
 */
function extractionDiagnostics(value) {
  const extraction = /** @type {Record<string, unknown>} */ (value);
  /** @type {Record<string, unknown>} */
  const kept = {};
  // In the extractor's order: strings for the strategy and the fallback reason, counts otherwise.
  for (const key of ['strategy', 'selectedNodes', 'removedNodes', 'keptHtmlBlocks', 'inputCharacters', 'outputCharacters', 'fallbackReason']) {
    const field = extraction[key];
    if (key === 'strategy' || key === 'fallbackReason' ? typeof field === 'string' : Number.isSafeInteger(field) && /** @type {number} */ (field) >= 0) kept[key] = field;
  }
  return /** @type {any} */ (kept);
}

/** @param {unknown} source @returns {string} */
function sourceStrategy(source) {
  if (typeof source === 'string') return source;
  return typeof (/** @type {any} */ (source)?.strategy) === 'string' ? /** @type {any} */ (source).strategy : 'rendered';
}

/** @param {unknown} source @returns {string | undefined} */
function sourcePath(source) {
  return typeof (/** @type {any} */ (source)?.path) === 'string' ? /** @type {any} */ (source).path : undefined;
}
