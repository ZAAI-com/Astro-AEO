// @ts-check
// Helpers of the corpus planner (`corpus-artifacts.js`): locale groups, section and page
// shapes, canonical artifact selection and planner diagnostics. `versions/version-corpus.js`
// reads `localeGroups` from here rather than from the planner it is called by.
import { isRagEligible } from './rag/rag-records.js';
import { pageMarkdown } from '../markdown/page-markdown.js';
import { normalizeOrigin } from '../../base/shared/locale.js';
import { groupSections, isLlmsEligible, selectFullTxtPages } from './render-llms-txt.js';
import { compareCodeUnits } from '../../base/shared/compare.js';
import { withBase } from '../../base/shared/base-path.js';

/** @typedef {import('./corpus-artifacts.js').CorpusTextArtifact} CorpusTextArtifact */

/** @param {any[]} pages @param {import('../../base/shared/locale.js').LocaleSnapshot | undefined} i18n @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config */
export function localeGroups(pages, i18n, config) {
  /** @type {Map<string, { locale: string|null; language: string|null; origin?: string; pages: any[] }>} */
  const groups = new Map();
  for (const page of pages) {
    if (!participatesInCorpus(page, config)) continue;
    const locale = page.locale ?? null;
    const key = locale ?? '\0legacy';
    /** @type {{ locale: string|null; language: string|null; origin?: string; pages: any[] }} */
    const group = groups.get(key) ?? {
      locale,
      language: page.language ?? null,
      ...(page.origin ? { origin: page.origin } : {}),
      pages: [],
    };
    group.pages.push(page);
    groups.set(key, group);
  }
  const configured = new Map((i18n?.locales ?? []).map((locale, index) => [locale.locale, index]));
  const ordered = [...groups.values()].sort((left, right) => {
    const leftOrder = configured.get(/** @type {string} */ (left.locale)) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = configured.get(/** @type {string} */ (right.locale)) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || compareCodeUnits(left.locale ?? '', right.locale ?? '');
  });
  const preserveLegacyOrder = ordered.length <= 1 && (i18n?.locales.length ?? 0) === 0;
  return ordered.map((group) => ({
    ...group,
    pages: preserveLegacyOrder ? [...group.pages] : [...group.pages].sort(comparePages),
  }));
}

/** @param {any} page @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config */
function participatesInCorpus(page, config) {
  if (config.corpus.rag.enabled && isRagEligible(page)) return true;
  if (config.corpus.index.enabled && isLlmsEligible(page, config)) return true;
  return (config.corpus.full.enabled || config.corpus.small.enabled || config.corpus.chunks.enabled) && selectFullTxtPages([page], config).length > 0;
}

/** @param {any[]} pages @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config */
export function manifestSections(pages, config) {
  return /** @type {{ title: string; pages: any[] }[]} */ (
    groupSections(
      pages.filter((page) => participatesInCorpus(page, config)),
      config.corpus.index.sections,
      config.corpus.index.defaultSection,
    )
  );
}

/** @param {any[]} pages @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config */
export function fullSections(pages, config) {
  return /** @type {{ title: string; pages: any[] }[]} */ (groupSections(selectFullTxtPages(pages, config), config.corpus.index.sections, config.corpus.index.defaultSection));
}

/** @param {{ title: string; pages: any[] }[]} sections */
export function planSections(sections) {
  return sections.map((section) => ({
    title: section.title,
    pages: section.pages.map(planPage),
  }));
}

/** @param {any} page */
export function planPage(page) {
  return {
    id: page.id,
    title: page.title,
    canonicalUrl: page.canonicalUrl ?? page.url,
    description: page.description,
    markdown: pageMarkdown(page),
  };
}

/** @param {any} left @param {any} right */
function comparePages(left, right) {
  return compareCodeUnits(left.canonicalUrl ?? left.url, right.canonicalUrl ?? right.url) || compareCodeUnits(left.id, right.id);
}

/** @param {{ locale: string|null; origin?: string }} locale @param {string} currentOrigin @param {string} base @param {string} pathname */
export function localeOriginHref(locale, currentOrigin, base, pathname) {
  const deployed = withBase(pathname, base);
  return locale.origin && normalizeOrigin(locale.origin) !== currentOrigin ? new URL(deployed, locale.origin).href : deployed;
}

/** @param {string|null} locale @param {CorpusTextArtifact[]} artifacts @param {string} mode @param {number} locales */
export function selectCanonicalArtifact(locale, artifacts, mode, locales) {
  const direct = artifacts.filter((artifact) => artifact.kind !== 'alias' && artifact.locale === locale);
  const shared = mode === 'global' && locales > 1 ? artifacts.filter((artifact) => artifact.kind !== 'alias' && artifact.locale === null) : [];
  return [...direct, ...shared].sort((left, right) => kindOrder(left.kind) - kindOrder(right.kind) || (left.part ?? 0) - (right.part ?? 0) || compareCodeUnits(left.pathname, right.pathname))[0];
}

/**
 * Planner outcomes that are the configured budget working as intended, not a defect. A small
 * corpus is built from each page's leading blocks, so cutting the rest of a page is its contract.
 * Losing a page's first block, its wrapper, or the preamble still means content the corpus was
 * meant to carry is missing, so those stay warnings.
 */
const PLANNER_INFO_CODES = new Set(['small-corpus-truncated']);

/** @param {CorpusTextArtifact['kind']} kind */
function kindOrder(kind) {
  return { index: 0, full: 1, small: 2, chunk: 3, alias: 4, rag: 5 }[kind];
}

/** @param {Array<{ code: string; severity: 'info'|'warning'|'error'; message: string; pathname?: string; details?: unknown }>} target @param {any[]} source @param {string|null} [locale] @param {string} [section] */
export function addPlannerDiagnostics(target, source, locale, section) {
  for (const item of source) {
    target.push({
      code: item.code,
      severity: PLANNER_INFO_CODES.has(item.code) ? 'info' : 'warning',
      message: item.message,
      ...(item.pageId ? { pathname: item.pageId } : {}),
      ...(locale !== undefined || section ? { details: { locale: locale ?? null, section: section ?? item.section ?? null } } : {}),
    });
  }
}

/** @param {string} code @param {'warning'|'error'} severity @param {string} message */
export function finding(code, severity, message) {
  return { code, severity, message };
}

/**
 * The one diagnostic for public RAG files left out of a plan because no page in
 * their scope yields a record. `pathnames` are app-relative like every plan path;
 * a versioned plan merges the findings of its versions into one.
 * @param {readonly string[]} pathnames
 */
export function ragNoEligiblePagesFinding(pathnames) {
  const files = pathnames.length === 1 ? '1 public RAG file was' : `${pathnames.length} public RAG files were`;
  const held = pathnames.length === 1 ? 'it would hold' : 'each would hold';
  return {
    code: 'rag-no-eligible-pages',
    severity: /** @type {const} */ ('info'),
    message: `${files} not published because ${held} no record: no page in its scope is eligible (noindex, no-llms, no-llms-full or excluded from the corpus), or a rag:record hook dropped every record.`,
    details: { pathnames: [...pathnames] },
  };
}

/**
 * Whether any page passes the page-level corpus checks: not excluded from the corpus, not
 * `noindex` and not opted out with `no-llms` or `no-llms-full` (tokens or directives). It does
 * not read the configuration, so a page that only the enabled families leave out still counts:
 * a manifest without a canonical artifact for it is a misconfiguration, not an empty scope.
 * `plan-manifest.js` asks only when no enabled family lists a page of the scope.
 * @param {readonly any[]} pages
 */
export function hasCorpusEligiblePage(pages) {
  return pages.some((page) => isRagEligible(page));
}

/**
 * The one diagnostic for corpus manifests left out because no page in their scope is eligible
 * (`hasCorpusEligiblePage`), or because a `rag:record` hook dropped every record of a RAG file
 * the host manifest needs as a canonical artifact; the archive manifests of versions are cut
 * from the host manifest and go with it. `pathnames` are app-relative manifest paths; a
 * versioned plan merges the findings of its versions into one.
 * @param {readonly string[]} pathnames
 */
export function manifestNoEligiblePagesFinding(pathnames) {
  const files = pathnames.length === 1 ? '1 corpus manifest was' : `${pathnames.length} corpus manifests were`;
  const scope = pathnames.length === 1 ? 'its scope' : 'their scope';
  return {
    code: 'corpus-manifest-no-eligible-pages',
    severity: /** @type {const} */ ('info'),
    message: `${files} not written because no page in ${scope} is eligible for the corpus (noindex, no-llms, no-llms-full or excluded from the corpus), or because a rag:record hook dropped every record of a RAG file that the host manifest needs as a canonical artifact (archive manifests of versions are cut from it).`,
    details: { pathnames: [...pathnames] },
  };
}

/** @param {any} page */
export function pageId(page) {
  return page.id;
}
