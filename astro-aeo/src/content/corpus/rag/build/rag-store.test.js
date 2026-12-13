import { afterEach, expect, test } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, lstatSync, rmSync, symlinkSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { stagePrivateRag } from './rag-store.js';
import { stageCorpusArtifacts } from '../../build/emit-corpus.js';
import { createArtifactWriter } from '../../../../base/output/build/artifacts.js';
import { createPageSnapshot, evidenceHash } from '../../../../base/cache/evidence.js';
import { validateCorpusArtifacts } from '../../../../commands/audit/validate-corpus.js';
import { renderMarkdownDocument } from '../../../markdown/markdown-doc.js';
import { resolveConfig } from '../../../../engine/config/config.js';
import { buildPage } from '../../../page/page-model.js';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));
const page = (locale = 'en', version) => ({
  id: `/${locale}/${version ?? 'guide'}`,
  pathname: `/${locale}/${version ?? 'guide'}`,
  origin: 'https://example.test',
  url: `https://example.test/${locale}/${version ?? 'guide'}`,
  locale,
  language: locale,
  version,
  title: 'Guide',
  description: '',
  markdown: '# Guide\n\nPublished text.',
  source: { body: 'RAW MDX' },
  mdHref: `/${locale}/${version ?? 'guide'}.md`,
  aeoTokens: [],
  directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
});
function project() {
  const root = mkdtempSync(join(tmpdir(), 'aeo-rag-'));
  roots.push(root);
  mkdirSync(join(root, 'dist'));
  const writer = (routes = []) => createArtifactWriter({ distDir: pathToFileURL(`${root}/dist/`), projectRoot: root, routePaths: routes, publicDir: pathToFileURL(`${root}/public/`), base: '', deferred: true, logger: { info() {}, warn() {} } });
  return { root, writer };
}
const config = resolveConfig({ corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true }, compression: { gzip: true } } });
const env = (writer, extra = {}) => ({ siteUrl: 'https://example.test', base: '', siteMeta: { name: 'Docs', description: '' }, writer, diagnostics: [], ...extra });

test('private exports have 0600 modes, digest parity, locale/version partitioning and restoration without touching identical bytes', async () => {
  const { root, writer } = project();
  const build = async () => {
    const w = writer();
    const pages = [page('en'), page('fr', 'v1')];
    const corpus = await stageCorpusArtifacts(pages, resolveConfig({ i18n: { indexes: 'both' }, corpus: { rag: { enabled: true }, versions: { current: 'v2' } } }), env(w));
    stagePrivateRag({ projectRoot: root, writer: w, records: corpus.ragRecords, inventoryComplete: true, buildTimeIncomplete: false, buildDigest: () => createPageSnapshot(pages, w.resolve().manifestEntries, true, corpus.ragRecords).buildDigest });
    w.commit();
    return corpus;
  };
  const first = await build();
  const dir = join(root, '.astro/aeo-cache/rag-v1');
  const index = JSON.parse(readFileSync(join(dir, 'index-v1.json'), 'utf8'));
  expect(index.files).toHaveLength(2);
  expect(index.buildTimeIncomplete).toBe(false);
  const filename = join(dir, index.files[0].file);
  const bytes = readFileSync(filename, 'utf8');
  expect(bytes).not.toContain('RAW MDX');
  expect(evidenceHash(bytes)).toBe(index.files[0].hash);
  for (const entry of [...index.files, { file: 'index-v1.json' }]) expect(lstatSync(join(dir, entry.file)).mode & 0o777).toBe(0o600);
  utimesSync(filename, new Date('2000-01-01Z'), new Date('2000-01-01Z'));
  const before = lstatSync(filename).mtimeMs;
  await build();
  expect(lstatSync(filename).mtimeMs).toBe(before);
  rmSync(filename);
  const second = await build();
  expect(readFileSync(filename, 'utf8')).toBe(bytes);
  expect(second.ragRecords).toEqual(first.ragRecords);
});

test('incomplete/runtime-owned private exports disclose build-time incompleteness without inventing pages', () => {
  const { root, writer } = project();
  const w = writer();
  stagePrivateRag({ projectRoot: root, writer: w, records: [], inventoryComplete: true, buildTimeIncomplete: true, buildDigest: () => evidenceHash('build') });
  w.commit();
  expect(JSON.parse(readFileSync(join(root, '.astro/aeo-cache/rag-v1/index-v1.json'), 'utf8'))).toMatchObject({ inventoryComplete: true, buildTimeIncomplete: true, files: [] });
});

test('private RAG symlinks abort safely before any public artifact is written', async () => {
  const { root, writer } = project();
  const target = join(root, 'keep.json');
  writeFileSync(target, 'Keep');
  const dir = join(root, '.astro/aeo-cache/rag-v1');
  mkdirSync(dir, { recursive: true });
  symlinkSync(target, join(dir, 'index-v1.json'));
  const w = writer();
  const corpus = await stageCorpusArtifacts([page()], config, env(w));
  stagePrivateRag({ projectRoot: root, writer: w, records: corpus.ragRecords, inventoryComplete: true, buildTimeIncomplete: false, buildDigest: () => evidenceHash('build') });
  expect(() => w.commit()).toThrow(/symbolic link/);
  expect(readFileSync(target, 'utf8')).toBe('Keep');
  expect(() => readFileSync(join(root, 'dist/llms/rag.jsonl'))).toThrow();
});

test('ownership arbitration removes conflicting RAG and gzip records without clobbering public bytes', async () => {
  const { root, writer } = project();
  mkdirSync(join(root, 'public/llms'), { recursive: true });
  writeFileSync(join(root, 'public/llms/rag.jsonl'), 'Authored');
  const w = writer();
  const corpus = await stageCorpusArtifacts([page()], config, env(w));
  w.commit();
  expect(corpus.manifest.artifacts.some((entry) => entry.kind === 'rag')).toBe(false);
  expect(readFileSync(join(root, 'public/llms/rag.jsonl'), 'utf8')).toBe('Authored');
  expect(() => readFileSync(join(root, 'dist/llms/rag.jsonl.gz'))).toThrow();
});

test('published RAG gzip is deterministic, ownership-managed, and restoration is safe', async () => {
  const { root, writer } = project();
  const w = writer();
  w.write({ route: page().mdHref, owner: 'dotmd', contents: renderMarkdownDocument(page(), config) });
  const corpus = await stageCorpusArtifacts([page()], config, env(w));
  w.commit();
  const out = { errors: [], warnings: [] };
  validateCorpusArtifacts(join(root, 'dist'), '', out);
  expect(out.errors).toEqual([]);
  const rag = readFileSync(join(root, 'dist/llms/rag.jsonl'), 'utf8');
  expect(gunzipSync(readFileSync(join(root, 'dist/llms/rag.jsonl.gz'))).toString()).toBe(rag);
  expect(corpus.manifest.artifacts.filter((entry) => entry.kind === 'rag')).toHaveLength(2);
  const again = writer();
  await stageCorpusArtifacts([page()], config, env(again));
  again.commit();
  expect(readFileSync(join(root, 'dist/llms/rag.jsonl'), 'utf8')).toBe(rag);
  const disabled = writer();
  await stageCorpusArtifacts([page()], resolveConfig(), env(disabled));
  disabled.commit();
  expect(() => readFileSync(join(root, 'dist/llms/rag.jsonl'))).toThrow();
});

test('warm RAG record and tokenization caches reuse narrow identities independently of hooks', async () => {
  const { writer } = project();
  const cache = new Map();
  const counts = { miss: 0, hit: 0 };
  const stageCache = {
    key: (stage, inputs) => `${stage}:${JSON.stringify(inputs)}`,
    get(key) {
      if (cache.has(key)) counts.hit++;
      return cache.get(key);
    },
    put(key, value) {
      cache.set(key, value);
      counts.miss++;
    },
  };
  await stageCorpusArtifacts([page()], config, env(writer(), { cache: stageCache }));
  const before = counts.miss;
  await stageCorpusArtifacts([page()], config, env(writer(), { cache: stageCache }));
  expect(counts.miss).toBe(before);
  expect(counts.hit).toBeGreaterThan(0);
  const modified = { ...page(), markdown: '# Guide\n\nEdited text.' };
  const second = await stageCorpusArtifacts([modified], config, env(writer(), { cache: stageCache }));
  expect(counts.miss).toBeGreaterThan(before);
  expect(second.ragRecords[0].text).toContain('Edited');
});

const NOINDEX_HTML = (title) => `<!doctype html><html lang="en"><head><title>${title}</title><meta name="robots" content="noindex"></head><body><main><h1>${title}</h1><p>Hidden text.</p></main></body></html>`;

// `pages.respectNoindex` (the default) drops a noindex page before the corpus, so the
// planner sees no page; without it the page arrives and `isRagEligible` refuses it.
test.each([true, false])('an all-noindex build (respectNoindex %s) publishes no empty RAG file anywhere', async (respectNoindex) => {
  const { root, writer } = project();
  const noindexConfig = resolveConfig({ pages: { respectNoindex }, corpus: { rag: { enabled: true, publish: true }, compression: { gzip: true } } });
  const site = { siteUrl: 'https://example.test', base: '', trailingSlash: 'ignore' };
  const pages = [];
  for (const pathname of ['/', '/guide']) {
    const built = await buildPage({ pathname, html: NOINDEX_HTML(pathname), config: noindexConfig, site });
    if ('page' in built) pages.push(built.page);
  }
  expect(pages).toHaveLength(respectNoindex ? 0 : 2);
  const w = writer();
  const environment = env(w);
  const corpus = await stageCorpusArtifacts(pages, noindexConfig, environment);
  stagePrivateRag({ projectRoot: root, writer: w, records: corpus.ragRecords, inventoryComplete: true, buildTimeIncomplete: false, buildDigest: () => evidenceHash('build') });
  w.commit();
  expect(corpus.ragRecords).toEqual([]);
  expect(corpus.artifacts.some((artifact) => artifact.kind === 'rag')).toBe(false);
  expect(existsSync(join(root, 'dist/llms/rag.jsonl'))).toBe(false);
  expect(existsSync(join(root, 'dist/llms/rag.jsonl.gz'))).toBe(false);
  expect(existsSync(join(root, 'dist/llms.txt'))).toBe(true);
  expect(w.resolve().manifestEntries.some((entry) => entry.pathname.includes('rag'))).toBe(false);
  expect(JSON.parse(readFileSync(join(root, '.astro/aeo-cache/rag-v1/index-v1.json'), 'utf8')).files).toEqual([]);
  expect(environment.diagnostics.filter((diagnostic) => diagnostic.code === 'rag-no-eligible-pages')).toEqual([
    {
      version: 1,
      code: 'rag-no-eligible-pages',
      severity: 'info',
      message: '1 public RAG file was not published because it would hold no record: no page in its scope is eligible (noindex, no-llms, no-llms-full or excluded from the corpus), or a rag:record hook dropped every record.',
      details: { pathnames: ['/llms/rag.jsonl'] },
    },
  ]);
});

test('a locale with records keeps its RAG file while an empty locale is skipped everywhere', async () => {
  const { root, writer } = project();
  const localeConfig = resolveConfig({ i18n: { indexes: 'locale' }, corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true }, compression: { gzip: true } } });
  const hidden = { ...page('fr'), aeoTokens: ['noindex'], directives: { ...page('fr').directives, index: false } };
  const w = writer();
  const environment = env(w);
  const corpus = await stageCorpusArtifacts([page('en'), hidden], localeConfig, environment);
  stagePrivateRag({ projectRoot: root, writer: w, records: corpus.ragRecords, inventoryComplete: true, buildTimeIncomplete: false, buildDigest: () => evidenceHash('build') });
  w.commit();
  const english = readFileSync(join(root, 'dist/en/llms/rag.jsonl'), 'utf8');
  expect(english).toContain('"locale":"en"');
  expect(gunzipSync(readFileSync(join(root, 'dist/en/llms/rag.jsonl.gz'))).toString()).toBe(english);
  expect(existsSync(join(root, 'dist/fr/llms.txt'))).toBe(true);
  expect(existsSync(join(root, 'dist/fr/llms/rag.jsonl'))).toBe(false);
  expect(existsSync(join(root, 'dist/fr/llms/rag.jsonl.gz'))).toBe(false);
  const manifest = JSON.parse(readFileSync(join(root, 'dist/llms/manifest.json'), 'utf8'));
  expect(manifest.artifacts.filter((entry) => entry.kind === 'rag').map((entry) => entry.pathname)).toEqual(['/en/llms/rag.jsonl', '/en/llms/rag.jsonl.gz']);
  expect(
    w
      .resolve()
      .manifestEntries.filter((entry) => entry.pathname.includes('rag'))
      .map((entry) => entry.pathname),
  ).toEqual(['/en/llms/rag.jsonl', '/en/llms/rag.jsonl.gz']);
  const index = JSON.parse(readFileSync(join(root, '.astro/aeo-cache/rag-v1/index-v1.json'), 'utf8'));
  expect(index.files.map((file) => file.locale)).toEqual(['en']);
  expect(environment.diagnostics.filter((diagnostic) => diagnostic.code === 'rag-no-eligible-pages').map((diagnostic) => diagnostic.details)).toEqual([{ pathnames: ['/fr/llms/rag.jsonl'] }]);
  expect(environment.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
});

test('a build whose rag:record hook drops every record publishes no RAG file, gzip sibling or manifest entry', async () => {
  const { root, writer } = project();
  const localeConfig = resolveConfig({ i18n: { indexes: 'both' }, corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true }, compression: { gzip: true } } });
  const w = writer();
  const environment = env(w, { ragHook: async (record) => ({ value: record, diagnostics: [], isolated: false, dropped: true }) });
  const corpus = await stageCorpusArtifacts([page('en'), page('fr')], localeConfig, environment);
  stagePrivateRag({ projectRoot: root, writer: w, records: corpus.ragRecords, inventoryComplete: true, buildTimeIncomplete: false, buildDigest: () => evidenceHash('build') });
  w.commit();
  expect(corpus.ragRecords).toEqual([]);
  for (const pathname of ['llms/rag.jsonl', 'en/llms/rag.jsonl', 'fr/llms/rag.jsonl']) {
    expect(existsSync(join(root, 'dist', pathname))).toBe(false);
    expect(existsSync(join(root, 'dist', `${pathname}.gz`))).toBe(false);
  }
  expect(existsSync(join(root, 'dist/en/llms.txt'))).toBe(true);
  const manifest = JSON.parse(readFileSync(join(root, 'dist/llms/manifest.json'), 'utf8'));
  expect(manifest.artifacts.some((entry) => entry.kind === 'rag')).toBe(false);
  expect(w.resolve().manifestEntries.some((entry) => entry.pathname.includes('rag'))).toBe(false);
  const skipped = environment.diagnostics.filter((diagnostic) => diagnostic.code === 'rag-no-eligible-pages');
  expect(skipped).toHaveLength(1);
  expect(skipped[0].details).toEqual({ pathnames: ['/llms/rag.jsonl', '/en/llms/rag.jsonl', '/fr/llms/rag.jsonl'] });
});

test('a hook that drops one locale keeps the other locale file and its gzip sibling', async () => {
  const { root, writer } = project();
  const localeConfig = resolveConfig({ i18n: { indexes: 'locale' }, corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true }, compression: { gzip: true } } });
  const w = writer();
  const environment = env(w, { ragHook: async (record) => ({ value: record, diagnostics: [], isolated: false, dropped: record.metadata.locale === 'fr' }) });
  await stageCorpusArtifacts([page('en'), page('fr')], localeConfig, environment);
  w.commit();
  const english = readFileSync(join(root, 'dist/en/llms/rag.jsonl'), 'utf8');
  expect(gunzipSync(readFileSync(join(root, 'dist/en/llms/rag.jsonl.gz'))).toString()).toBe(english);
  expect(existsSync(join(root, 'dist/fr/llms/rag.jsonl'))).toBe(false);
  expect(existsSync(join(root, 'dist/fr/llms/rag.jsonl.gz'))).toBe(false);
  const manifest = JSON.parse(readFileSync(join(root, 'dist/llms/manifest.json'), 'utf8'));
  expect(manifest.artifacts.filter((entry) => entry.kind === 'rag').map((entry) => entry.pathname)).toEqual(['/en/llms/rag.jsonl', '/en/llms/rag.jsonl.gz']);
  expect(environment.diagnostics.filter((diagnostic) => diagnostic.code === 'rag-no-eligible-pages').map((diagnostic) => diagnostic.details)).toEqual([{ pathnames: ['/fr/llms/rag.jsonl'] }]);
});
