import { test, expect, describe, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { validateDist } from './validate.js';
import { countApproximateTokens, normalizePublishedText } from '../../content/corpus/corpus-tokenizer.js';
import { normalizeCorpusManifest } from '../../content/corpus/corpus-manifest.js';
import { buildRobotsTxt } from '../../discovery/build/emit-robots-txt.js';
import { resolveConfig } from '../../engine/config/config.js';
import { fixture } from '../../../testing/paths.js';

const FIX = fixture('prebuilt');

describe('validateDist', () => {
  test('valid dist passes with no errors', () => {
    const r = validateDist(join(FIX, 'dist-valid'));
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.pagesChecked).toBe(1);
  });

  // Frozen: `validate` follows a link even where a corpus file only quotes it in code. The audit
  // does not (`skipCodeLinks`, see local.test.js).
  test('follows a link quoted in a code block of llms-full.txt', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'aeo-validate-'));
    try {
      writeFileSync(join(tmp, 'index.html'), '<!doctype html><html lang="en"><head><title>Home</title></head><body></body></html>');
      writeFileSync(join(tmp, 'index.md'), '# Home\n');
      writeFileSync(join(tmp, 'llms.txt'), '# Site\n\n- [Home](/index.md): The home page.\n');
      writeFileSync(join(tmp, 'llms-full.txt'), '# Site\n\n---\n\n# Home\n\n```markdown\n- [First post](/blog/first-post.md): A post.\n```\n');
      const quoted = { level: 'error', code: 'missing-md', message: '/llms-full.txt references a missing file: /blog/first-post.md', file: '/llms-full.txt' };
      expect(validateDist(tmp).errors).toContainEqual(quoted);
      expect(validateDist(tmp, { skipCodeLinks: true }).errors).not.toContainEqual(quoted);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('broken dist reports the expected error codes', () => {
    const r = validateDist(join(FIX, 'dist-broken'));
    expect(r.ok).toBe(false);
    const errorCodes = r.errors.map((e) => e.code);
    expect(errorCodes).toContain('missing-md'); // llms.txt -> /ghost.md
    expect(errorCodes).toContain('dp-missing-field'); // domain-profile missing name

    const warnCodes = r.warnings.map((w) => w.code);
    expect(warnCodes).toContain('orphan-md'); // orphan.md
    expect(warnCodes).toContain('no-alternate-link'); // index.html has none
    expect(warnCodes).toContain('dp-relative-url'); // url not absolute
  });

  test('missing dist directory is a usage error', () => {
    const r = validateDist(join(FIX, 'does-not-exist'));
    expect(r.ok).toBe(false);
    expect(r.errors[0].code).toBe('no-dist');
  });

  test('.md companion of a no-llms page is not flagged as orphan', () => {
    const r = validateDist(join(FIX, 'dist-nollms'));
    expect(r.ok).toBe(true);
    const warnCodes = r.warnings.map((w) => w.code);
    // secret.md is intentionally absent from llms.txt (page has aeo=no-llms)
    expect(warnCodes).not.toContain('orphan-md');
  });

  describe('markdown alternate link detection', () => {
    /** @type {string} */
    let tmp;

    afterEach(() => {
      if (tmp) rmSync(tmp, { recursive: true, force: true });
    });

    /** @param {string} head */
    const buildDist = (head) => {
      tmp = mkdtempSync(join(tmpdir(), 'aeo-validate-'));
      writeFileSync(join(tmp, 'index.html'), `<html><head>${head}</head><body>x</body></html>`);
      return tmp;
    };

    test('a type="text/markdown" link without rel="alternate" is not a valid alternate', () => {
      const r = validateDist(buildDist('<link type="text/markdown" href="/index.md">'));
      // Bare MIME-typed link must not satisfy the alternate-link requirement.
      expect(r.warnings.map((w) => w.code)).toContain('no-alternate-link');
    });

    test('a proper rel="alternate" markdown link satisfies the check', () => {
      const r = validateDist(buildDist('<link rel="alternate" type="text/markdown" href="/index.md">'));
      expect(r.warnings.map((w) => w.code)).not.toContain('no-alternate-link');
    });
  });

  describe('robots.txt wildcard-group validation', () => {
    /** @type {string} */
    let tmp;

    afterEach(() => {
      if (tmp) rmSync(tmp, { recursive: true, force: true });
    });

    /** @param {string} robots */
    const buildDist = (robots) => {
      tmp = mkdtempSync(join(tmpdir(), 'aeo-validate-'));
      writeFileSync(join(tmp, 'index.html'), '<html><head><link rel="alternate" type="text/markdown" href="/index.md"></head><body>x</body></html>');
      writeFileSync(join(tmp, 'robots.txt'), robots);
      return tmp;
    };

    test('named groups without a wildcard warn', () => {
      const r = validateDist(buildDist('User-agent: Googlebot\nAllow: /\n'));
      expect(r.warnings.map((w) => w.code)).toContain('robots-no-wildcard');
    });

    test('a wildcard group silences the warning', () => {
      const r = validateDist(buildDist('User-agent: *\nAllow: /\n\nUser-agent: Googlebot\nAllow: /\n'));
      expect(r.warnings.map((w) => w.code)).not.toContain('robots-no-wildcard');
    });

    test('disallow-only without a wildcard warns', () => {
      const r = validateDist(buildDist('User-agent: GPTBot\nDisallow: /\n'));
      expect(r.warnings.map((w) => w.code)).toContain('robots-no-wildcard');
    });

    test('an inline comment after "User-agent: *" is not mistaken for a named agent', () => {
      const r = validateDist(buildDist('User-agent: * # default crawlers\nAllow: /\n\nUser-agent: Googlebot\nAllow: /\n'));
      expect(r.warnings.map((w) => w.code)).not.toContain('robots-no-wildcard');
    });

    test.each([
      ['a custom group', { policy: 'open', contentSignals: { search: true, aiInput: false, aiTrain: false } }],
      ['every preset group', { policy: 'search-open-training-closed', contentSignals: { search: true, aiInput: true, aiTrain: false } }],
      ['a synthesized wildcard group', { universalAllow: false, contentSignals: { search: false, aiInput: false, aiTrain: false } }],
    ])('accepts the Content-Signal lines Astro-AEO renders in %s', (_name, robots) => {
      const config = resolveConfig({ discovery: { robots: { enabled: true, includeSitemap: false, includeLlmsTxt: false, ...robots } } });
      const rendered = buildRobotsTxt(config, 'https://x.com');
      expect(rendered).toContain('Content-Signal:');
      const r = validateDist(buildDist(rendered));
      expect(r.warnings.filter((w) => w.code === 'robots-unknown-line')).toEqual([]);
    });

    test('accepts a hand-written Content Signals subset in any case', () => {
      const r = validateDist(buildDist('User-agent: *\nContent-Signal: ai-train=no # training\ncontent-signal : Search=Yes, AI-Input=no\nAllow: /\n'));
      expect(r.warnings.filter((w) => w.code === 'robots-unknown-line')).toEqual([]);
    });

    test.each(['Content-Signal: search=maybe', 'Content-Signal: ai-training=no', 'Content-Signal: search=yes, search=no', 'Content-Signal: search=yes,', 'Content-Signal:', 'Content-Signal: search'])('still flags a malformed %s line with the unchanged warning', (line) => {
      const r = validateDist(buildDist(`User-agent: *\nAllow: /\n${line}\n`));
      expect(r.warnings.filter((w) => w.code === 'robots-unknown-line')).toEqual([
        {
          level: 'warn',
          code: 'robots-unknown-line',
          message: `unrecognized robots.txt line: ${line}`,
          file: 'robots.txt',
        },
      ]);
    });
  });

  describe('on-page audit validation', () => {
    // Track every temp dir so tests that call buildDist more than once still get
    // all of them cleaned up (a single `tmp` would leak the earlier ones).
    /** @type {string[]} */
    const tmps = [];

    afterEach(() => {
      while (tmps.length) rmSync(/** @type {string} */ (tmps.pop()), { recursive: true, force: true });
    });

    /**
     * @param {string} head
     * @param {string} [body]
     */
    const buildDist = (head, body = '<main><p>Fixture page.</p></main>') => {
      const tmp = mkdtempSync(join(tmpdir(), 'aeo-validate-'));
      tmps.push(tmp);
      writeFileSync(join(tmp, 'index.html'), `<html><head>${head}</head><body>${body}</body></html>`);
      return tmp;
    };

    const cleanHead = [
      '<title>Valid Test Page With Metadata Set</title>',
      '<meta name="robots" content="index,follow">',
      '<meta property="og:title" content="Valid Test Page With Metadata Set">',
      '<meta property="og:description" content="A focused validation fixture with complete social metadata for crawler previews.">',
      '<meta property="og:image" content="https://example.com/og-image.png">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<link rel="alternate" type="text/markdown" href="/index.md">',
    ].join('');

    /** @param {{ errors: { code: string }[]; warnings: { code: string }[] }} result */
    const codes = (result) => [...result.errors, ...result.warnings].map((f) => f.code);

    test('a complete page has none of the new audit findings', () => {
      const r = validateDist(buildDist(cleanHead, '<main><img src="/hero.png" alt="Hero image"></main>'));
      expect(codes(r)).not.toContain('title-length');
      expect(codes(r)).not.toContain('img-missing-alt');
      expect(codes(r)).not.toContain('og-title-length');
      expect(codes(r)).not.toContain('og-description-length');
      expect(codes(r)).not.toContain('twitter-card-type');
      expect(codes(r)).not.toContain('og-image-missing');
      expect(codes(r)).not.toContain('og-image-relative');
      expect(codes(r)).not.toContain('robots-meta-missing');
    });

    test('short and missing titles warn', () => {
      const shortTitle = validateDist(buildDist(cleanHead.replace('Valid Test Page With Metadata Set', 'Short')));
      expect(codes(shortTitle)).toContain('title-length');

      const missingTitle = validateDist(buildDist(cleanHead.replace('<title>Valid Test Page With Metadata Set</title>', '')));
      expect(codes(missingTitle)).toContain('title-length');
    });

    test('images without alt attributes error, but decorative empty alt is valid', () => {
      const missingAlt = validateDist(buildDist(cleanHead, '<main><img src="/hero.png"><img src="/logo.png" alt=""></main>'));
      expect(missingAlt.errors.map((e) => e.code)).toContain('img-missing-alt');

      const emptyAlt = validateDist(buildDist(cleanHead, '<main><img src="/decor.png" alt=""></main>'));
      expect(emptyAlt.errors.map((e) => e.code)).not.toContain('img-missing-alt');
    });

    test('Open Graph title and description lengths warn when opted in', () => {
      const head = cleanHead.replace('content="Valid Test Page With Metadata Set"', 'content="Tiny"').replace('content="A focused validation fixture with complete social metadata for crawler previews."', 'content="Too short."');
      const r = validateDist(buildDist(head));
      expect(codes(r)).toContain('og-title-length');
      expect(codes(r)).toContain('og-description-length');
    });

    test('social image and card quality warnings fire when Open Graph is present', () => {
      const wrongCard = validateDist(buildDist(cleanHead.replace('summary_large_image', 'summary')));
      expect(codes(wrongCard)).toContain('twitter-card-type');

      const missingImage = validateDist(buildDist(cleanHead.replace('<meta property="og:image" content="https://example.com/og-image.png">', '')));
      expect(codes(missingImage)).toContain('og-image-missing');

      const relativeImage = validateDist(buildDist(cleanHead.replace('https://example.com/og-image.png', '/og-image.png')));
      expect(codes(relativeImage)).toContain('og-image-relative');
    });

    test('robots meta is an advisory page warning', () => {
      const r = validateDist(buildDist(cleanHead.replace('<meta name="robots" content="index,follow">', '')));
      expect(codes(r)).toContain('robots-meta-missing');
      expect(r.ok).toBe(true);
    });

    test('a robots "none" directive opts the page out of auditing like noindex', () => {
      const r = validateDist(buildDist(cleanHead.replace('content="index,follow"', 'content="none"'), '<main><img src="/hero.png"></main>'));
      expect(r.pagesChecked).toBe(0);
      expect(r.errors.map((e) => e.code)).not.toContain('img-missing-alt');
    });

    test('a ">" inside an image attribute value does not cause a false missing-alt error', () => {
      const r = validateDist(buildDist(cleanHead, '<main><img title="1 > 2" alt="Chart" src="/hero.png"></main>'));
      expect(r.errors.map((e) => e.code)).not.toContain('img-missing-alt');
    });
  });

  describe('locale corpus and manifest validation', () => {
    /** @type {string[]} */
    const tmps = [];

    afterEach(() => {
      while (tmps.length) rmSync(/** @type {string} */ (tmps.pop()), { recursive: true, force: true });
    });

    const hash = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`;

    /** Byte-identical to the static build's deterministic gzip producer. */
    const canonicalGzip = (value) => {
      const bytes = Buffer.from(gzipSync(Buffer.from(value), { level: 9, mtime: 0 }));
      bytes.fill(0, 4, 8);
      bytes[9] = 255;
      return bytes;
    };

    function manifestDist() {
      const root = mkdtempSync(join(tmpdir(), 'aeo-manifest-validation-'));
      tmps.push(root);
      mkdirSync(join(root, 'llms'), { recursive: true });
      const markdown = '# Home\r\n\r\nHome page.\r\n';
      const index = '# Valid Site\n\n## Pages\n\n- [Home](/index.md): Home page.\n';
      const chunk = '# Home\n\nURL: https://valid.example.com/\n\nHome page.\n\n---\n';
      writeFileSync(join(root, 'index.html'), ['<html><head><title>A Valid Manifest Validation Page</title>', '<meta name="robots" content="index,follow">', '<link rel="alternate" type="text/markdown" href="/index.md">', '</head><body><p>Home</p></body></html>'].join(''));
      writeFileSync(join(root, 'index.md'), markdown);
      writeFileSync(join(root, 'llms.txt'), index);
      writeFileSync(join(root, 'llms-en.txt'), index);
      writeFileSync(join(root, 'llms.txt.gz'), canonicalGzip(index));
      writeFileSync(join(root, 'llms', 'pages-0001.txt'), chunk);
      const manifest = normalizeCorpusManifest({
        version: 1,
        origin: 'https://valid.example.com',
        base: '/',
        tokenizer: { name: 'astro-aeo-approx', version: '1', approximate: true },
        locales: [
          {
            origin: 'https://valid.example.com',
            locale: null,
            language: null,
            canonicalArtifact: '/llms.txt',
          },
        ],
        pages: [
          {
            origin: 'https://valid.example.com',
            id: '/',
            canonicalUrl: 'https://valid.example.com/',
            markdownUrl: '/index.md',
            locale: null,
            language: null,
            section: 'Pages',
            tokenCount: countApproximateTokens(markdown),
            hash: hash(Buffer.from(normalizePublishedText(markdown))),
            sourceStrategy: 'rendered',
            chunks: ['/llms/pages-0001.txt'],
          },
        ],
        artifacts: [
          {
            origin: 'https://valid.example.com',
            pathname: '/llms.txt',
            kind: 'index',
            locale: null,
            section: null,
            part: null,
            tokenCount: countApproximateTokens(index),
            hash: hash(index),
            encoding: 'identity',
            sourcePathname: null,
          },
          {
            origin: 'https://valid.example.com',
            pathname: '/llms-en.txt',
            kind: 'alias',
            locale: null,
            section: null,
            part: null,
            tokenCount: countApproximateTokens(index),
            hash: hash(index),
            encoding: 'identity',
            sourcePathname: '/llms.txt',
          },
          {
            origin: 'https://valid.example.com',
            pathname: '/llms.txt.gz',
            kind: 'index',
            locale: null,
            section: null,
            part: null,
            tokenCount: countApproximateTokens(index),
            hash: hash(readBuffer(join(root, 'llms.txt.gz'))),
            encoding: 'gzip',
            sourcePathname: '/llms.txt',
          },
          {
            origin: 'https://valid.example.com',
            pathname: '/llms/pages-0001.txt',
            kind: 'chunk',
            locale: null,
            section: 'Pages',
            part: 1,
            tokenCount: countApproximateTokens(chunk),
            hash: hash(chunk),
            encoding: 'identity',
            sourcePathname: null,
          },
        ],
      });
      writeFileSync(join(root, 'llms', 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      return root;
    }

    test('validates exact manifest, page, chunk, alias, and gzip bytes', () => {
      const result = validateDist(manifestDist());
      expect(result.errors).toEqual([]);
      expect(result.artifactsChecked).toBe(5);
      expect(result.warnings.map((entry) => entry.code)).not.toContain('orphan-md');
    });

    test('reports manifest hashes, gzip bytes, aliases, and chunk references independently', () => {
      const root = manifestDist();
      writeFileSync(join(root, 'llms-en.txt'), 'changed alias');
      writeFileSync(join(root, 'llms.txt.gz'), 'not gzip');
      writeFileSync(join(root, 'llms', 'pages-0001.txt'), 'changed chunk');
      const result = validateDist(root);
      const codes = result.errors.map((entry) => entry.code);
      expect(codes).toContain('corpus-artifact-hash');
      expect(codes).toContain('corpus-alias-content');
      expect(codes).toContain('corpus-gzip-invalid');
      expect(codes).toContain('corpus-artifact-tokens');
    });

    test('discovers locale families and byte-copy aliases without a manifest', () => {
      const root = mkdtempSync(join(tmpdir(), 'aeo-locale-validation-'));
      tmps.push(root);
      mkdirSync(join(root, 'en'), { recursive: true });
      writeFileSync(join(root, 'index.html'), '<link rel="alternate" type="text/markdown" href="/en/page.md">');
      writeFileSync(join(root, 'en', 'page.md'), '# Page\n');
      const corpus = '# Site\n\n## Pages\n\n- [Page](/en/page.md)\n';
      writeFileSync(join(root, 'en', 'llms.txt'), corpus);
      writeFileSync(join(root, 'llms-en.txt'), corpus);

      const result = validateDist(root);
      expect(result.errors).toEqual([]);
      expect(result.warnings.map((entry) => entry.code)).not.toContain('no-llms');
      expect(result.warnings.map((entry) => entry.code)).not.toContain('orphan-md');
      expect(result.artifactsChecked).toBe(2);
    });

    test('validates robots sitemap and corpus references without fetching', () => {
      const root = manifestDist();
      writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://valid.example.com/missing.xml\n' + '# llms.txt: https://valid.example.com/missing-llms.txt\n');
      const result = validateDist(root);
      expect(result.errors.map((entry) => entry.code)).toContain('sitemap-reference-missing');
      expect(result.errors.map((entry) => entry.code)).toContain('robots-corpus-missing');
      expect(result.sitemapsChecked).toBe(0);
    });

    test('reports an external sitemap without fetching it', () => {
      const root = manifestDist();
      writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://sitemaps.example.net/index.xml\n');
      const result = validateDist(root);
      expect(result.errors.map((entry) => entry.code)).not.toContain('sitemap-reference-missing');
      expect(result.warnings.map((entry) => entry.code)).toContain('sitemap-external-unchecked');
      expect(result.sitemapsChecked).toBe(0);
    });

    test('treats absolute references as external when the local origin is unknown', () => {
      const root = mkdtempSync(join(tmpdir(), 'aeo-manifest-validation-'));
      tmps.push(root);
      writeFileSync(join(root, 'index.html'), '<html><head><title>Unknown Origin</title><meta name="robots" content="index,follow"></head><body>x</body></html>');
      writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://elsewhere.example.net/sitemap.xml\n' + '# llms.txt: https://elsewhere.example.net/llms.txt\n');
      const result = validateDist(root);
      const errorCodes = result.errors.map((entry) => entry.code);
      const warningCodes = result.warnings.map((entry) => entry.code);
      expect(errorCodes).not.toContain('sitemap-reference-missing');
      expect(errorCodes).not.toContain('robots-corpus-missing');
      expect(warningCodes).toContain('sitemap-external-unchecked');
      expect(warningCodes).toContain('robots-corpus-external');
    });

    test('matches encoded robots corpus references against non-ASCII artifact paths', () => {
      const root = manifestDist();
      mkdirSync(join(root, 'français'), { recursive: true });
      writeFileSync(join(root, 'français', 'llms.txt'), '# Site\n\n## Pages\n\n- [Home](/index.md): Home page.\n');
      writeFileSync(join(root, 'robots.txt'), 'User-agent: *\nAllow: /\n\n# llms.txt: https://valid.example.com/fran%C3%A7ais/llms.txt\n');
      const result = validateDist(root);
      expect(result.errors.map((entry) => entry.code)).not.toContain('robots-corpus-missing');
    });

    test('rejects gzip headers that deviate from the deterministic producer', () => {
      const root = manifestDist();
      const source = readFileSync(join(root, 'llms.txt'));
      const canonical = canonicalGzip(source);
      canonical[3] = 0x01; // FTEXT set: decompresses fine but is not an emitted header
      writeFileSync(join(root, 'llms.txt.gz'), canonical);
      const manifestPath = join(root, 'llms', 'manifest.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.artifacts.find((entry) => entry.encoding === 'gzip').hash = hash(canonical);
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      const result = validateDist(root);
      expect(result.errors.map((entry) => entry.code)).toContain('corpus-gzip-metadata');
    });
  });
});

function readBuffer(path) {
  return readFileSync(path);
}
