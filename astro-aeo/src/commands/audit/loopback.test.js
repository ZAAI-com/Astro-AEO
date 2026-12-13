// @ts-check
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { auditDist } from './local.js';
import { auditLive } from './live.js';
import { createAuditReport, serializeAuditReport } from './report.js';
import { LOOPBACK_ONLY, causedOnlyByLoopback, loopbackSiteOrigin } from './loopback.js';

/** @type {string[]} */
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const ORIGIN = 'http://localhost:4322';
const WORDS = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');

/** @param {unknown[]} scripts */
function page(scripts) {
  return '<!doctype html><html lang="en"><head><title>Home</title><meta name="description" content="Home page">' + scripts.map((script) => `<script type="application/ld+json">${JSON.stringify(script)}</script>`).join('') + `</head><body><main><h1>Home</h1><p>${WORDS}</p></main></body></html>`;
}

/** @param {string} origin @param {unknown[]} scripts @param {Record<string, string>} [extra] */
function site(origin, scripts, extra = {}) {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-loopback-')));
  roots.push(project);
  const files = {
    'dist/index.html': page(scripts),
    'dist/.well-known/domain-profile.json': JSON.stringify({ url: origin }),
    ...extra,
  };
  for (const [name, contents] of Object.entries(files)) {
    const path = join(project, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  return join(project, 'dist');
}

/** A development build's own graph: every URL and ID on the loopback site origin. @param {string} origin */
const ownGraph = (origin) => ({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${origin}/#website`, url: `${origin}/`, name: 'Site' },
    { '@type': 'WebPage', '@id': `${origin}/#webpage`, url: `${origin}/`, isPartOf: { '@id': `${origin}/#website` }, image: `${origin}/cover.png`, sameAs: ['/about/'] },
  ],
});

/** @param {import('../../entries/index.js').Finding[]} findings */
const schemaCodes = (findings) =>
  findings
    .filter((finding) => finding.category === 'structured-data')
    .map((finding) => finding.ruleId)
    .sort();

describe('--allow-loopback', () => {
  it('recognizes only http and https loopback origins', () => {
    expect(loopbackSiteOrigin('http://localhost:4322/docs/')).toBe(ORIGIN);
    expect(loopbackSiteOrigin('https://127.0.0.1')).toBe('https://127.0.0.1');
    expect(loopbackSiteOrigin('http://[::1]:4321')).toBe('http://[::1]:4321');
    expect(loopbackSiteOrigin('https://example.com')).toBeUndefined();
    expect(loopbackSiteOrigin(undefined)).toBeUndefined();
  });

  it('reports a loopback site as before without the flag, and one note with it', () => {
    const dist = site(ORIGIN, [ownGraph(ORIGIN)]);
    const without = auditDist(dist).findings;
    expect(schemaCodes(without)).toEqual(expect.arrayContaining(['schema.invalid-id', 'schema.invalid-reference', 'schema.invalid-validation-url', 'schema.relative-url-base-missing', 'schema.unsafe-url']));
    expect(without.some((finding) => finding.ruleId === 'audit-loopback-site-allowed')).toBe(false);
    const replaced = without.filter((finding) => finding.ruleId.startsWith('schema.')).length;

    const allowed = auditDist(dist, { allowLoopback: true }).findings;
    expect(schemaCodes(allowed)).toEqual(['audit-loopback-site-allowed']);
    const note = allowed.find((finding) => finding.ruleId === 'audit-loopback-site-allowed');
    expect(note).toMatchObject({ severity: 'info', category: 'structured-data', url: ORIGIN });
    expect(note?.message).toContain(`replaced ${replaced} page-scan finding(s)`);
    expect(note?.message).toContain('schema.unsafe-url');
    // Nothing internal reaches the report, and the note is score neutral.
    const report = createAuditReport({ toolVersion: '0.0.0', target: { kind: 'dist', value: 'dist' }, findings: allowed, pagesChecked: 1, languageCount: 1 });
    expect(serializeAuditReport(report)).not.toContain('loopbackOnly');
    expect(report.findings.find((finding) => finding.ruleId === 'audit-loopback-site-allowed')?.deduction).toBe(0);
    expect(report.scores?.categories.find((entry) => entry.category === 'structured-data')?.score).toBe(100);
    expect(allowed.some((finding) => LOOPBACK_ONLY in finding)).toBe(false);
  });

  it('keeps the error for a loopback URL on another origin', () => {
    const graph = ownGraph(ORIGIN);
    graph['@graph'][1].image = 'http://127.0.0.1:9/cover.png';
    const findings = auditDist(site(ORIGIN, [graph]), { allowLoopback: true }).findings;
    const errors = findings.filter((finding) => finding.ruleId === 'schema.unsafe-url');
    expect(errors.map((finding) => finding.evidence)).toEqual(['/image']);
    expect(findings.some((finding) => finding.ruleId === 'audit-loopback-site-allowed')).toBe(true);
  });

  it('keeps the error when a finding it replaces repeats it word for word on the same page', () => {
    // Same rule, page, pointer and message: only the first script's URL is on the site origin.
    const scripts = [`${ORIGIN}/a`, 'http://localhost:9999/b'].map((url) => ({ '@context': 'https://schema.org', '@type': 'WebPage', url }));
    for (const order of [scripts, [...scripts].reverse()]) {
      const findings = auditDist(site(ORIGIN, order), { allowLoopback: true }).findings;
      expect(findings.filter((finding) => finding.ruleId === 'schema.unsafe-url')).toEqual([expect.objectContaining({ severity: 'error', evidence: '/url' })]);
      expect(findings.find((finding) => finding.ruleId === 'audit-loopback-site-allowed')?.message).toContain('replaced 2 page-scan finding(s)');
    }
  });

  it('keeps the error for a URL on the site origin that has a second defect', () => {
    const graph = ownGraph(ORIGIN);
    graph['@graph'][1].image = 'http://user:secret@localhost:4322/cover.png';
    const findings = auditDist(site(ORIGIN, [graph]), { allowLoopback: true }).findings;
    expect(findings.filter((finding) => finding.ruleId === 'schema.unsafe-url').map((finding) => finding.evidence)).toEqual(['/image']);
  });

  it('changes nothing on a site whose origin is not loopback', () => {
    const graph = ownGraph('https://example.com');
    graph['@graph'][1].image = 'http://localhost:4322/cover.png';
    const dist = site('https://example.com', [graph]);
    const without = auditDist(dist).findings;
    expect(auditDist(dist, { allowLoopback: true }).findings).toEqual(without);
    expect(schemaCodes(without)).toEqual(['schema.unsafe-url']);
  });

  it('never replaces a finding from the build diagnostics manifest', () => {
    const manifest = {
      version: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      pages: [{ pathname: '/', diagnostics: [{ version: 1, code: 'schema.unsafe-url', severity: 'error', message: 'Schema URL is invalid or unsafe', pathname: '/' }] }],
      diagnostics: [],
    };
    const dist = site(ORIGIN, [ownGraph(ORIGIN)], { '.astro/aeo-cache/diagnostics-v1.json': JSON.stringify(manifest) });
    const findings = auditDist(dist, { allowLoopback: true }).findings;
    expect(findings.filter((finding) => finding.ruleId === 'schema.unsafe-url')).toEqual([expect.objectContaining({ message: 'Schema URL is invalid or unsafe', url: '/' })]);
    expect(findings.some((finding) => finding.ruleId === 'audit-loopback-site-allowed')).toBe(true);
  });

  it('covers a live audit of a loopback URL', async () => {
    const body = page([ownGraph(ORIGIN)]);
    const fetch = /** @type {typeof globalThis.fetch} */ (async () => new Response(body, { headers: { 'content-type': 'text/html' } }));
    const without = await auditLive(`${ORIGIN}/`, { fetch });
    const allowed = await auditLive(`${ORIGIN}/`, { fetch, allowLoopback: true });
    expect(schemaCodes(without.findings)).toContain('schema.unsafe-url');
    expect(schemaCodes(allowed.findings)).toEqual(['audit-loopback-site-allowed']);
  });

  it('leaves a finding whose pointer reaches no value', () => {
    expect(causedOnlyByLoopback({ code: 'schema.unsafe-url', message: 'Schema URL is invalid or unsafe', pointer: '/missing' }, { url: `${ORIGIN}/` }, `${ORIGIN}/`, ORIGIN)).toBe(false);
    expect(causedOnlyByLoopback({ code: 'schema.unsafe-url', message: 'Schema URL is invalid or unsafe', pointer: '/url' }, { url: `${ORIGIN}/` }, `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(causedOnlyByLoopback({ code: 'schema.invalid-graph', message: 'x', pointer: '/url' }, { url: `${ORIGIN}/` }, `${ORIGIN}/`, ORIGIN)).toBe(false);
  });
});
