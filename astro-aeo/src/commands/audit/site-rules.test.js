import { describe, expect, test } from 'vitest';
import { documentUrlFor, extractPageFacts } from './facts.js';
import { getRule } from './rules.js';
import { auditPages } from './site-rules.js';

const prose = `# Example\n\n${'ordinary words '.repeat(80)}`;

test('audits known version reciprocity and locale identity without adding audit categories', () => {
  const facts = (url, version) => ({ ...extractPageFacts('<html lang="en"></html>', { url }), version, locale: 'en', versionAlternates: [] });
  const current = facts('https://example.test/guide/', 'v2');
  const archived = facts('https://example.test/v1/guide/', 'v1');
  current.versionAlternates.push({ kind: 'version', version: 'v1', url: archived.url });
  expect(auditPages([current, archived]).map((finding) => finding.ruleId)).toContain('version-alternate-not-reciprocal');
  archived.versionAlternates.push({ kind: 'version', version: 'v2', url: current.url });
  expect(auditPages([current, archived]).filter((finding) => finding.ruleId.startsWith('version-'))).toEqual([]);
  archived.locale = 'fr';
  expect(auditPages([current, archived]).map((finding) => finding.ruleId)).toContain('version-alternate-identity-conflict');
});

function rawHtmlFindings(markdown) {
  const page = extractPageFacts('<html lang="en"><head><title>Example</title><meta name="description" content="Example"></head><body></body></html>', {
    url: 'https://example.test/',
    markdown,
  });
  return auditPages([page]).filter((finding) => finding.ruleId === 'markdown-raw-html');
}

describe('markdown-raw-html', () => {
  test('requires three distinct HTML-containing blocks', () => {
    const largeTable = `<table>${'<tr><td>value</td></tr>'.repeat(20)}</table>`;
    expect(rawHtmlFindings(`${prose}\n\n${largeTable}`)).toHaveLength(0);
    expect(rawHtmlFindings(`${prose}\n\n${largeTable}\n\n${largeTable}`)).toHaveLength(0);
  });

  test('warns once at 30 tags across three blocks', () => {
    const blocks = Array.from({ length: 3 }, () => '<table><tr><td>value</td><td>value</td><td>value</td></tr></table>').join('\n\n');
    expect(rawHtmlFindings(`${prose}\n\n${blocks}`).map((finding) => finding.ruleId)).toEqual(['markdown-raw-html']);
    const shorter = Array.from({ length: 3 }, () => '<table><tr><td>value</td><td>value</td></tr></table>').join('\n\n');
    expect(rawHtmlFindings(`${prose}\n\n${shorter}`)).toHaveLength(0);
  });

  test('warns when markup exceeds a quarter of non-code Markdown', () => {
    const blocks = Array.from({ length: 3 }, () => '<time datetime="2026-09-27">today</time>').join('\n\n');
    expect(rawHtmlFindings(`# Example\n\n${blocks}`)).toHaveLength(1);
    expect(rawHtmlFindings(`${prose}\n\n${blocks}`)).toHaveLength(0);
  });

  test('ignores fenced and inline code', () => {
    const tags = '<table><tr><td>code</td></tr></table>';
    expect(rawHtmlFindings(`${prose}\n\n\`\`\`html\n${tags}\n\n${tags}\n\n${tags}\n\`\`\``)).toHaveLength(0);
    expect(rawHtmlFindings(`${prose}\n\n\`${tags}\`\n\n\`${tags}\`\n\n\`${tags}\``)).toHaveLength(0);
    expect(rawHtmlFindings(`${prose}\n\n<link rel="alternate"\\>\n\n<link rel="alternate"\\>\n\n<link rel="alternate"\\>`)).toHaveLength(0);
  });
});

describe('companion word count', () => {
  /** @param {string} markdown */
  function wordFindings(markdown) {
    const page = extractPageFacts('<html lang="en"><head><title>Example</title><meta name="description" content="Example"></head><body></body></html>', { url: 'https://example.test/', markdown });
    return auditPages([page])
      .filter((finding) => finding.ruleId === 'markdown-empty' || finding.ruleId === 'markdown-thin')
      .map((finding) => `${finding.ruleId}: ${finding.message}`);
  }

  test('counts an ordered list marker no more than a bullet', () => {
    expect(wordFindings('1. ```js\n   const a = 1;\n   ```')).toEqual(['markdown-empty: the Markdown companion is empty: https://example.test/']);
    expect(wordFindings('- ```js\n  const a = 1;\n  ```')).toEqual(['markdown-empty: the Markdown companion is empty: https://example.test/']);
    expect(wordFindings('# T\n\n1. one\n2. two')).toEqual(['markdown-thin: the Markdown companion has 3 words, fewer than 40: https://example.test/']);
    expect(wordFindings('# T\n\n> 1) one\n>    2. two\n- 3. three')).toEqual(['markdown-thin: the Markdown companion has 4 words, fewer than 40: https://example.test/']);
  });

  test('still counts a number in prose', () => {
    expect(wordFindings('# T\n\nUpdated in version 2.')).toEqual(['markdown-thin: the Markdown companion has 5 words, fewer than 40: https://example.test/']);
  });
});

describe('markdown-html-residue', () => {
  function residue(markdown) {
    const page = extractPageFacts('<html lang="en"><head><title>Example</title><meta name="description" content="Example"></head><body></body></html>', {
      url: 'https://example.test/',
      file: '/index.html',
      markdown,
      markdownFile: '/index.md',
    });
    return auditPages([page]).filter((finding) => finding.ruleId === 'markdown-html-residue');
  }
  const code = '<div class="demo">example</div>';

  test.each([
    ['a fence indented one to three spaces', `   \`\`\`html\n${code}\n   \`\`\``],
    ['a fence in a list item, indented under its marker', `1.  Step one\n\n    \`\`\`html\n    ${code}\n    \`\`\`\n\n2.  Step two`],
    ['a fence that starts on the list marker line', `-   \`\`\`html\n    ${code}\n    \`\`\`\n-   Next`],
    ['a tilde fence', `~~~html\n${code}\n~~~`],
    ['an unclosed fence, which runs to the end', `\`\`\`html\n${code}\n`],
    ['a fence whose inner line looks like an opener with an info string', `\`\`\`md\n\`\`\`js\n${code}\n\`\`\``],
    ['a code span of two backticks', `Use \`\`${code}\`\` here.`],
    ['a code span that continues across a line break', `Use \`the\nmarkup ${code}\` here.`],
    ['a tilde fence in a block quote', `> ~~~html\n> ${code}\n> ~~~`],
    ['an unclosed backtick fence in a block quote', `> \`\`\`html\n> ${code}\n\nAfter the quote.`],
    ['a block-quoted fence closed by a longer run', `> \`\`\`html\n> ${code}\n> \`\`\`\`\``],
  ])('ignores HTML inside %s', (_name, markdown) => {
    expect(residue(`${prose}\n\n${markdown}`)).toEqual([]);
  });

  test.each([
    ['an HTML block that interrupts a paragraph between two backticks', `Use the \` key\n${code}\nPress \` again`],
    ['escaped backticks', `Type \\\` then ${code} then \\\` here.`],
    ['a fence line inside an HTML block of one custom tag', `<custom-demo>\n\`\`\`html\n${code}\n\`\`\``],
  ])('reports HTML outside code next to %s', (_name, markdown) => {
    expect(residue(`${prose}\n\n${markdown}`)).toMatchObject([{ evidence: '<div' }]);
  });

  test('still reports residue outside code, at its line', () => {
    const markdown = `${prose}\n\n1.  Step\n\n    \`\`\`html\n    ${code}\n    \`\`\`\n\nUse \`\`<span>\`\` or \`a\nb <div>\`.\n\n<section class="hero">real</section>`;
    expect(residue(markdown)).toMatchObject([{ evidence: '<section', file: '/index.md', locationSource: 'markdown', location: { line: 14, column: 1 } }]);
  });
});

describe('structured data references', () => {
  /** @param {string[]} scripts */
  function referenceFindings(scripts) {
    const head = scripts.map((script) => `<script type="application/ld+json">${script}</script>`).join('');
    const page = extractPageFacts(`<html lang="en"><head><title>Example</title><meta name="description" content="Example"><link rel="canonical" href="https://example.test/guide/">${head}</head><body></body></html>`, {
      url: 'https://example.test/guide/',
      markdown: prose,
    });
    return auditPages([page]).filter((finding) => finding.category === 'structured-data');
  }

  test('resolves a reference to a sibling entity of the same @graph', () => {
    expect(
      referenceFindings([
        JSON.stringify({
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'WebPage', '@id': 'https://example.test/guide/#webpage', breadcrumb: { '@id': 'https://example.test/guide/#breadcrumb' } },
            { '@type': 'BreadcrumbList', '@id': 'https://example.test/guide/#breadcrumb', itemListElement: [] },
          ],
        }),
      ]),
    ).toEqual([]);
  });

  test('resolves a reference to an entity in another script of the same page', () => {
    expect(referenceFindings([JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', '@id': '#webpage', breadcrumb: { '@id': '#breadcrumb' } }), JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': '#breadcrumb', itemListElement: [] })])).toEqual([]);
  });

  test('still warns once for a same-document reference nothing defines', () => {
    const findings = referenceFindings([
      JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebPage', '@id': '#webpage', breadcrumb: { '@id': '#missing' } },
          { '@type': 'BreadcrumbList', '@id': '#breadcrumb', itemListElement: [] },
        ],
      }),
    ]);
    expect(findings.map((finding) => [finding.ruleId, finding.severity])).toEqual([['schema.unresolved-reference', 'warning']]);
  });

  // docs/rules.md says where each rule is raised, from the registry's applicability.
  test('raises only codes the registry lists for offline and live audits', () => {
    const thing = (/** @type {object} */ extra) => JSON.stringify({ '@context': 'https://schema.org', '@type': 'Thing', ...extra });
    const scan = (/** @type {string} */ script, /** @type {string} */ url, canonical = '') =>
      auditPages([extractPageFacts(`<html lang="en"><head><title>Example</title>${canonical && `<link rel="canonical" href="${canonical}">`}<script type="application/ld+json">${script}</script></head><body></body></html>`, { url, markdown: prose })])
        .filter((finding) => finding.category === 'structured-data' && finding.ruleId !== 'schema.property-outside-domain')
        .map((finding) => finding.ruleId);
    const page = 'https://example.test/guide/';
    const raised = new Set([
      ...scan('{not json', page),
      ...scan(JSON.stringify({ '@context': 'https://schema.org', name: 'No type' }), page),
      ...scan(thing({ '@id': '#thing', subjectOf: { '@id': '#other' } }), '/guide/'),
      ...scan(thing({ url: '/relative/' }), '/guide/'),
      ...scan(thing({ url: 'javascript:alert(1)' }), page),
      ...scan(thing({ subjectOf: { '@id': '#missing' } }), page),
      ...scan(thing({ name: 'Credentials' }), page, 'https://user:secret@example.test/guide/'),
    ]);
    expect([...raised].sort()).toEqual(['authored-jsonld-malformed', 'schema.invalid-graph', 'schema.invalid-id', 'schema.invalid-reference', 'schema.invalid-validation-url', 'schema.relative-url-base-missing', 'schema.unresolved-reference', 'schema.unsafe-url']);
    for (const ruleId of raised) expect(getRule(ruleId)?.applicability, ruleId).toEqual(expect.arrayContaining(['offline', 'live']));
  });
});

describe('documentUrlFor', () => {
  test('keeps a valid page URL when the canonical is non-HTTP or malformed', () => {
    expect(documentUrlFor('https://example.test/a', 'ftp://example.test/a')).toBe('https://example.test/a');
    expect(documentUrlFor('https://example.test/a', 'http://[bad')).toBe('https://example.test/a');
    expect(documentUrlFor('https://example.test/a', '/b')).toBe('https://example.test/b');
    expect(documentUrlFor('/a', 'https://canonical.test/x')).toBe('https://canonical.test/x');
    expect(documentUrlFor('/a', undefined, 'https://site.test')).toBe('https://site.test/a');
    expect(documentUrlFor('/a')).toBeUndefined();
  });
});
