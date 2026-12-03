// @ts-check
// The stages of one corpus plan attempt, in the order `planUnversionedCorpus`
// calls them. Each takes the plan scope and the attempt's run; the order of
// their `addText` and `count` calls is the order of the artifacts and of the
// token counts, so callers must keep it.
import { isRagEligible, planRagRecords, serializeRagRecords } from './rag/rag-records.js';
import { pageMarkdown } from '../markdown/page-markdown.js';
import { chunkTopology, corpusPathname } from './corpus-topology.js';
import { allocateSmallCorpus, planSectionChunks } from './corpus-plan.js';
import { chunkPathname, resolveSectionSlugs } from './corpus-blocks.js';
import { corpusPageIdentity } from '../page/page-identity.js';
import { renderMarkdownDocument } from '../markdown/markdown-doc.js';
import {
  renderGroupedLlmsFullTxt,
  renderGroupedLlmsTxt,
  renderLanguageDirectory,
} from './render-corpus.js';
import {
  groupSections,
  renderLlmsFullTxt,
  renderLlmsTxt,
  selectFullTxtPages,
} from './render-llms-txt.js';
import {
  addPlannerDiagnostics,
  fullSections,
  localeOriginHref,
  pageId,
  planPage,
  planSections,
} from './plan-helpers.js';

/** @typedef {import('./plan-text.js').CorpusScope} CorpusScope */
/** @typedef {import('./plan-text.js').PlanRun} PlanRun */
/** @typedef {import('./plan-text.js').PlanDiagnostics} PlanDiagnostics */

/**
 * The index and full families: the legacy root or global pair, one pair per
 * locale, the language directory, and the grouped full file of `both` mode.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 */
export async function planIndexAndFull(scope, run) {
  const { input, origin, mode, allLocales, locales, oneLocale, legacyRoot, localeFamilies } = scope;
  const { addText } = run;
  if (legacyRoot) {
    const locale = locales[0];
    const pages = locale?.pages ?? [];
    if (input.config.corpus.index.enabled) {
      await addText('/llms.txt', 'index', locale?.locale ?? null, null, null, () =>
        renderLlmsTxt(pages, input.config, input.siteMeta, { note: input.note }),
      );
    }
    if (input.config.corpus.full.enabled) {
      const selected = selectFullTxtPages(pages, input.config);
      await addText(
        '/llms-full.txt',
        'full',
        locale?.locale ?? null,
        null,
        null,
        () => renderLlmsFullTxt(pages, input.config, input.siteMeta, { note: input.note }),
        null,
        selected.map(pageId),
      );
    }
  } else if (mode === 'global') {
    const grouped = locales.map((locale) => ({
      language: locale.language ?? 'und',
      pages: locale.pages,
    }));
    if (input.config.corpus.index.enabled) {
      await addText('/llms.txt', 'index', null, null, null, () =>
        renderGroupedLlmsTxt(grouped, input.config, input.siteMeta, { note: input.note }),
      );
    }
    if (input.config.corpus.full.enabled) {
      await addText(
        '/llms-full.txt',
        'full',
        null,
        null,
        null,
        () => renderGroupedLlmsFullTxt(grouped, input.config, input.siteMeta, { note: input.note }),
        null,
        grouped.flatMap((locale) => selectFullTxtPages(locale.pages, input.config).map(pageId)),
      );
    }
  }

  if (localeFamilies) {
    for (const locale of locales) {
      const prefix = `/${encodeURIComponent(/** @type {string} */ (locale.locale))}`;
      if (input.config.corpus.index.enabled) {
        await addText(`${prefix}/llms.txt`, 'index', locale.locale, null, null, () =>
          renderLlmsTxt(locale.pages, input.config, input.siteMeta, { note: input.note }),
        );
      }
      if (input.config.corpus.full.enabled) {
        const selected = selectFullTxtPages(locale.pages, input.config);
        await addText(
          `${prefix}/llms-full.txt`,
          'full',
          locale.locale,
          null,
          null,
          () => renderLlmsFullTxt(locale.pages, input.config, input.siteMeta, { note: input.note }),
          null,
          selected.map(pageId),
        );
      }
    }
  }

  if (((mode === 'auto' && !oneLocale) || mode === 'both') && input.config.corpus.index.enabled) {
    await addText('/llms.txt', 'index', null, null, null, () =>
      renderLanguageDirectory(
        input.siteMeta,
        allLocales.map((locale) => ({
          language: locale.language ?? 'und',
          href: localeOriginHref(
            locale,
            origin,
            input.base,
            corpusPathname(
              `/${encodeURIComponent(/** @type {string} */ (locale.locale))}/llms.txt`,
              { locale: locale.locale, ...input.artifactVersion },
            ),
          ),
        })),
        { note: input.note },
      ),
    );
  }
  if (mode === 'both' && input.config.corpus.full.enabled) {
    const grouped = locales.map((locale) => ({
      language: locale.language ?? 'und',
      pages: locale.pages,
    }));
    await addText(
      '/llms-full.txt',
      'full',
      null,
      null,
      null,
      () => renderGroupedLlmsFullTxt(grouped, input.config, input.siteMeta, { note: input.note }),
      null,
      grouped.flatMap((locale) => selectFullTxtPages(locale.pages, input.config).map(pageId)),
    );
  }
}

/**
 * The small corpus: root or global, then per locale, then the grouped file of `both` mode.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 * @param {PlanDiagnostics} diagnostics
 */
export async function planSmall(scope, run, diagnostics) {
  const { input, mode, locales, legacyRoot, localeFamilies } = scope;
  const { addText, count } = run;
  if (input.config.corpus.small.enabled) {
    if (legacyRoot || mode === 'global') {
      const small = await allocateSmallCorpus({
        siteMeta: input.siteMeta,
        locales: locales.map((locale) => ({
          locale: locale.locale,
          language: locale.language,
          sections: planSections(fullSections(locale.pages, input.config)),
        })),
        groupLanguages: !legacyRoot && locales.length > 1,
        note: input.note,
        maxTokens: input.config.corpus.small.maxTokens,
        count,
      });
      addPlannerDiagnostics(diagnostics, small.diagnostics);
      await addText(
        '/llms-small.txt',
        'small',
        legacyRoot ? (locales[0]?.locale ?? null) : null,
        null,
        null,
        small.text,
        null,
        small.pages.map((page) => page.id),
      );
    }
    if (localeFamilies) {
      for (const locale of locales) {
        const small = await allocateSmallCorpus({
          siteMeta: input.siteMeta,
          locales: [
            {
              locale: locale.locale,
              language: locale.language,
              sections: planSections(fullSections(locale.pages, input.config)),
            },
          ],
          groupLanguages: false,
          note: input.note,
          maxTokens: input.config.corpus.small.maxTokens,
          count,
        });
        addPlannerDiagnostics(diagnostics, small.diagnostics, locale.locale);
        await addText(
          `/${encodeURIComponent(/** @type {string} */ (locale.locale))}/llms-small.txt`,
          'small',
          locale.locale,
          null,
          null,
          small.text,
          null,
          small.pages.map((page) => page.id),
        );
      }
    }
    if (mode === 'both') {
      const small = await allocateSmallCorpus({
        siteMeta: input.siteMeta,
        locales: locales.map((locale) => ({
          locale: locale.locale,
          language: locale.language,
          sections: planSections(fullSections(locale.pages, input.config)),
        })),
        groupLanguages: true,
        note: input.note,
        maxTokens: input.config.corpus.small.maxTokens,
        count,
      });
      addPlannerDiagnostics(diagnostics, small.diagnostics);
      await addText(
        '/llms-small.txt',
        'small',
        null,
        null,
        null,
        small.text,
        null,
        small.pages.map((page) => page.id),
      );
    }
  }
}

/**
 * Section chunks, per locale and section.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 * @param {PlanDiagnostics} diagnostics
 */
export async function planChunks(scope, run, diagnostics) {
  const { input, mode, locales, topologyLocaleCount } = scope;
  const { addText, count, tokenizer } = run;
  if (input.config.corpus.chunks.enabled) {
    for (const locale of locales) {
      const sections = fullSections(locale.pages, input.config);
      const slugs = await resolveSectionSlugs(sections.map((section) => section.title));
      for (let index = 0; index < sections.length; index++) {
        const section = sections[index];
        const chunkInput = {
          pages: section.pages.map(planPage),
          maxTokens: input.config.corpus.chunks.maxTokensPerFile,
          count,
        };
        const produce = () => planSectionChunks(chunkInput);
        const result = input.cachedChunks
          ? await input.cachedChunks(
              {
                pages: chunkInput.pages,
                maxTokens: chunkInput.maxTokens,
                tokenizer,
                options: input.tokenizerOptions,
              },
              produce,
            )
          : await produce();
        addPlannerDiagnostics(diagnostics, result.diagnostics, locale.locale, section.title);
        const topology = chunkTopology(mode, topologyLocaleCount);
        for (const chunk of result.chunks) {
          await addText(
            chunkPathname({
              locale: topology.root ? null : locale.locale,
              sectionSlug: slugs[index],
              part: chunk.part,
            }),
            'chunk',
            locale.locale,
            section.title,
            chunk.part,
            chunk.text,
            null,
            chunk.pageIds,
          );
        }
      }
    }
  }
}

/**
 * Byte-copy aliases of `both` mode, appended after every planned family.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 */
export function addLocaleAliases(scope, run) {
  const { mode, locales } = scope;
  const { artifacts } = run;
  if (mode === 'both') {
    for (const locale of locales) {
      const segment = encodeURIComponent(/** @type {string} */ (locale.locale));
      for (const family of /** @type {const} */ ([
        ['index', 'llms', 'llms.txt'],
        ['full', 'llms-full', 'llms-full.txt'],
        ['small', 'llms-small', 'llms-small.txt'],
      ])) {
        const source = artifacts.find(
          (artifact) =>
            artifact.pathname === `/${segment}/${family[2]}` && artifact.kind === family[0],
        );
        if (!source) continue;
        artifacts.push({
          ...source,
          pathname: `/${family[1]}-${segment}.txt`,
          kind: 'alias',
          sourcePathname: source.pathname,
        });
      }
    }
  }
}

/**
 * Token counts of the published companions, which the manifest page records read.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 */
export async function countCompanionTokens(scope, run) {
  const { input, participatingPages, hasCompanion } = scope;
  const { count } = run;
  /** @type {Map<string, number>} */
  const pageTokenCounts = new Map();
  for (const page of participatingPages) {
    if (!hasCompanion(page)) continue;
    const published = renderMarkdownDocument(page, input.config);
    // Keyed by locale as well: two locales may share a page id on one
    // origin and each owns its companion token count.
    pageTokenCounts.set(
      `${corpusPageIdentity(page)}\0${page.locale ?? ''}`,
      await count(published),
    );
  }
  return pageTokenCounts;
}

/**
 * RAG records, and their published JSONL files when `publish` is on.
 * @param {CorpusScope} scope
 * @param {PlanRun} run
 * @param {PlanDiagnostics} diagnostics
 */
export async function planRagFamily(scope, run, diagnostics) {
  const { input, mode, locales, participatingPages, topologyLocaleCount } = scope;
  const { addText, count, tokenizer } = run;
  /** @type {any[]} */
  const ragPages = input.config.corpus.rag.enabled
    ? groupSections(
        participatingPages.filter(isRagEligible),
        input.config.corpus.index.sections,
        input.config.corpus.index.defaultSection,
      ).flatMap((section) => section.pages.map((page) => ({ ...page, section: section.title })))
    : [];
  const produceRag = () =>
    planRagRecords(ragPages, { maxTokens: input.config.corpus.rag.maxTokens, tokenizer, count });
  const rag = !input.config.corpus.rag.enabled
    ? undefined
    : input.cachedRag
      ? await input.cachedRag(
          {
            maxTokens: input.config.corpus.rag.maxTokens,
            tokenizer,
            options: input.tokenizerOptions,
            pages: ragPages.map((page) => ({
              pathname: page.pathname,
              canonicalUrl: page.canonicalUrl ?? page.url,
              locale: page.locale,
              language: page.language,
              version: page.version,
              versionGroup: page.versionGroup,
              title: page.title,
              section: page.section,
              markdown: pageMarkdown(page),
            })),
          },
          produceRag,
        )
      : await produceRag();
  if (rag) {
    diagnostics.push(...rag.diagnostics);
    if (input.config.corpus.rag.publish) {
      const addRag = async (
        /** @type {string} */ pathname,
        /** @type {string|null} */ locale,
        /** @type {import('../index.js').RagRecordV1[]} */ records,
      ) => addText(pathname, 'rag', locale, null, null, serializeRagRecords(records));
      if (mode === 'global' || mode === 'both' || (mode === 'auto' && topologyLocaleCount <= 1))
        await addRag(
          '/llms/rag.jsonl',
          topologyLocaleCount <= 1 ? (locales[0]?.locale ?? null) : null,
          rag.records,
        );
      if (mode === 'locale' || mode === 'both' || (mode === 'auto' && topologyLocaleCount > 1))
        for (const locale of locales)
          await addRag(
            `/${encodeURIComponent(/** @type {string} */ (locale.locale))}/llms/rag.jsonl`,
            locale.locale,
            rag.records.filter((record) => record.metadata.locale === locale.locale),
          );
    }
  }
  return rag;
}
