// @ts-check
import { describe, expect, it } from 'vitest';
import { createFinding, fromDiagnostic } from '../../finding.js';
import { createAuditReport } from '../../report.js';
import { escapeXml } from '../../../cli/formatting.js';
import { AUDIT_FORMATS, isAuditFormat, renderAuditReport } from './audit-formats.js';

const ESCAPE = String.fromCharCode(27);
const HOSTILE = `</td><script>alert(1)</script> "q" 'a' & | \`x\` ${ESCAPE}[31mred\nsecond::error::forged line`;

const report = createAuditReport({
  toolVersion: '1.4.0',
  target: { kind: 'dist', value: 'dist' },
  pagesChecked: 2,
  findings: [
    createFinding({ ruleId: 'orphan-md', severity: 'warning', message: HOSTILE, file: '/a,b:c.md', location: { line: 3, column: 2 }, evidence: '<b>' }),
    createFinding({ ruleId: 'schema.invalid-id', severity: 'error', message: 'bad id', url: '/page/' }),
    createFinding({ ruleId: 'live-external-skipped', severity: 'info', message: 'skipped', url: 'https://x.example' }),
  ],
});
const clean = createAuditReport({ toolVersion: '1.4.0', target: { kind: 'dist', value: 'dist' }, findings: [], score: false });

describe('audit report formats', () => {
  it('knows exactly the seven formats', () => {
    expect(Object.keys(AUDIT_FORMATS)).toEqual(['terminal', 'json', 'sarif', 'html', 'markdown', 'github', 'junit']);
    expect(isAuditFormat('sarif')).toBe(true);
    expect(isAuditFormat('toString')).toBe(false);
  });

  it.each(Object.keys(AUDIT_FORMATS))('%s renders a clean, unscored report', (format) => {
    const output = renderAuditReport(clean, /** @type {keyof typeof AUDIT_FORMATS} */ (format));
    expect(output.endsWith('\n')).toBe(true);
    expect(output).not.toContain('astro-aeo-readiness-v1');
  });

  it.each(['terminal', 'markdown', 'github', 'junit', 'html'])('%s never emits a raw control character', (format) => {
    const output = renderAuditReport(report, /** @type {keyof typeof AUDIT_FORMATS} */ (format));
    expect(output).not.toContain(ESCAPE);
  });

  it('terminal keeps one finding on one line', () => {
    const lines = renderAuditReport(report, 'terminal')
      .split('\n')
      .filter((line) => line.includes('[orphan-md]'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('second::error::forged line (/a,b:c.md:3:2)');
  });

  describe('collapsing repeated findings', () => {
    /** @param {string} ruleId @param {number} count */
    const many = (ruleId, count) => Array.from({ length: count }, (_, index) => createFinding({ ruleId, severity: 'warning', message: `case ${String(index).padStart(2, '0')}`, url: `/p${String(index).padStart(2, '0')}/` }));
    const crowded = createAuditReport({
      toolVersion: '2.3.0',
      target: { kind: 'dist', value: 'dist' },
      pagesChecked: 20,
      findings: [...many('title-duplicate', 12), ...many('description-duplicate', 5), ...many('markdown-thin', 6)],
    });

    it('terminal shows five findings per rule, then one line with the rest and where to find them', () => {
      const output = renderAuditReport(crowded, 'terminal');
      expect(output.match(/\[title-duplicate\] case/g)).toHaveLength(5);
      expect(output).toContain('  ... and 7 more warning(s) [title-duplicate] (full list: --format json)\n');
      expect(output.match(/\[description-duplicate\] case/g)).toHaveLength(5);
      expect(output).not.toContain('[description-duplicate] (full list');
      expect(output).toContain('... and 1 more warning(s) [markdown-thin]');
      // The more line follows the fifth shown finding of its rule, inside its category.
      const lines = output.split('\n');
      const more = lines.indexOf('  ... and 7 more warning(s) [title-duplicate] (full list: --format json)');
      expect(lines[more - 1]).toContain('[title-duplicate] case 04');
      expect(lines.indexOf('metadata')).toBeLessThan(more);
      expect(lines.indexOf('markdown')).toBeGreaterThan(more);
      expect(output).toContain('astro-aeo audit: 0 error(s), 23 warning(s), 0 note(s) across 20 page(s) in dist');
    });

    it('markdown collapses the same way and keeps the table shape', () => {
      const rows = renderAuditReport(crowded, 'markdown')
        .split('\n')
        .filter((line) => line.startsWith('| warning |'));
      expect(rows).toHaveLength(5 + 1 + 5 + 5 + 1);
      expect(rows).toContain('| warning | title-duplicate |  | ... and 7 more (full list: --format json) |');
      expect(rows.every((row) => row.split('|').length === 6)).toBe(true);
    });

    it('collapses each severity of a rule apart, so hidden findings never hide a severity', () => {
      /** @param {'error' | 'warning'} severity @param {number} count */
      const of = (severity, count) => Array.from({ length: count }, (_, index) => createFinding({ ruleId: 'title-duplicate', severity, message: `${severity} ${index}`, url: `/${severity}${index}/` }));
      const mixed = createAuditReport({ toolVersion: '2.3.0', target: { kind: 'dist', value: 'dist' }, findings: [...of('warning', 7), ...of('error', 6)] });
      const lines = renderAuditReport(mixed, 'terminal').split('\n');
      const errorsHidden = lines.indexOf('  ... and 1 more error(s) [title-duplicate] (full list: --format json)');
      const warningsHidden = lines.indexOf('  ... and 2 more warning(s) [title-duplicate] (full list: --format json)');
      expect(lines.slice(errorsHidden - 5, errorsHidden).every((line) => line.startsWith('  x [title-duplicate] error'))).toBe(true);
      expect(lines.slice(warningsHidden - 5, warningsHidden).every((line) => line.startsWith('  ! [title-duplicate] warning'))).toBe(true);
      expect(errorsHidden).toBeLessThan(warningsHidden);
      const rows = renderAuditReport(mixed, 'markdown').split('\n');
      expect(rows).toContain('| error | title-duplicate |  | ... and 1 more (full list: --format json) |');
      expect(rows).toContain('| warning | title-duplicate |  | ... and 2 more (full list: --format json) |');
    });

    it('json, sarif, junit, html and github stay complete', () => {
      expect(JSON.parse(renderAuditReport(crowded, 'json')).findings).toHaveLength(23);
      expect(JSON.parse(renderAuditReport(crowded, 'sarif')).runs[0].results).toHaveLength(23);
      expect(renderAuditReport(crowded, 'junit').match(/<testcase /g)).toHaveLength(23);
      expect(renderAuditReport(crowded, 'github').match(/^::warning /gm)).toHaveLength(23);
      const html = renderAuditReport(crowded, 'html');
      expect(html.match(/<tr class="warning">/g)).toHaveLength(23);
      for (const finding of crowded.findings) expect(html).toContain(`<td>${finding.url}</td><td>${finding.message}</td>`);
      for (const format of /** @type {const} */ (['json', 'sarif', 'junit', 'github', 'html'])) expect(renderAuditReport(crowded, format)).not.toContain('(full list');
    });
  });

  it('json round-trips the report', () => {
    expect(JSON.parse(renderAuditReport(report, 'json'))).toEqual(report);
  });

  it('sarif maps severities, indexes rules and locates only files', () => {
    const sarif = JSON.parse(renderAuditReport(report, 'sarif'));
    const run = sarif.runs[0];
    expect(sarif.version).toBe('2.1.0');
    expect(run.tool.driver.rules.map((/** @type {any} */ rule) => rule.id)).toEqual(report.findings.map((finding) => finding.ruleId));
    expect(run.results.map((/** @type {any} */ result) => result.level).sort()).toEqual(['error', 'note', 'warning']);
    for (const result of run.results) expect(run.tool.driver.rules[result.ruleIndex].id).toBe(result.ruleId);
    const located = run.results.find((/** @type {any} */ result) => result.ruleId === 'orphan-md');
    expect(located.locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: 'a,b:c.md', uriBaseId: 'AUDITROOT' },
      region: { startLine: 3, startColumn: 2 },
    });
    expect(located.message.text).toBe(HOSTILE);
    expect(run.results.find((/** @type {any} */ result) => result.ruleId === 'schema.invalid-id').locations).toBeUndefined();
  });

  it('html escapes audited text and links only registry help URLs', () => {
    const output = renderAuditReport(report, 'html');
    expect(output).not.toContain('<script>');
    expect(output).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &quot;q&quot; &#39;a&#39; &amp;');
    expect(output).toContain('<code>&lt;b&gt;</code>');
    const hostile = { ...report, findings: [{ ...report.findings[0], helpUrl: 'javascript:alert(1)' }] };
    expect(renderAuditReport(hostile, 'html')).not.toContain('href="javascript:');
  });

  it('markdown escapes table and inline syntax', () => {
    const row =
      renderAuditReport(report, 'markdown')
        .split('\n')
        .find((line) => line.includes('orphan-md')) ?? '';
    expect(row).toContain('\\<script\\>');
    expect(row).toContain('\\|');
    expect(row).toContain('\\`x\\`');
    // Four cells: five unescaped pipes.
    expect(row.replace(/\\\|/g, '').split('|')).toHaveLength(6);
  });

  it('markdown links only https help URLs', () => {
    const rowOf = (/** @type {any} */ input) =>
      renderAuditReport(input, 'markdown')
        .split('\n')
        .find((line) => line.includes('orphan-md')) ?? '';
    expect(rowOf(report)).toContain('| [orphan-md](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#orphan-md) |');
    const hostile = { ...report, findings: report.findings.map((finding) => (finding.ruleId === 'orphan-md' ? { ...finding, helpUrl: 'javascript:alert(1)' } : finding)) };
    expect(rowOf(hostile)).toContain('| warning | orphan-md |');
    expect(rowOf(hostile)).not.toContain('javascript:');
  });

  it('markdown escapes strikethrough tildes and entity ampersands', () => {
    const tilde = createAuditReport({ toolVersion: '1.4.0', target: { kind: 'dist', value: 'dist' }, findings: [createFinding({ ruleId: 'orphan-md', severity: 'warning', message: '~~x~~ &amp; /~user/', file: '/a.md' })] });
    const row =
      renderAuditReport(tilde, 'markdown')
        .split('\n')
        .find((line) => line.includes('orphan-md')) ?? '';
    expect(row).toContain('\\~\\~x\\~\\~ \\&amp; /\\~user/');
  });

  it('sarif percent-encodes # and ? in a file name so they stay part of the path', () => {
    const named = createAuditReport({ toolVersion: '1.4.0', target: { kind: 'dist', value: 'dist' }, findings: [createFinding({ ruleId: 'orphan-md', severity: 'warning', message: 'x', file: '/docs/a#b?.md', location: { line: 1, column: 1 } })] });
    const [result] = JSON.parse(renderAuditReport(named, 'sarif')).runs[0].results;
    expect(result.locations[0].physicalLocation.artifactLocation).toEqual({ uri: 'docs/a%23b%3F.md', uriBaseId: 'AUDITROOT' });
  });

  describe('sarif with sarifRoot', () => {
    const located = createAuditReport({
      toolVersion: '2.2.0',
      target: { kind: 'dist', value: 'dist' },
      findings: [
        createFinding({ ruleId: 'orphan-md', severity: 'warning', message: 'built', file: '/docs/a #b?.md', location: { line: 1, column: 1 } }),
        createFinding({ ruleId: 'llms-empty', severity: 'warning', message: 'validator', file: 'llms.txt' }),
        fromDiagnostic({ version: 1, code: 'catalog-load-failed', severity: 'error', message: 'source', sourcePath: './src\\catalog.mjs' }),
        createFinding({ ruleId: 'schema.invalid-id', severity: 'error', message: 'page', url: '/page/' }),
      ],
    });
    /** @param {string} sarifRoot */
    const render = (sarifRoot) => JSON.parse(renderAuditReport(located, 'sarif', { sarifRoot })).runs[0];
    /** @param {any} run @param {string} message */
    const result = (run, message) => run.results.find((/** @type {any} */ candidate) => candidate.message.text === message);

    it('writes build files below the build root and source files below the project root, from the repository root', () => {
      const run = render('site/dist');
      expect(run.originalUriBaseIds).toEqual({ '%SRCROOT%': { description: { text: 'The repository root. Every uri is relative to it.' } } });
      expect(result(run, 'built').locations[0].physicalLocation).toEqual({ artifactLocation: { uri: 'site/dist/docs/a%20%23b%3F.md', uriBaseId: '%SRCROOT%' }, region: { startLine: 1, startColumn: 1 } });
      expect(result(run, 'validator').locations[0].physicalLocation.artifactLocation).toEqual({ uri: 'site/dist/llms.txt', uriBaseId: '%SRCROOT%' });
      expect(result(run, 'source').locations[0].physicalLocation.artifactLocation).toEqual({ uri: 'site/src/catalog.mjs', uriBaseId: '%SRCROOT%' });
      expect(result(run, 'source').properties.file).toBeUndefined();
      expect(result(run, 'page').locations).toBeUndefined();
    });

    it('puts a build root at the repository root and leaves a source file outside it unlocated', () => {
      const run = render('');
      expect(result(run, 'built').locations[0].physicalLocation.artifactLocation.uri).toBe('docs/a%20%23b%3F.md');
      expect(result(run, 'validator').locations[0].physicalLocation.artifactLocation.uri).toBe('llms.txt');
      expect(result(run, 'source').locations).toBeUndefined();
      expect(result(run, 'source').properties.file).toBe('./src\\catalog.mjs');
      expect(render('dist').results.find((/** @type {any} */ candidate) => candidate.message.text === 'source').locations[0].physicalLocation.artifactLocation.uri).toBe('src/catalog.mjs');
    });

    it('changes nothing without sarifRoot, and only sarif reads it', () => {
      const plain = JSON.parse(renderAuditReport(located, 'sarif')).runs[0];
      expect(plain.originalUriBaseIds).toBeUndefined();
      expect(result(plain, 'source').locations[0].physicalLocation.artifactLocation).toEqual({ uri: './src%5Ccatalog.mjs', uriBaseId: 'AUDITROOT' });
      expect(renderAuditReport(located, 'sarif', {})).toBe(renderAuditReport(located, 'sarif'));
      expect(renderAuditReport(located, 'json', { sarifRoot: 'site/dist' })).toBe(renderAuditReport(located, 'json'));
      expect(renderAuditReport(located, 'github', {})).toBe(renderAuditReport(located, 'github'));
      expect(renderAuditReport(located, 'json')).not.toContain('projectFile');
    });
  });

  describe('github with sarifRoot', () => {
    const located = createAuditReport({
      toolVersion: '2.2.0',
      target: { kind: 'dist', value: 'dist' },
      findings: [
        createFinding({ ruleId: 'orphan-md', severity: 'warning', message: 'built', file: '/about/index.html', location: { line: 2, column: 1 } }),
        fromDiagnostic({ version: 1, code: 'catalog-load-failed', severity: 'error', message: 'source', sourcePath: './src\\catalog.mjs' }),
        createFinding({ ruleId: 'schema.invalid-id', severity: 'error', message: 'page', url: '/page/' }),
      ],
    });
    /** @param {string} [sarifRoot] */
    const annotations = (sarifRoot) => {
      const lines = renderAuditReport(located, 'github', sarifRoot === undefined ? {} : { sarifRoot }).split('\n');
      /** @param {string} message */
      return (message) => lines.find((line) => line.includes(`::${message}`));
    };

    it('names files from the repository root, as SARIF does', () => {
      const line = annotations('site/dist');
      expect(line('built')).toBe('::warning file=site/dist/about/index.html,title=orphan-md,line=2,col=1::built');
      expect(line('source')).toBe('::error file=site/src/catalog.mjs,title=catalog-load-failed::source');
      expect(line('page')).toBe('::error title=schema.invalid-id::page (/page/)');
    });

    it('drops the file of a source outside the repository, and keeps it in the message', () => {
      const line = annotations('');
      expect(line('built')).toBe('::warning file=about/index.html,title=orphan-md,line=2,col=1::built');
      expect(line('source')).toBe('::error title=catalog-load-failed::source (./src\\catalog.mjs)');
    });

    it('keeps build-relative paths without sarifRoot', () => {
      const line = annotations();
      expect(line('built')).toBe('::warning file=about/index.html,title=orphan-md,line=2,col=1::built');
      expect(line('source')).toBe('::error file=./src\\catalog.mjs,title=catalog-load-failed::source');
    });
  });

  it('github escapes command delimiters so a message cannot forge an annotation', () => {
    const lines = renderAuditReport(report, 'github').trimEnd().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines.filter((line) => line.startsWith('::'))).toHaveLength(3);
    const warning = lines.find((line) => line.startsWith('::warning')) ?? '';
    expect(warning.startsWith('::warning file=a%2Cb%3Ac.md,title=orphan-md,line=3,col=2::')).toBe(true);
    expect(lines.find((line) => line.startsWith('::notice'))).toBeDefined();
    const percent = { ...report, findings: [{ ...report.findings[0], message: '100%0A::error::x' }] };
    expect(renderAuditReport(percent, 'github')).toContain('100%250A::error::x');
  });

  it('junit is well formed and fails only findings at or above the default error gate', () => {
    const output = renderAuditReport(report, 'junit');
    expect(output).toContain('<testsuites name="astro-aeo audit" tests="3" failures="1">');
    expect(output).toContain('&lt;/td&gt;&lt;script&gt;');
    expect(output.match(/<failure /g)).toHaveLength(1);
    expect(output).toContain('<failure type="error" message="bad id"/>');
    expect(output.match(/<system-out>/g)).toHaveLength(2);
    expect(output).toContain('<system-out>warning: &lt;/td&gt;');
    expect(output).toContain('<system-out>skipped</system-out>');
    expect(output.match(/<testsuite /g)?.length).toBe(output.match(/<\/testsuite>/g)?.length);
    const attributes = output.match(/="[^"]*"/g) ?? [];
    expect(attributes.every((attribute) => !/[<>]/.test(attribute))).toBe(true);
  });

  it('junit and html drop characters XML 1.0 forbids and keep every other character', () => {
    expect(escapeXml('a\uFFFFb\uFFFEc\uD800d\uDC00e')).toBe('a?b?c?d?e');
    const ordinary = 'caf\u00E9 \uD83D\uDE00 \u{10FFFF} \uE000 \uFFFD \uD7FF ~ \u00A0';
    expect(escapeXml(ordinary)).toBe(ordinary);
    expect(escapeXml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;');
    const titled = { ...report, findings: report.findings.map((finding) => (finding.ruleId === 'schema.invalid-id' ? { ...finding, message: 'Title \uFFFF \uD83D\uDE00' } : finding)) };
    expect(renderAuditReport(titled, 'junit')).toContain('<failure type="error" message="Title ? \uD83D\uDE00"/>');
    expect(renderAuditReport(titled, 'html')).toContain('Title ? \uD83D\uDE00');
    expect(renderAuditReport(titled, 'html')).not.toContain('\uFFFF');
  });

  it.each(
    /** @type {const} */ ([
      ['warning', 2],
      ['error', 1],
      ['none', 0],
    ]),
  )('junit under --fail-on %s fails %i of the findings', (failOn, failing) => {
    const output = renderAuditReport(report, 'junit', { failOn });
    expect(output).toContain(`<testsuites name="astro-aeo audit" tests="3" failures="${failing}">`);
    expect(output.match(/<failure /g) ?? []).toHaveLength(failing);
    const suiteFailures = [...output.matchAll(/<testsuite [^>]*failures="(\d+)"/g)].reduce((sum, match) => sum + Number(match[1]), 0);
    expect(suiteFailures).toBe(failing);
  });

  it('junit passes a warning-only report under the default gate', () => {
    const warningOnly = createAuditReport({
      toolVersion: '1.4.0',
      target: { kind: 'dist', value: 'dist' },
      pagesChecked: 1,
      findings: [createFinding({ ruleId: 'orphan-md', severity: 'warning', message: 'orphan', file: '/a.md' })],
    });
    for (const output of [renderAuditReport(warningOnly, 'junit'), renderAuditReport(warningOnly, 'junit', { failOn: 'error' })]) {
      expect(output).not.toContain('<failure');
      expect(output).toContain('failures="0"');
      expect(output).toContain('<system-out>warning: orphan</system-out>');
    }
  });
});

describe('trustworthy audit locations', () => {
  it('renders complete SARIF regions and URL annotations without fictitious files', () => {
    const report = createAuditReport({
      toolVersion: '1.6.0',
      target: { kind: 'url', value: 'https://example.test/' },
      findings: [
        createFinding({ ruleId: 'link-internal-broken', severity: 'error', message: 'Broken target\n::error::forge', url: 'https://example.test/page', location: { line: 2, column: 3, endLine: 2, endColumn: 8 }, locationSource: 'rendered-html' }),
        createFinding({ ruleId: 'markdown-html-residue', severity: 'warning', message: 'Residue', file: '/page.md', location: { line: 4, column: 2, endLine: 5, endColumn: 7 }, locationSource: 'markdown' }),
      ],
    });
    const github = renderAuditReport(report, 'github');
    expect(github).toContain('(https://example.test/page)');
    expect(github).toContain('file=page.md,title=markdown-html-residue,line=4,col=2,endLine=5,endColumn=7');
    const sarif = JSON.parse(renderAuditReport(report, 'sarif'));
    expect(sarif.runs[0].columnKind).toBe('utf16CodeUnits');
    const results = sarif.runs[0].results;
    const file = results.find((item) => item.ruleId === 'markdown-html-residue');
    expect(file.locations[0].physicalLocation.region).toEqual({ startLine: 4, startColumn: 2, endLine: 5, endColumn: 7 });
    const url = results.find((item) => item.ruleId === 'link-internal-broken');
    expect(url.locations).toBeUndefined();
    expect(url.properties.auditedRegion).toMatchObject({ line: 2, column: 3 });
  });
  it('does not pass inverted or non-integer regions into external consumers', () => {
    const bad = { ...report, findings: [{ ...report.findings[0], file: '/page.md', location: { line: 2, column: 9, endLine: 2, endColumn: 1 } }] };
    expect(renderAuditReport(bad, 'github')).not.toContain('line=');
    expect(JSON.parse(renderAuditReport(bad, 'sarif')).runs[0].results[0].locations[0].physicalLocation.region).toBeUndefined();
  });
});

it('discloses excluded readiness coverage in every human score presentation', () => {
  const report = createAuditReport({
    toolVersion: '1.6.0',
    target: { kind: 'dist', value: 'dist' },
    findings: [],
    applicability: [
      { category: 'metadata', status: 'applicable', reason: 'Observed' },
      { category: 'links', status: 'unknown', reason: '<script>not observed</script>' },
    ],
  });
  for (const format of /** @type {const} */ (['terminal', 'markdown', 'html'])) {
    const output = renderAuditReport(report, format);
    expect(output).toContain('links');
    expect(output).toContain('unknown');
    if (format === 'html') expect(output).not.toContain('<script>not observed</script>');
  }
});
