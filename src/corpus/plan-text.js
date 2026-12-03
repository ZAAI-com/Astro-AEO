// @ts-check
// The text adder of one corpus plan attempt, and the two objects every stage of
// `planUnversionedCorpus` receives: the plan scope and the per-attempt run.
import { pageMarkdown } from '../markdown/page-markdown.js';
import { normalizePublishedText } from './corpus-tokenizer.js';
import { pageId } from './plan-helpers.js';

/** @typedef {import('./corpus-artifacts.js').CorpusTextArtifact} CorpusTextArtifact */
/** @typedef {Parameters<typeof import('./corpus-artifacts.js').planCorpusArtifacts>[0]} CorpusPlanInput */
/** @typedef {Array<{ code: string; severity: 'info'|'warning'|'error'; message: string; pathname?: string; details?: unknown }>} PlanDiagnostics */
/** @typedef {ReturnType<typeof import('./plan-helpers.js').localeGroups>} LocaleGroups */
/** @typedef {{ name: string; version: string; approximate: boolean }} TokenizerIdentity */

/**
 * Facts of one unversioned plan, derived once before the tokenizer transaction
 * and shared by every attempt. Never mutated.
 * @typedef {Readonly<{
 *   input: CorpusPlanInput;
 *   origin: string;
 *   mode: CorpusPlanInput['config']['i18n']['indexes'];
 *   allLocales: LocaleGroups;
 *   locales: LocaleGroups;
 *   participatingPages: any[];
 *   topologyLocaleCount: number;
 *   oneLocale: boolean;
 *   legacyRoot: boolean;
 *   localeFamilies: boolean;
 *   hasCompanion: (page: any) => boolean;
 * }>} CorpusScope
 */

/**
 * One attempt of the tokenizer transaction. A restart builds a new run.
 * @typedef {{
 *   artifacts: CorpusTextArtifact[];
 *   tokenizer: TokenizerIdentity;
 *   count: (text: string) => Promise<number>;
 *   addText: ReturnType<typeof createTextAdder>;
 * }} PlanRun
 */

/**
 * Create the `addText` of one attempt: cache identity, text normalization,
 * token count and push onto `artifacts`, in that order.
 * @param {CorpusScope} scope
 * @param {CorpusTextArtifact[]} artifacts
 * @param {(text: string) => Promise<number>} count
 */
export function createTextAdder(scope, artifacts, count) {
  const { input, origin, mode, allLocales, locales, participatingPages, topologyLocaleCount } =
    scope;
  /**
   * @param {string} pathname
   * @param {CorpusTextArtifact['kind']} kind
   * @param {string|null} locale
   * @param {string|null} section
   * @param {number|null} part
   * @param {string | (() => string)} contents
   * @param {string|null} [sourcePathname]
   * @param {string[]} [pageIds]
   */
  const addText = async (
    pathname,
    kind,
    locale,
    section,
    part,
    contents,
    sourcePathname = null,
    pageIds,
  ) => {
    const produce = typeof contents === 'function' ? contents : () => contents;
    let text;
    if (typeof contents === 'function' && input.cachedText) {
      const directory =
        (mode === 'both' || (mode === 'auto' && topologyLocaleCount > 1)) &&
        pathname === '/llms.txt';
      const relevantPages = directory
        ? []
        : locale === null
          ? participatingPages
          : (locales.find((group) => group.locale === locale)?.pages ?? []);
      const identity = {
        pathname,
        kind,
        locale,
        section,
        part,
        origin,
        base: input.base,
        siteMeta: input.siteMeta,
        note: input.note,
        artifactVersion: input.artifactVersion,
        ...(locale === null && !directory
          ? {
              localeOrder: locales.map((group) => ({
                locale: group.locale,
                language: group.language,
                pageIds: group.pages.map(pageId),
              })),
            }
          : {}),
        family: directory
          ? undefined
          : kind === 'index'
            ? input.config.corpus.index
            : { mode: input.config.corpus.full.mode },
        markdown:
          kind === 'index' && !directory ? { enabled: input.config.markdown.enabled } : undefined,
        pages: relevantPages.map((page) => ({
          pathname: page.pathname,
          url: page.url,
          canonicalUrl: page.canonicalUrl,
          mdHref: page.mdHref,
          locale: page.locale,
          language: page.language,
          title: page.title,
          description: page.description,
          directives: page.directives,
          aeoTokens: page.aeoTokens,
          rendering: page.rendering,
          ...(kind === 'index' ? {} : { markdown: pageMarkdown(page) }),
          ...(kind === 'index' && input.config.corpus.index.showLastModified
            ? { lastModified: page.lastModified }
            : {}),
        })),
        ...(directory
          ? {
              directory: allLocales.map((group) => ({
                locale: group.locale,
                language: group.language,
                origin: group.origin,
                origins: [...new Set(group.pages.map((page) => page.origin))].sort(),
              })),
            }
          : {}),
      };
      text = await input.cachedText(identity, produce);
    } else text = produce();
    const normalized = normalizePublishedText(text);
    artifacts.push({
      pathname,
      kind,
      locale,
      section,
      part,
      tokenCount: await count(normalized),
      contents: normalized,
      sourcePathname,
      ...(pageIds ? { pageIds } : {}),
    });
  };
  return addText;
}
