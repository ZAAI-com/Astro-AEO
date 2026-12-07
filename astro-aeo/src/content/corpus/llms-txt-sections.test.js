import { test, expect, describe } from 'vitest';
import { sectionFor, groupSections, isLlmsEligible, llmsEntryHref } from './render-llms-txt.js';
import { resolveConfig } from '../../engine/config/config.js';

/** @param {string} pathname @param {Partial<any>} [extra] */
function page(pathname, extra = {}) {
  const mdHref = pathname === '/' ? '/index.md' : `${pathname}.md`;
  return { pathname, url: `https://x${pathname}`, mdHref, title: pathname, description: '', markdown: '', aeoTokens: [], ...extra };
}

describe('sectionFor', () => {
  const sections = [
    { title: 'Home', match: '/' },
    { title: 'Blog', match: '/blog/**' },
    { title: 'Posts', match: /^\/\d{4}\/[^/]+$/ },
  ];

  test('first match wins in rule order', () => {
    expect(sectionFor(page('/'), sections, 'Pages')).toBe('Home');
    expect(sectionFor(page('/blog/x'), sections, 'Pages')).toBe('Blog');
    expect(sectionFor(page('/2026/x'), sections, 'Pages')).toBe('Posts');
  });

  test('falls back to defaultSection', () => {
    expect(sectionFor(page('/about'), sections, 'Pages')).toBe('Pages');
  });

  test('defaultSection false drops the page', () => {
    expect(sectionFor(page('/about'), sections, false)).toBe(null);
  });

  test('predicate matcher', () => {
    const rules = [{ title: 'Products', match: (p) => /^\/[a-z0-9-]+$/.test(p.pathname) && p.pathname !== '/about' }];
    expect(sectionFor(page('/widgets'), rules, 'Pages')).toBe('Products');
    expect(sectionFor(page('/about'), rules, 'Pages')).toBe('Pages');
  });
});

describe('sectionFor with a { locale, path } match', () => {
  const at = (pathname, locale) => page(pathname, locale === undefined ? {} : { locale });

  test('locale only matches the page locale exactly', () => {
    const rules = [{ title: 'English', match: { locale: 'en' } }];
    expect(sectionFor(at('/about', 'en'), rules, 'Pages')).toBe('English');
    expect(sectionFor(at('/en-gb/about', 'en-GB'), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/fr/about', 'fr'), rules, 'Pages')).toBe('Pages');
  });

  test('a locale list matches any of its locales', () => {
    const rules = [{ title: 'Romance', match: { locale: ['fr', 'es'] } }];
    expect(sectionFor(at('/fr/x', 'fr'), rules, 'Pages')).toBe('Romance');
    expect(sectionFor(at('/es/x', 'es'), rules, 'Pages')).toBe('Romance');
    expect(sectionFor(at('/de/x', 'de'), rules, 'Pages')).toBe('Pages');
  });

  test('a null or absent page locale never matches a locale', () => {
    const rules = [{ title: 'English', match: { locale: 'en' } }];
    expect(sectionFor(at('/about', null), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/about'), rules, 'Pages')).toBe('Pages');
  });

  test('path only behaves like the string form, globs and lists included', () => {
    const rules = [
      { title: 'Blog', match: { path: '/blog/**' } },
      { title: 'Legal', match: { path: ['/terms', '/privacy'] } },
    ];
    expect(sectionFor(at('/blog'), rules, 'Pages')).toBe('Blog');
    expect(sectionFor(at('/blog/post'), rules, 'Pages')).toBe('Blog');
    expect(sectionFor(at('/privacy'), rules, 'Pages')).toBe('Legal');
    expect(sectionFor(at('/about'), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/blog/post', null), rules, 'Pages')).toBe('Blog');
  });

  test('locale and path must both hold, with path tested against the locale-relative pathname', () => {
    const rules = [{ title: 'French blog', match: { locale: 'fr', path: '/blog/**' } }];
    expect(sectionFor(at('/fr/blog/x', 'fr'), rules, 'Pages')).toBe('French blog');
    expect(sectionFor(at('/fr/about', 'fr'), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/blog/x', 'en'), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/de/blog/x', 'de'), rules, 'Pages')).toBe('Pages');
  });

  test('list forms combine: any listed locale and any listed glob', () => {
    const rules = [{ title: 'Docs', match: { locale: ['fr', 'de'], path: ['/docs/**', '/guides/**'] } }];
    expect(sectionFor(at('/de/guides/start', 'de'), rules, 'Pages')).toBe('Docs');
    expect(sectionFor(at('/fr/docs', 'fr'), rules, 'Pages')).toBe('Docs');
    expect(sectionFor(at('/en/docs', 'en'), rules, 'Pages')).toBe('Pages');
    expect(sectionFor(at('/fr/blog', 'fr'), rules, 'Pages')).toBe('Pages');
  });

  test('a match with no key, or only undefined keys, never matches', () => {
    expect(sectionFor(at('/x', 'en'), [{ title: 'None', match: /** @type {any} */ ({}) }], 'Pages')).toBe('Pages');
    expect(sectionFor(at('/x', 'en'), [{ title: 'None', match: { locale: undefined, path: undefined } }], 'Pages')).toBe('Pages');
    expect(sectionFor(at('/x', 'en'), [{ title: 'English', match: { locale: 'en', path: undefined } }], 'Pages')).toBe('English');
  });

  test('a RegExp is still a pathname pattern, never the object form', () => {
    const rules = [{ title: 'Posts', match: /^\/\d{4}\// }];
    expect(sectionFor(at('/2026/x', 'en'), rules, 'Pages')).toBe('Posts');
    expect(sectionFor(at('/en/2026/x', 'en'), rules, 'Pages')).toBe('Posts');
    expect(sectionFor(at('/about', 'en'), rules, 'Pages')).toBe('Pages');
  });

  test('first match wins across mixed forms', () => {
    const rules = [
      { title: 'Home', match: '/' },
      { title: 'French blog', match: { locale: 'fr', path: '/blog/**' } },
      { title: 'Blog', match: ['/blog/**'] },
      { title: 'Posts', match: /^\/\d{4}\// },
      { title: 'English', match: { locale: 'en' } },
      { title: 'Fn', match: () => true },
    ];
    expect(sectionFor(at('/fr', 'fr'), rules, 'Pages')).toBe('Home');
    expect(sectionFor(at('/fr/blog/a', 'fr'), rules, 'Pages')).toBe('French blog');
    expect(sectionFor(at('/en/blog/a', 'en'), rules, 'Pages')).toBe('Blog');
    expect(sectionFor(at('/2026/a', 'en'), rules, 'Pages')).toBe('Posts');
    expect(sectionFor(at('/en/about', 'en'), rules, 'Pages')).toBe('English');
    expect(sectionFor(at('/fr/about', 'fr'), rules, 'Pages')).toBe('Fn');
  });
});

describe('groupSections', () => {
  const sections = [
    { title: 'Home', match: '/' },
    { title: 'Blog', match: '/blog/**' },
  ];

  test('emits in rule order and drops empty sections', () => {
    const groups = groupSections([page('/'), page('/blog/a'), page('/blog/b')], sections, 'Pages');
    expect(groups.map((g) => g.title)).toEqual(['Home', 'Blog']);
    expect(groups[1].pages.length).toBe(2);
  });

  test('default section appears last when populated', () => {
    const groups = groupSections([page('/'), page('/about'), page('/contact')], sections, 'Pages');
    expect(groups.map((g) => g.title)).toEqual(['Home', 'Pages']);
    expect(groups[1].pages.map((p) => p.pathname)).toEqual(['/about', '/contact']);
  });

  test('preserves page order within a section', () => {
    const groups = groupSections([page('/blog/z'), page('/blog/a')], sections, 'Pages');
    expect(groups[0].pages.map((p) => p.pathname)).toEqual(['/blog/z', '/blog/a']);
  });
});

describe('isLlmsEligible / llmsEntryHref', () => {
  const base = resolveConfig({});
  const withNoDotmd = resolveConfig({ corpus: { index: { includeHtmlOnly: true } } });

  test('no-llms pages are never eligible', () => {
    expect(isLlmsEligible(page('/x', { aeoTokens: ['no-llms'] }), base)).toBe(false);
  });

  test('no-dotmd pages are dropped by default', () => {
    expect(isLlmsEligible(page('/x', { aeoTokens: ['no-dotmd'] }), base)).toBe(false);
  });

  test('no-dotmd pages are kept and link to HTML when includeNoDotmd is on', () => {
    const p = page('/x', { aeoTokens: ['no-dotmd'] });
    expect(isLlmsEligible(p, withNoDotmd)).toBe(true);
    expect(llmsEntryHref(p, withNoDotmd)).toBe(p.url);
  });

  test('normal pages are eligible and link to their .md companion', () => {
    const p = page('/x');
    expect(isLlmsEligible(p, base)).toBe(true);
    expect(llmsEntryHref(p, base)).toBe(p.mdHref);
  });
});
