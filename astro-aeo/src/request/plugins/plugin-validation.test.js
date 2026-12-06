import { describe, expect, test } from 'vitest';
import { createGraph } from '../../entries/schema.js';
import { isExtractionEnvelope, isGraphEnvelope, isPageDescriptor, isPageMetadata, isPageRecord, isRepresentation } from './plugin-validation.js';

function pageRecord() {
  return {
    id: '/',
    pathname: '/',
    rendering: 'prerendered',
    url: 'https://example.test/',
    canonicalUrl: 'https://example.test/',
    markdownUrl: 'https://example.test/index.md',
    metadata: { title: 'Home', description: 'Description', canonicalSource: 'inferred' },
    representations: { html: '<html>\n</html>', markdown: '# Home\n', plainText: 'Home' },
    authors: [],
    entities: [],
    directives: {
      index: true,
      includeInLlms: true,
      includeInLlmsFull: true,
      generateMarkdown: true,
    },
    mdHref: '/index.md',
    title: 'Home',
    description: 'Description',
    markdown: '# Home\n',
    aeoTokens: [],
    source: { kind: 'rendered', strategy: 'rendered' },
    extraction: {
      strategy: 'article',
      selectedNodes: 1,
      removedNodes: 0,
      inputCharacters: 20,
      outputCharacters: 7,
    },
    diagnostics: [],
  };
}

describe('build plugin replacement validation', () => {
  test('accepts complete public page, descriptor, metadata, and extraction shapes', () => {
    const page = pageRecord();
    expect(isPageRecord(page)).toBe(true);
    expect(isPageMetadata(page.metadata)).toBe(true);
    expect(
      isPageDescriptor({
        pathname: '/guide',
        rendering: 'on-demand',
        markdown: '# Guide\n\nBody',
        source: { kind: 'mdx', body: 'export const x = 1\n# Guide' },
        dates: { published: '2026-08-11T10:00:00.000Z' },
        directives: { index: true },
        authors: [],
        entities: [],
        extraction: page.extraction,
      }),
    ).toBe(true);
    expect(
      isExtractionEnvelope({
        representations: page.representations,
        extraction: page.extraction,
        source: page.source,
      }),
    ).toBe(true);
  });

  test('rejects malformed nested page and extraction contracts', () => {
    const page = pageRecord();
    expect(isPageRecord({ ...page, directives: { index: true } })).toBe(false);
    expect(isPageRecord({ ...page, representations: { markdown: 42 } })).toBe(false);
    expect(isPageRecord({ ...page, metadata: { title: 'Home', canonicalSource: 'authored' }, canonicalUrl: undefined })).toBe(false);
    expect(isPageRecord({ ...page, entities: [{ '@type': 'WebPage', url: 'javascript:alert(1)' }] })).toBe(false);
    expect(
      isExtractionEnvelope({
        representations: page.representations,
        extraction: { strategy: 'article', outputCharacters: 1 },
        source: page.source,
      }),
    ).toBe(false);
    expect(isPageDescriptor({ pathname: '/guide/', dates: { published: 'not-a-date' } })).toBe(false);
  });

  test.each(['2026-08-11', '2026-08-11T10:00:00Z', '2026-08-11t10:00:00.123+02:30'])('accepts an ISO catalog date: %s', (published) => {
    expect(isPageDescriptor({ pathname: '/guide', dates: { published } })).toBe(true);
  });

  test.each(['2026-02-30', '08/11/2026', '2026-08-11 10:00:00Z', '2026-08-11T10:00:00', '2026-08-11T24:00:00Z', '2026-08-11T10:00:00+24:00'])('rejects a non-ISO or impossible catalog date: %s', (published) => {
    expect(isPageDescriptor({ pathname: '/guide', dates: { published } })).toBe(false);
  });

  test('requires timestamps once descriptors become page records', () => {
    const page = pageRecord();
    expect(isPageRecord({ ...page, dates: { published: '2026-08-11' } })).toBe(false);
    expect(isPageRecord({ ...page, lastModified: '2026-08-11' })).toBe(false);
    expect(
      isPageRecord({
        ...page,
        dates: { published: '2026-08-11T10:00:00Z' },
        lastModified: '2026-08-11T10:00:00Z',
      }),
    ).toBe(true);
  });

  test('accepts a root-relative page URL only when no canonical is available', () => {
    const page = pageRecord();
    const withoutSite = {
      ...page,
      url: '/',
      canonicalUrl: undefined,
      markdownUrl: undefined,
      metadata: { title: page.metadata.title, description: page.metadata.description },
    };
    expect(isPageRecord(withoutSite)).toBe(true);
    expect(isPageRecord({ ...withoutSite, url: 'relative' })).toBe(false);
    expect(isPageRecord({ ...page, url: '/' })).toBe(false);
  });

  test('validates complete graphs while preserving page identity and site facts', () => {
    const page = pageRecord();
    const site = { siteUrl: 'https://example.test', base: '', trailingSlash: 'never' };
    const envelope = {
      html: '<html></html>',
      page,
      site,
      graph: createGraph([{ '@type': 'WebPage', '@id': 'https://example.test/#webpage' }]),
      normalizedGraph: null,
      explicit: false,
    };
    const expected = { id: '/', pathname: '/', site };
    expect(isGraphEnvelope(envelope, expected)).toBe(true);
    expect(isGraphEnvelope({ ...envelope, site: { ...site, base: '/other' } }, expected)).toBe(false);
    expect(isGraphEnvelope({ ...envelope, graph: { version: 1, entries: [{ entity: {} }], conflicts: [] } }, expected)).toBe(false);
  });
});

test('page records admit encoded reserved route characters, not unsafe path forms or catalog claims', () => {
  const page = pageRecord();
  for (const pathname of ['/why%3Fnow%23yes', '/percent%25literal']) {
    expect(isPageRecord({ ...page, pathname, mdHref: `${pathname}.md` })).toBe(true);
    expect(isPageDescriptor({ pathname })).toBe(pathname === '/percent%25literal');
  }
  for (const pathname of ['/x%2Fy', '/%2e%2e/secret', '/%252e%252e/secret', '/why?now', '/why#now']) {
    expect(isPageRecord({ ...page, pathname, mdHref: `${pathname}.md` })).toBe(false);
  }
});

test('artifact representations need a string body and a content type of 1 to 200 characters with a slash and no control character', () => {
  expect(isRepresentation({ body: '', contentType: 'text/plain; charset=utf-8' })).toBe(true);
  expect(isRepresentation({ body: '', contentType: `a/${'x'.repeat(198)}` })).toBe(true);
  for (const contentType of ['', 'text', `a/${'x'.repeat(199)}`, 'text/plain\n', 'text/plain\u007f']) {
    expect(isRepresentation({ body: '', contentType })).toBe(false);
  }
  expect(isRepresentation({ body: 1, contentType: 'text/plain' })).toBe(false);
  expect(isRepresentation(null)).toBe(false);
});
