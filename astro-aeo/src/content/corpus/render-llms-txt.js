// @ts-check
import { pageMarkdown } from '../markdown/page-markdown.js';
import { matchPath } from '../../base/shared/match.js';
import { isPlainObject } from '../../base/shared/object.js';
import { isoDate } from '../markdown/markdown-doc.js';

/**
 * The page fields these renderers need. Deliberately narrower than the build's
 * page record: nothing here may depend on a filesystem path, because the same
 * functions run at request time where no build output exists.
 *
 * @typedef {object} LlmsPage
 * @property {string} pathname
 * @property {string} url
 * @property {string} mdHref
 * @property {string} title
 * @property {string} description
 * @property {string} markdown
 * @property {string[]} aeoTokens
 * @property {string | null} [locale]
 * @property {{ includeInLlms: boolean; includeInLlmsFull: boolean; generateMarkdown: boolean }} [directives]
 * @property {string | undefined} [lastModified]
 */

/**
 * The locale-relative spelling of a page pathname: a page grouped under a
 * locale whose pathname carries that locale's prefix is matched without it,
 * so configured section rules apply identically within every locale. Pages
 * without a matching prefix keep their full pathname.
 *
 * @param {LlmsPage} page
 * @returns {string}
 */
function localeRelativePathname(page) {
  if (typeof page.locale !== 'string' || page.locale === '') return page.pathname;
  // Match the raw spelling and the percent-encoded public spelling, because the
  // corpus planner encodes the locale when it builds the public directory. A
  // locale with non-ASCII or reserved characters reaches us either way.
  const candidates = new Set([`/${page.locale}`, `/${encodeURIComponent(page.locale)}`]);
  for (const prefix of candidates) {
    if (page.pathname === prefix || page.pathname.startsWith(`${prefix}/`)) {
      return page.pathname.slice(prefix.length) || '/';
    }
  }
  return page.pathname;
}

/**
 * Whether a page satisfies a `{ locale, path }` section match: every given key
 * must hold, and a match with no key never holds. `locale` compares exactly
 * with the page's locale (a list means any of them), so a page without a
 * locale never matches it. `path` is tested like a string rule, against the
 * locale-relative pathname. A key set to `undefined` counts as absent, as the
 * runtime configuration drops it.
 *
 * @param {LlmsPage} page
 * @param {string} relative the locale-relative pathname
 * @param {import('../../entries/index.js').SectionMatch} match
 * @returns {boolean}
 */
function matchesSectionObject(page, relative, match) {
  const { locale, path } = match;
  if (locale === undefined && path === undefined) return false;
  if (locale !== undefined) {
    const locales = Array.isArray(locale) ? locale : [locale];
    if (typeof page.locale !== 'string' || !locales.includes(page.locale)) return false;
  }
  return path === undefined || matchPath(relative, path);
}

/**
 * Assign a page to the first matching section rule, or the default section.
 * Path rules are evaluated against the locale-relative pathname.
 * @param {LlmsPage} page
 * @param {import('../../entries/index.js').SectionRule[]} sections
 * @param {string | false} defaultSection
 * @returns {string | null} section title, or null to drop the page
 */
export function sectionFor(page, sections, defaultSection) {
  const relative = localeRelativePathname(page);
  for (const rule of sections) {
    const { match } = rule;
    if (typeof match === 'function') {
      if (match(page)) return rule.title;
    } else if (isPlainObject(match)) {
      // Only an object literal (or a null-prototype object) is the `{ locale, path }`
      // form: a RegExp has its own prototype and goes to `matchPath` below.
      if (matchesSectionObject(page, relative, /** @type {import('../../entries/index.js').SectionMatch} */ (match))) return rule.title;
    } else if (match !== undefined && matchPath(relative, /** @type {string | string[] | RegExp} */ (match))) {
      return rule.title;
    }
  }
  return defaultSection === false ? null : defaultSection;
}

/**
 * Group pages into ordered sections (rule order first, then any default-section
 * pages). Sections with no pages are dropped.
 * @param {LlmsPage[]} pages
 * @param {import('../../entries/index.js').SectionRule[]} sections
 * @param {string | false} defaultSection
 * @returns {{ title: string; pages: LlmsPage[] }[]}
 */
export function groupSections(pages, sections, defaultSection) {
  /** @type {Map<string, LlmsPage[]>} */
  const buckets = new Map();
  const order = [];
  for (const rule of sections) {
    if (!buckets.has(rule.title)) {
      buckets.set(rule.title, []);
      order.push(rule.title);
    }
  }
  if (defaultSection !== false && !buckets.has(defaultSection)) {
    buckets.set(defaultSection, []);
    order.push(defaultSection);
  }

  for (const page of pages) {
    const title = sectionFor(page, sections, defaultSection);
    if (title === null) continue;
    const bucket = buckets.get(title) ?? [];
    bucket.push(page);
    buckets.set(title, bucket);
    if (!order.includes(title)) order.push(title);
  }

  return order.map((title) => ({ title, pages: buckets.get(title) ?? [] })).filter((s) => s.pages.length > 0);
}

/**
 * Whether a page should appear in llms.txt. Pages with `no-llms` are always
 * dropped. Pages that opt out of a `.md` companion (`no-dotmd`,
 * `generateMarkdown: false`, or global markdown disabled) are dropped unless
 * `corpus.index.includeHtmlOnly` is on. On-demand rendering does not opt a page
 * out: request-time middleware still serves `.md`, so the index may link it.
 * @param {{ aeoTokens: string[]; directives?: { includeInLlms: boolean; generateMarkdown: boolean }; rendering?: string }} p
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @returns {boolean}
 */
export function isLlmsEligible(p, config) {
  if (p.aeoTokens.includes('no-llms') || p.directives?.includeInLlms === false) return false;
  const companionOptOut = !config.markdown.enabled || p.aeoTokens.includes('no-dotmd') || p.directives?.generateMarkdown === false;
  if (companionOptOut && !config.corpus.index.includeHtmlOnly) return false;
  return true;
}

/**
 * The llms.txt link target for a page: its `.md` companion, or (for a page
 * without a companion listed via `includeHtmlOnly`) its HTML URL.
 * @param {{ aeoTokens: string[]; mdHref: string; url: string; directives?: { generateMarkdown: boolean }; rendering?: string }} p
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @returns {string}
 */
export function llmsEntryHref(p, config) {
  const companionOptOut = !config.markdown.enabled || p.aeoTokens.includes('no-dotmd') || p.directives?.generateMarkdown === false;
  return companionOptOut ? p.url : p.mdHref;
}

/**
 * Which pages llms-full.txt inlines. Extracted so build and request time cannot
 * apply different modes: the dev server used to ignore the setting entirely and
 * always emit every eligible page.
 * @param {LlmsPage[]} pages
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @returns {LlmsPage[]}
 */
export function selectFullTxtPages(pages, config) {
  const eligible = pages.filter((p) => !p.aeoTokens.includes('no-llms') && !p.aeoTokens.includes('no-llms-full') && p.directives?.includeInLlms !== false && p.directives?.includeInLlmsFull !== false);
  if (config.corpus.full.mode === 'first-page-only') return eligible.slice(0, 1);
  if (config.corpus.full.mode === 'index') {
    // The homepage of a locale family is its locale-relative root: the domain-
    // routed `/` spelling or the page carrying the locale prefix alone.
    return eligible.filter((p) => localeRelativePathname(p) === '/');
  }
  return eligible;
}

/**
 * @param {LlmsPage} p
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @returns {string}
 */
export function renderLlmsEntryLine(p, config) {
  let line = `- [${p.title}](${llmsEntryHref(p, config)})`;
  if (config.corpus.index.includeDescriptions && p.description) line += `: ${p.description}`;
  if (config.corpus.index.showLastModified && p.lastModified) {
    line += ` _(updated ${isoDate(p.lastModified)})_`;
  }
  return line;
}

/**
 * Render /llms.txt.
 * @param {LlmsPage[]} pages
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @param {{ name: string; description: string }} siteMeta
 * @param {{ note?: string }} [opts]  `note` is the dev-preview banner; the build passes none.
 * @returns {string}
 */
export function renderLlmsTxt(pages, config, siteMeta, opts = {}) {
  const eligible = pages.filter((p) => isLlmsEligible(p, config));
  const groups = groupSections(eligible, config.corpus.index.sections, config.corpus.index.defaultSection);

  const lines = [`# ${siteMeta.name}`, ''];
  if (siteMeta.description) lines.push(`> ${siteMeta.description}`, '');
  if (opts.note) lines.push(opts.note, '');

  for (const group of groups) {
    lines.push(`## ${group.title}`, '');
    for (const p of group.pages) lines.push(renderLlmsEntryLine(p, config));
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Render /llms-full.txt (concatenated page content).
 * @param {LlmsPage[]} pages
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @param {{ name: string; description: string }} siteMeta
 * @param {{ note?: string }} [opts]
 * @returns {string}
 */
export function renderLlmsFullTxt(pages, config, siteMeta, opts = {}) {
  const selected = selectFullTxtPages(pages, config);

  const lines = [`# ${siteMeta.name}`, ''];
  if (siteMeta.description) lines.push(`> ${siteMeta.description}`, '');
  if (opts.note) lines.push(opts.note, '');
  lines.push('---', '');

  for (const p of selected) {
    lines.push(`# ${p.title}`, '');
    lines.push(`URL: ${p.url}`);
    if (p.description) lines.push(`Description: ${p.description}`);
    lines.push('');
    lines.push(pageMarkdown(p));
    lines.push('', '---', '');
  }

  return lines.join('\n');
}
