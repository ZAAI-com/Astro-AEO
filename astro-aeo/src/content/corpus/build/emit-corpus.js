// @ts-check
import { gzipSync } from 'node:zlib';
import { isRagRecord } from '../rag/rag-records.js';
import { planCorpusArtifacts } from '../corpus-artifacts.js';
import { normalizeCorpusManifest, serializeCorpusManifest } from '../corpus-manifest.js';
import { sha256Digest } from '../../../base/shared/hash.js';
import { normalizeOrigin } from '../../../base/shared/locale.js';
import { cachedStage } from '../../../base/cache/stage-cache.js';
import { withBase } from '../../../base/shared/base-path.js';

/**
 * Materialize the runtime-safe logical corpus plan through the shared artifact
 * transaction. Static builds alone add deterministic gzip siblings.
 *
 * @param {any[]} inputPages
 * @param {import('../../../entries/index.js').ResolvedAstroAeoConfig} config
 * @param {{ siteUrl: string; base: string; siteMeta: { name: string; description: string }; writer: any; runtime?: boolean; ragHook?: import('../rag/rag-plan.js').RagHook; tokenizer?: unknown; i18n?: import('../../../base/shared/locale.js').LocaleSnapshot; diagnostics: import('../../../entries/index.js').Diagnostic[]; cache?: import('../../../base/cache/stage-cache.js').StageCache }} env
 */
export async function stageCorpusArtifacts(inputPages, config, env) {
  const origin = normalizeOrigin(env.siteUrl) ?? '';
  // Do not pre-filter by origin. planCorpusArtifacts applies that exact filter
  // internally to derive the host-local plan, and separately needs the complete
  // set to decide the multi-domain topology and the root language directory.
  const pages = inputPages.filter((page) => !page.corpusExcluded);
  const plan = await planCorpusArtifacts({
    pages,
    ragHook: env.ragHook,
    deferEmptyManifest: env.runtime === true,
    config,
    siteMeta: env.siteMeta,
    origin,
    base: env.base,
    i18n: env.i18n,
    tokenizer: env.tokenizer,
    tokenizerOptions: config.corpus.tokenizer?.options,
    tokenizerProbed: env.tokenizer != null,
    // A transient count is an intermediate chunk decision of the built-in counter:
    // cheap to recompute, so it is neither keyed (a hash of the whole candidate)
    // nor stored. Published texts keep their cached counts.
    cachedCount: (tokenizer, text, options, count, hint) => (hint?.transient ? count() : cachedStage(env.cache, 'tokenization-v1', { tokenizer, text, options, module: config.corpus.tokenizer?.module }, count, (value) => Number.isSafeInteger(value) && /** @type {number} */ (value) >= 0)),
    cachedRag: (identity, produce) =>
      cachedStage(env.cache, 'rag-records-v1', { identity, module: config.corpus.tokenizer?.module }, produce, (value) =>
        Boolean(value && typeof value === 'object' && Array.isArray(/** @type {any} */ (value).records) && /** @type {any} */ (value).records.every(isRagRecord) && Array.isArray(/** @type {any} */ (value).diagnostics)),
      ),
    cachedText: (identity, produce) => cachedStage(env.cache, 'artifact-text-v1', identity, produce, (value) => typeof value === 'string'),
    cachedChunks: (identity, produce) =>
      cachedStage(env.cache, 'artifact-chunks-v2', { identity, module: config.corpus.tokenizer?.module }, produce, (value) => Boolean(value && typeof value === 'object' && Array.isArray(/** @type {any} */ (value).chunks) && Array.isArray(/** @type {any} */ (value).diagnostics))),
  });
  // The planner leaves out a public RAG file with no record. When middleware
  // owns the corpus, this build sees only prerendered pages and the request-time
  // plan decides, so the path stays reserved and the build reports nothing.
  // The same holds for a manifest left out because no page is eligible.
  const skippedRag = plan.diagnostics.flatMap((diagnostic) => (diagnostic.code === 'rag-no-eligible-pages' ? /** @type {{ pathnames: string[] }} */ (diagnostic.details).pathnames : []));
  const skippedManifests = plan.diagnostics.flatMap((diagnostic) => (diagnostic.code === 'corpus-manifest-no-eligible-pages' ? /** @type {{ pathnames: string[] }} */ (diagnostic.details).pathnames : []));
  env.diagnostics.push(
    ...plan.diagnostics
      .filter((diagnostic) => !(env.runtime && (diagnostic.code === 'rag-no-eligible-pages' || diagnostic.code === 'corpus-manifest-no-eligible-pages')))
      .map(
        (diagnostic) =>
          /** @type {import('../../../entries/index.js').Diagnostic} */ ({
            version: /** @type {const} */ (1),
            ...diagnostic,
          }),
      ),
  );

  /** @type {Array<Omit<import('../corpus-artifacts.js').CorpusTextArtifact, 'contents'> & { contents: string | Uint8Array; encoding: 'identity'|'gzip' }>} */
  const artifacts = plan.artifacts.map((artifact) => ({ ...artifact, encoding: 'identity' }));
  if (config.corpus.compression.gzip && !env.runtime) {
    for (const source of plan.artifacts) {
      artifacts.push({
        ...source,
        pathname: `${source.pathname}.gz`,
        contents: new Uint8Array(
          Buffer.from(
            await cachedStage(
              env.cache,
              'artifact-gzip-v1',
              { contents: source.contents, zlib: process.versions.zlib, level: 9 },
              () => Buffer.from(deterministicGzip(source.contents)).toString('base64'),
              (value) => typeof value === 'string' && /^[A-Za-z\d+/]*={0,2}$/.test(value),
            ),
            'base64',
          ),
        ),
        sourcePathname: source.pathname,
        encoding: 'gzip',
      });
    }
  }

  for (const artifact of artifacts) {
    const groupPath = artifact.sourcePathname ?? artifact.pathname;
    env.writer.write({
      route: artifact.pathname,
      owner: { kind: 'core', name: corpusOwner(artifact) },
      contents: artifact.contents,
      group: `astro-aeo/corpus:${groupPath}`,
      ...(artifact.encoding === 'gzip' ? { contentType: 'application/gzip' } : artifact.kind === 'rag' ? { contentType: 'application/x-ndjson; charset=utf-8' } : {}),
      ...(env.runtime ? { runtime: true } : {}),
    });
  }
  if (env.runtime) {
    for (const pathname of skippedRag) {
      env.writer.write({ route: pathname, owner: { kind: 'core', name: 'corpusRag' }, contents: '', group: `astro-aeo/corpus:${pathname}`, contentType: 'application/x-ndjson; charset=utf-8', runtime: true });
    }
    for (const pathname of skippedManifests) {
      env.writer.write({ route: pathname, owner: { kind: 'core', name: 'corpusManifest' }, contents: '', contentType: 'application/json; charset=utf-8', runtime: true });
    }
  }

  /**
   * A preview only sees claims registered so far. Every plausible competitor
   * for a corpus path (plugin artifacts, `.md` companions) is registered
   * before `stageCorpusArtifacts` runs in `astro:build:done`, so this preview
   * is complete for corpus destinations. `preview()` is `resolveClaims(false)`
   * and never finalizes.
   */
  /** @type {Set<string> | null} */
  const accepted =
    typeof (/** @type {any} */ (env.writer).preview) === 'function'
      ? new Set(
          /** @type {any} */ (env.writer)
            .preview()
            .manifestEntries?.filter((/** @type {any} */ entry) => entry.status === 'emitted' || entry.status === 'runtime')
            .map((/** @type {any} */ entry) => entry.pathname) ?? [],
        )
      : null;

  let manifest = plan.manifest;
  if (manifest && config.corpus.compression.gzip && !env.runtime) {
    const gzipRecords = await Promise.all(
      artifacts
        .filter((artifact) => artifact.encoding === 'gzip')
        .map(async (artifact) => ({
          origin,
          pathname: withBase(artifact.pathname, env.base),
          kind: artifact.kind,
          ...(artifact.version ? { version: artifact.version } : {}),
          locale: artifact.locale,
          section: artifact.section,
          part: artifact.part,
          tokenCount: artifact.tokenCount,
          hash: await sha256Digest(artifact.contents),
          encoding: /** @type {const} */ ('gzip'),
          sourcePathname: withBase(/** @type {string} */ (artifact.sourcePathname), env.base),
        })),
    );
    manifest = normalizeCorpusManifest({
      ...manifest,
      artifacts: [...manifest.artifacts, ...gzipRecords],
    });
  }
  if (manifest && accepted) {
    const isAccepted = (/** @type {string} */ pathname) => accepted.has(pathname);
    const canonicalPaths = new Set(manifest.locales.map((/** @type {any} */ locale) => locale.canonicalArtifact));
    if (manifest.artifacts.length === 0 || manifest.artifacts.every((/** @type {any} */ artifact) => !isAccepted(artifact.pathname)) || [...canonicalPaths].some((pathname) => !isAccepted(pathname))) {
      env.diagnostics.push(
        /** @type {import('../../../entries/index.js').Diagnostic} */ ({
          version: 1,
          code: 'corpus-manifest-skipped',
          severity: 'warning',
          message: 'The corpus manifest was skipped because a canonical corpus artifact lost ownership arbitration.',
        }),
      );
      manifest = undefined;
    } else {
      const kept = manifest.artifacts.filter((/** @type {any} */ artifact) => isAccepted(artifact.pathname));
      if (kept.length < manifest.artifacts.length) {
        const dropped = new Set(manifest.artifacts.filter((/** @type {any} */ artifact) => !isAccepted(artifact.pathname)).map((/** @type {any} */ artifact) => artifact.pathname));
        manifest = normalizeCorpusManifest({
          ...manifest,
          artifacts: kept,
          pages: manifest.pages.map((/** @type {any} */ page) => ({
            ...page,
            chunks: (page.chunks ?? []).filter((/** @type {string} */ chunk) => !dropped.has(chunk)),
          })),
        });
      }
    }
  }
  if (manifest) {
    env.writer.write({
      route: '/llms/manifest.json',
      owner: { kind: 'core', name: 'corpusManifest' },
      contents: serializeCorpusManifest(manifest),
      contentType: 'application/json; charset=utf-8',
      ...(env.runtime ? { runtime: true } : {}),
    });
  }
  if (manifest)
    for (const archive of plan.manifests ?? []) {
      const version = archive.manifest.locales[0]?.version;
      const scoped = normalizeCorpusManifest({
        ...archive.manifest,
        locales: manifest.locales.filter((/** @type {any} */ entry) => entry.version === version),
        pages: manifest.pages.filter((/** @type {any} */ entry) => entry.version === version),
        artifacts: manifest.artifacts.filter((/** @type {any} */ entry) => entry.version === version),
      });
      env.writer.write({ route: archive.pathname, owner: { kind: 'core', name: 'corpusManifest' }, contents: serializeCorpusManifest(scoped), contentType: 'application/json; charset=utf-8', ...(env.runtime ? { runtime: true } : {}) });
    }
  return { artifacts, manifest, tokenizer: plan.tokenizer, ragRecords: plan.ragRecords };
}

/** @param {{ kind: string; encoding: 'identity'|'gzip' }} artifact */
function corpusOwner(artifact) {
  if (artifact.encoding === 'gzip') return 'corpusGzip';
  return (
    {
      index: 'llmsTxt',
      full: 'llmsFullTxt',
      small: 'llmsSmallTxt',
      chunk: 'corpusChunk',
      alias: 'corpusAlias',
      rag: 'corpusRag',
    }[artifact.kind] ?? 'corpusArtifact'
  );
}

/** @param {string} value */
function deterministicGzip(value) {
  const bytes = gzipSync(Buffer.from(value, 'utf8'), /** @type {any} */ ({ level: 9, mtime: 0 }));
  bytes.fill(0, 4, 8);
  bytes[9] = 255;
  return new Uint8Array(bytes);
}
