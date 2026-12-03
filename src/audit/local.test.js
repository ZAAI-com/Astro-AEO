// @ts-check
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UnsafeAuditRootError, auditDist } from './local.js';
import { auditLive } from './live.js';
import { createAuditReport, serializeAuditReport } from './report.js';
import { createPageSnapshot } from '../cache/evidence.js';
import { outputRootId } from '../output/build/ownership.js';
import { scoreFindings } from './score.js';
import { fixture } from '../../test/setup/paths.js';

/** @type {string[]} */
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const WORDS = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');

/** @param {{ title: string; description?: string; canonical?: string; body?: string; head?: string; lang?: string }} page */
function html(page) {
  return (
    `<!doctype html><html${page.lang === '' ? '' : ` lang="${page.lang ?? 'en'}"`}><head><title>${page.title}</title>` +
    (page.description ? `<meta name="description" content="${page.description}">` : '') +
    (page.canonical ? `<link rel="canonical" href="${page.canonical}">` : '') +
    `${page.head ?? ''}</head><body><main><h1 id="top">${page.title}</h1>${page.body ?? ''}</main></body></html>`
  );
}

/** @param {Record<string, string>} files */
function site(files) {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-audit-')));
  roots.push(project);
  for (const [name, contents] of Object.entries(files)) {
    const path = join(project, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  return project;
}

/** @param {string} project @param {Parameters<typeof auditDist>[1]} [options] */
function rulesOf(project, options) {
  return auditDist(join(project, 'dist'), options).findings;
}

describe('offline audit', () => {
  it.each(['explicit', 'manifest', 'profile'])(
    'resolves offline author IDs using the %s origin including deployment base',
    async (source) => {
      const documentUrl = 'https://example.com/docs/guide/';
      const entities = [
        { '@type': 'Article', '@id': '#article', author: { '@id': '#author' } },
        {
          '@type': 'Person',
          '@id': `${documentUrl}#author`,
          name: 'Ada',
          url: 'https://example.com/ada',
        },
      ];
      const contents = html({
        title: 'Guide',
        description: 'Guide',
        canonical: './',
        body: '<article><p>Content.</p></article>',
        head: `<script type="application/ld+json">${JSON.stringify(entities)}</script>`,
      });
      const project = site({
        'dist/guide/index.html': contents,
        ...(source === 'profile'
          ? {
              'dist/.well-known/domain-profile.json': JSON.stringify({
                url: 'https://example.com',
              }),
            }
          : {}),
        ...(source === 'manifest'
          ? {
              'dist/llms/manifest.json': JSON.stringify({
                version: 1,
                origin: 'https://example.com',
                base: '/docs',
                tokenizer: { name: 'test', version: '1', approximate: true },
                locales: ['en'],
                pages: [],
                artifacts: [{}],
              }),
            }
          : {}),
      });
      const local = auditDist(join(project, 'dist'), {
        base: '/docs',
        heuristics: true,
        schemaTarget: 'google',
        ...(source === 'explicit' ? { siteUrl: 'https://example.com' } : {}),
      });
      const fetch = /** @type {typeof globalThis.fetch} */ (
        async () => new Response(contents, { headers: { 'content-type': 'text/html' } })
      );
      const live = await auditLive(documentUrl, {
        heuristics: true,
        schemaTarget: 'google',
        fetch,
      });
      const comparable = (findings) =>
        findings
          .filter((finding) => /^(editorial|google)-/.test(finding.ruleId))
          .map(({ ruleId, severity, message, evidence }) => ({
            ruleId,
            severity,
            message,
            evidence,
          }));
      expect(comparable(local.findings)).toEqual(comparable(live.findings));
      expect(
        local.findings.some((finding) => finding.ruleId === 'editorial-missing-attribution'),
      ).toBe(false);
    },
  );
  it.each(['identified', 'anonymous'])(
    'preserves distinct %s Google entities consistently in local and live audits',
    async (identity) => {
      const canonical = 'https://example.com/';
      const entities = [1, 2].map((number) => ({
        '@context': 'https://schema.org',
        '@type': 'Product',
        ...(identity === 'identified' ? { '@id': `${canonical}#product-${number}` } : {}),
        offers: { '@type': 'Offer', price: 10, priceCurrency: 'USD' },
      }));
      const contents = html({
        title: 'Products',
        description: 'Published products',
        canonical,
        head: entities
          .map((entity) => `<script type="application/ld+json">${JSON.stringify(entity)}</script>`)
          .join(''),
      });
      const project = site({ 'dist/index.html': contents });
      const local = auditDist(join(project, 'dist'), { schemaTarget: 'google' });
      const fetch = /** @type {typeof globalThis.fetch} */ (
        async () =>
          new Response(contents, {
            headers: { 'content-type': 'text/html' },
          })
      );
      const live = await auditLive(canonical, { schemaTarget: 'google', fetch });
      const google = (findings) =>
        findings.filter((finding) => finding.ruleId.startsWith('google-'));
      const comparable = (findings) =>
        google(findings).map(({ ruleId, severity, message, evidence }) => ({
          ruleId,
          severity,
          message,
          evidence,
        }));
      expect(comparable(local.findings)).toEqual(comparable(live.findings));
      const required = google(local.findings).filter((finding) => finding.severity === 'warning');
      expect(required).toHaveLength(2);
      expect(required.every((finding) => Boolean(finding.evidence))).toBe(true);
      expect(new Set(required.map((finding) => finding.evidence)).size).toBe(2);
      for (const findings of [local.findings, live.findings]) {
        const scored = scoreFindings(google(findings));
        expect(scored.findings.reduce((total, finding) => total + finding.deduction, 0)).toBe(10);
        expect(
          scored.scores.categories.find((category) => category.category === 'structured-data')
            ?.score,
        ).toBe(90);
      }
      expect(
        auditDist(join(project, 'dist')).findings.some((finding) =>
          finding.ruleId.startsWith('google-'),
        ),
      ).toBe(false);
      expect(
        (await auditLive(canonical, { fetch })).findings.some((finding) =>
          finding.ruleId.startsWith('google-'),
        ),
      ).toBe(false);
    },
  );

  it('refuses a symlinked build root or parent before reading outside files', () => {
    const project = site({ 'dist/index.html': html({ title: 'Home' }) });
    symlinkSync(join(project, 'dist'), join(project, 'linked-dist'));
    symlinkSync(project, join(project, 'linked-parent'));
    expect(() => auditDist(join(project, 'linked-dist'))).toThrow(UnsafeAuditRootError);
    expect(() => auditDist(join(project, 'linked-parent', 'dist'))).toThrow(UnsafeAuditRootError);
  });

  it('finds root, nested directory, and file-format companions using the build mapping', () => {
    const project = site({
      'dist/index.html': html({ title: 'Home' }),
      'dist/index.md': '',
      'dist/guide/install/index.html': html({ title: 'Install' }),
      'dist/guide/install.md': '',
      'dist/about.html': html({ title: 'About' }),
      'dist/about.md': '',
    });
    expect(
      rulesOf(project)
        .filter((finding) => finding.ruleId === 'markdown-empty')
        .map((finding) => finding.url)
        .sort(),
    ).toEqual(['/', '/about', '/guide/install/']);
  });

  it('does not read symlinked companions or directories as Markdown', () => {
    const project = site({
      'outside.md': '',
      'dist/guide/index.html': html({ title: 'Guide' }),
      'dist/other/index.html': html({ title: 'Other' }),
    });
    symlinkSync(join(project, 'outside.md'), join(project, 'dist/guide.md'));
    mkdirSync(join(project, 'dist/other.md'));
    expect(rulesOf(project).filter((finding) => finding.ruleId.startsWith('markdown-'))).toEqual(
      [],
    );
  });

  it.each(['explicit', 'manifest', 'profile'])(
    'resolves absolute local links using the %s origin',
    (source) => {
      const origin = 'https://example.com';
      const project = site({
        'dist/index.html': html({
          title: 'Home',
          body:
            '<a href="https://example.com/docs/gone/">gone</a>' +
            '<a href="//example.com/docs/de/#missing">anchor</a>' +
            '<a href="https://example.com/docs/de/#top">ok</a>' +
            '<a href="https://external.example/docs/gone/">external</a>' +
            '<a href="https://example.com/elsewhere/">outside base</a><a href="mailto:x@example.com">mail</a>',
          head:
            '<link rel="alternate" hreflang="de" href="https://example.com/docs/de/">' +
            '<link rel="alternate" hreflang="fr" href="https://example.com/docs/fr/">' +
            '<link rel="alternate" hreflang="es" href="https://example.com/docs/es/">',
        }),
        'dist/de/index.html': html({
          title: 'Deutsch',
          head: '<link rel="alternate" hreflang="en" href="//example.com/docs/">',
        }),
        'dist/es/index.html': html({ title: 'Español' }),
        // Deliberately contradict lower-priority metadata to test precedence.
        'dist/.well-known/domain-profile.json': JSON.stringify({
          url: source === 'profile' ? origin : 'https://other.example',
        }),
        ...(source === 'profile'
          ? {}
          : {
              'dist/llms/manifest.json': JSON.stringify({
                version: 1,
                origin: source === 'manifest' ? origin : 'https://other.example',
                base: '/docs',
                tokenizer: { name: 'test', version: '1', approximate: true },
                locales: [
                  { origin, locale: null, language: null, canonicalArtifact: '/docs/llms.txt' },
                ],
                pages: [],
                artifacts: [
                  {
                    origin,
                    pathname: '/docs/llms.txt',
                    kind: 'index',
                    locale: null,
                    section: null,
                    part: null,
                    tokenCount: 0,
                    hash: `sha256:${'0'.repeat(64)}`,
                    encoding: 'identity',
                    sourcePathname: null,
                  },
                ],
              }),
            }),
      });
      const findings = rulesOf(project, {
        base: '/docs',
        ...(source === 'explicit' ? { siteUrl: origin } : {}),
      });
      expect(
        findings
          .filter((finding) =>
            [
              'link-internal-broken',
              'link-anchor-missing',
              'hreflang-target-missing',
              'hreflang-return-missing',
            ].includes(finding.ruleId),
          )
          .map((finding) => [finding.ruleId, finding.evidence]),
      ).toEqual([
        ['link-internal-broken', 'https://example.com/docs/gone/'],
        ['link-anchor-missing', '//example.com/docs/de/#missing'],
        ['hreflang-target-missing', 'https://example.com/docs/fr/'],
        ['hreflang-return-missing', 'https://example.com/docs/es/'],
      ]);
    },
  );

  it('falls back from an invalid manifest to a profile and never infers an origin from canonical links', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        canonical: 'https://example.com/',
        body: '<a href="https://example.com/gone/">absolute</a><a href="/missing/">relative</a>',
      }),
      'dist/llms/manifest.json': JSON.stringify({ version: 99, origin: 'https://example.com' }),
      'dist/.well-known/domain-profile.json': '{bad json',
    });
    const broken = () =>
      rulesOf(project)
        .filter((finding) => finding.ruleId === 'link-internal-broken')
        .map((finding) => finding.evidence);
    expect(broken()).toEqual(['/missing/']);
    writeFileSync(
      join(project, 'dist/.well-known/domain-profile.json'),
      JSON.stringify({ url: 'https://example.com/' }),
    );
    expect(broken()).toEqual(['https://example.com/gone/', '/missing/']);
  });

  it('reports missing HTML language offline except for noindex pages', () => {
    const project = site({
      'dist/index.html': html({ title: 'Home', lang: '' }),
      'dist/private.html': html({
        title: 'Private',
        lang: '',
        head: '<meta name="robots" content="noindex">',
      }),
    });
    expect(
      rulesOf(project)
        .filter((finding) => finding.ruleId === 'html-lang-missing')
        .map((finding) => finding.url),
    ).toEqual(['/']);
  });

  it('reports the legacy validator findings under their original codes', () => {
    const findings = auditDist(fixture('prebuilt', 'dist-broken')).findings;
    expect(findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(['missing-md', 'orphan-md', 'no-llms-full']),
    );
  });

  it('finds broken links and missing anchors, and accepts every spelling of a real target', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        description: 'Home page',
        body:
          '<a href="/about">a</a><a href="/about/">b</a><a href="about/index.html#top">c</a><a href="/logo.svg">d</a>' +
          '<a href="/gone/">e</a><a href="/about/#nope">f</a><a href="https://elsewhere.example/x">g</a><a href="mailto:a@b.c">h</a>' +
          '<a href="/%E0%A4%A">i</a>',
      }),
      'dist/about/index.html': html({ title: 'About', description: 'About page' }),
      'dist/logo.svg': '<svg/>',
    });
    const links = rulesOf(project).filter((finding) => finding.category === 'links');
    expect(links.map((finding) => [finding.ruleId, finding.evidence, finding.url])).toEqual([
      ['link-internal-broken', '/gone/', '/'],
      ['link-anchor-missing', '/about/#nope', '/'],
    ]);
  });

  it('never resolves a link outside the audited directory', () => {
    const project = site({
      'secret.txt': 'x',
      'dist/index.html': html({
        title: 'Home',
        description: 'd',
        body: '<a href="/../secret.txt">x</a><a href="/%2e%2e/secret.txt">y</a>',
      }),
    });
    // Both normalize to /secret.txt inside dist, which does not exist: the parent's file is never consulted.
    expect(
      rulesOf(project).filter((finding) => finding.ruleId === 'link-internal-broken'),
    ).toHaveLength(2);
  });

  it('strips the base and leaves paths outside it alone', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        description: 'd',
        body: '<a href="/docs/guide/">in</a><a href="/other/">out</a><a href="/docs/gone/">gone</a>',
      }),
      'dist/guide/index.html': html({ title: 'Guide', description: 'g' }),
    });
    const broken = rulesOf(project, { base: '/docs' }).filter(
      (finding) => finding.ruleId === 'link-internal-broken',
    );
    expect(broken.map((finding) => finding.evidence)).toEqual(['/docs/gone/']);
  });

  // Pins the audit's base normalization: every leading and trailing slash is trimmed,
  // so a base made only of slashes is the root and `docs` is `/docs`.
  it.each([
    [undefined, ['/docs/guide/', '/other/', '/docs/gone/']],
    ['', ['/docs/guide/', '/other/', '/docs/gone/']],
    ['/', ['/docs/guide/', '/other/', '/docs/gone/']],
    ['//', ['/docs/guide/', '/other/', '/docs/gone/']],
    ['/docs', ['/docs/gone/']],
    ['/docs/', ['/docs/gone/']],
    ['docs', ['/docs/gone/']],
    ['//docs//', ['/docs/gone/']],
  ])('normalizes the base %j before resolving internal links', (base, expected) => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        description: 'd',
        body: '<a href="/docs/guide/">in</a><a href="/other/">out</a><a href="/docs/gone/">gone</a><a href="/guide/">bare</a>',
      }),
      'dist/guide/index.html': html({ title: 'Guide', description: 'g' }),
    });
    const broken = rulesOf(project, { base }).filter(
      (finding) => finding.ruleId === 'link-internal-broken',
    );
    expect(broken.map((finding) => finding.evidence)).toEqual(expected);
  });

  it('flags shared titles, descriptions and canonicals once per page, ignoring noindex pages', () => {
    const shared = { title: 'Same', description: 'Same text', canonical: 'https://example.com/a/' };
    const project = site({
      'dist/a/index.html': html(shared),
      'dist/b/index.html': html(shared),
      'dist/c/index.html': html({ ...shared, head: '<meta name="robots" content="noindex">' }),
    });
    const duplicates = rulesOf(project).filter((finding) => finding.ruleId.endsWith('-duplicate'));
    expect(duplicates.map((finding) => `${finding.ruleId} ${finding.url}`).sort()).toEqual([
      'canonical-duplicate /a/',
      'canonical-duplicate /b/',
      'description-duplicate /a/',
      'description-duplicate /b/',
      'title-duplicate /a/',
      'title-duplicate /b/',
    ]);
  });

  it('checks Markdown quality without counting fenced code as prose or residue', () => {
    const project = site({
      'dist/empty/index.html': html({ title: 'Empty', description: 'd' }),
      'dist/empty.md': '```html\n<div>only code</div>\n```\n',
      'dist/thin/index.html': html({ title: 'Thin', description: 'd' }),
      'dist/thin.md': '# Thin\n\nshort\n',
      'dist/residue/index.html': html({ title: 'Residue', description: 'd' }),
      'dist/residue.md': `${WORDS}\n\n<div class="x">left over</div>\n`,
      'dist/figure/index.html': html({ title: 'Figure', description: 'd' }),
      'dist/figure.md': `# Figure\n\n${WORDS}\n\n<figure><img src="/a.png" alt="A"></figure>\n`,
      'dist/styled/index.html': html({ title: 'Styled', description: 'd' }),
      'dist/styled.md': `# Styled\n\n${WORDS}\n\n<table class="min-w-full"><tr><td>1</td></tr></table>\n`,
      'dist/table/index.html': html({ title: 'Table', description: 'd' }),
      'dist/table.md': `# Table\n\n${WORDS}\n\n<table><tr><td colspan="2">1</td></tr></table>\n`,
      'dist/good/index.html': html({ title: 'Good', description: 'd' }),
      'dist/good.md': `# Good\n\n${WORDS}\n\n\`\`\`html\n<div>example</div>\n\`\`\`\n`,
    });
    const markdown = rulesOf(project)
      .filter((finding) => finding.ruleId.startsWith('markdown-'))
      .map((finding) => `${finding.ruleId} ${finding.url}`)
      .sort();
    expect(markdown).toEqual([
      'markdown-empty /empty/',
      'markdown-html-residue /figure/',
      'markdown-html-residue /residue/',
      'markdown-html-residue /styled/',
      'markdown-no-h1 /residue/',
      'markdown-thin /thin/',
    ]);
  });

  it('validates JSON-LD through the schema graph validator', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        description: 'd',
        head:
          '<script type="application/ld+json">{not json</script>' +
          '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Person","@id":"javascript:alert(1)"},{"@type":"Person","@id":"https://example.com/#me","name":"Me"}]}</script>' +
          '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","author":{"@id":"https://example.com/#elsewhere"}}</script>',
      }),
    });
    const structured = rulesOf(project).filter((finding) => finding.category === 'structured-data');
    expect(structured.map((finding) => finding.ruleId).sort()).toEqual([
      'authored-jsonld-malformed',
      'schema.invalid-graph',
    ]);
    expect(structured.every((finding) => finding.file === '/index.html')).toBe(true);
  });

  it('checks hreflang targets and return links, and counts languages', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        description: 'en',
        head: '<link rel="alternate" hreflang="de" href="/de/"><link rel="alternate" hreflang="fr" href="/fr/">',
      }),
      'dist/de/index.html': html({ title: 'Start', description: 'de', lang: 'de' }),
    });
    const result = auditDist(join(project, 'dist'));
    expect(result.languageCount).toBe(2);
    expect(
      result.findings
        .filter((finding) => finding.category === 'internationalization')
        .map((finding) => `${finding.ruleId} ${finding.evidence}`)
        .sort(),
    ).toEqual(['hreflang-return-missing /de/', 'hreflang-target-missing /fr/']);
  });

  it('checks hreflang targets and return links on a local development origin', () => {
    const project = site({
      'dist/index.html': html({
        title: 'Home',
        head:
          '<link rel="alternate" hreflang="de" href="http://localhost:4321/de/">' +
          '<link rel="alternate" hreflang="fr" href="http://localhost:4321/fr/">',
      }),
      'dist/de/index.html': html({ title: 'Start', lang: 'de' }),
    });
    const findings = rulesOf(project, { siteUrl: 'http://localhost:4321' });
    expect(
      findings
        .filter((finding) => finding.category === 'internationalization')
        .map((finding) => `${finding.ruleId} ${finding.evidence}`)
        .sort(),
    ).toEqual([
      'hreflang-return-missing http://localhost:4321/de/',
      'hreflang-target-missing http://localhost:4321/fr/',
    ]);
  });

  it('reads the sanitized private manifests and never reports an absolute path', () => {
    const project = site({
      'dist/index.html': html({ title: 'Home', description: 'd' }),
      '.astro/aeo-cache/diagnostics-v1.json': JSON.stringify({
        version: 1,
        generatedAt: '2026-01-01T00:00:00.000Z',
        pages: [
          {
            pathname: '/',
            diagnostics: [
              {
                version: 1,
                code: 'mdx-parse-failed',
                severity: 'warning',
                message: 'm',
                pathname: '/',
                sourcePath: '/Users/someone/site/src/pages/index.mdx',
                details: { body: 'SECRET' },
              },
            ],
          },
        ],
        diagnostics: [
          {
            version: 1,
            code: 'catalog-load-failed',
            severity: 'warning',
            message: 'c',
            sourcePath: 'src/catalog.js',
          },
        ],
      }),
    });
    const result = auditDist(join(project, 'dist'));
    const serialized = serializeAuditReport(
      createAuditReport({ toolVersion: 't', target: { kind: 'dist', value: 'dist' }, ...result }),
    );
    expect(result.findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(['mdx-parse-failed', 'catalog-load-failed']),
    );
    expect(serialized).toContain('src/catalog.js');
    expect(serialized).not.toContain('SECRET');
    expect(serialized).not.toContain('/Users/someone');
    expect(serialized).not.toContain(project);
  });

  it('keeps the build severity of a manifest diagnostic, so a truncated small corpus is only an info', () => {
    const project = site({
      'dist/index.html': html({ title: 'Home', description: 'd' }),
      '.astro/aeo-cache/diagnostics-v1.json': JSON.stringify({
        version: 1,
        generatedAt: '2026-01-01T00:00:00.000Z',
        pages: [],
        diagnostics: [
          {
            version: 1,
            code: 'small-corpus-truncated',
            severity: 'info',
            message: 't',
            pathname: '/',
          },
          {
            version: 1,
            code: 'small-corpus-first-block-omitted',
            severity: 'warning',
            message: 'f',
            pathname: '/',
          },
        ],
      }),
    });
    const findings = auditDist(join(project, 'dist'))
      .findings.filter((finding) => finding.ruleId.startsWith('small-corpus-'))
      .map((finding) => `${finding.ruleId} ${finding.severity}`)
      .sort();
    expect(findings).toEqual([
      'small-corpus-first-block-omitted warning',
      'small-corpus-truncated info',
    ]);
  });

  it('skips symlinks and redirect stubs', () => {
    const project = site({
      'outside/index.html': html({ title: 'Outside', description: '' }),
      'dist/index.html': html({ title: 'Home', description: 'd' }),
      'dist/old/index.html':
        '<!doctype html><title>Redirecting to: /</title><meta http-equiv="refresh" content="0;url=/">',
    });
    symlinkSync(join(project, 'outside'), join(project, 'dist', 'linked'));
    expect(auditDist(join(project, 'dist')).pagesChecked).toBe(1);
  });

  it('produces identical bytes on a second run', () => {
    const run = () =>
      serializeAuditReport(
        createAuditReport({
          toolVersion: 't',
          target: { kind: 'dist', value: 'd' },
          ...auditDist(fixture('prebuilt', 'dist-broken')),
        }),
      );
    expect(run()).toBe(run());
  });
});

describe('private audit evidence safety', () => {
  it('does not inspect symlinked private diagnostic evidence', () => {
    const project = site({ 'dist/index.html': html({ title: 'Guide', description: 'A guide' }) });
    const external = join(project, 'outside.json');
    writeFileSync(
      external,
      JSON.stringify({
        version: 1,
        diagnostics: [
          {
            version: 1,
            code: 'artifact-generated-conflict',
            severity: 'error',
            message: 'private body secret',
          },
        ],
      }),
    );
    const cache = join(project, '.astro', 'aeo-cache');
    mkdirSync(cache, { recursive: true });
    symlinkSync(external, join(cache, 'diagnostics-v1.json'));
    const result = auditDist(join(project, 'dist'), { projectRoot: project });
    expect(JSON.stringify(result)).not.toContain('private body secret');
    expect(result.applicability.find((entry) => entry.category === 'build')?.status).toBe(
      'unknown',
    );
  });
});

describe('audit evidence identity checks', () => {
  it('matches independent evidence and warns when trace/deployment identities disagree', () => {
    const project = site({ 'dist/index.html': html({ title: 'Guide', description: 'A guide' }) });
    const cache = join(project, '.astro', 'aeo-cache');
    mkdirSync(cache, { recursive: true });
    const snapshot = createPageSnapshot([], [], true);
    writeFileSync(join(cache, 'pages-v1.json'), JSON.stringify(snapshot));
    writeFileSync(
      join(cache, 'ownership-v1.json'),
      JSON.stringify({
        version: 1,
        base: '/',
        outputRootId: outputRootId(join(project, 'dist')),
        artifacts: [],
        groups: [],
      }),
    );
    writeFileSync(
      join(cache, 'trace-v1.json'),
      JSON.stringify({ version: 1, buildDigest: snapshot.buildDigest }),
    );
    expect(
      auditDist(join(project, 'dist'), { projectRoot: project }).findings.some(
        (item) => item.ruleId === 'audit-evidence-mismatch',
      ),
    ).toBe(false);
    writeFileSync(
      join(cache, 'trace-v1.json'),
      JSON.stringify({
        version: 1,
        buildDigest: 'sha256:' + '0'.repeat(64),
        secret: 'not evidence',
      }),
    );
    const trace = auditDist(join(project, 'dist'), { projectRoot: project });
    expect(trace.findings.some((item) => item.ruleId === 'audit-evidence-mismatch')).toBe(true);
    expect(JSON.stringify(trace)).not.toContain('not evidence');
    writeFileSync(
      join(cache, 'trace-v1.json'),
      JSON.stringify({ version: 1, buildDigest: snapshot.buildDigest }),
    );
    writeFileSync(
      join(cache, 'deployment-v1.json'),
      JSON.stringify({ version: 1, ownershipDigest: 'sha256:' + '0'.repeat(64) }),
    );
    expect(
      auditDist(join(project, 'dist'), { projectRoot: project }).findings.some(
        (item) => item.ruleId === 'audit-evidence-mismatch',
      ),
    ).toBe(true);
  });
});
