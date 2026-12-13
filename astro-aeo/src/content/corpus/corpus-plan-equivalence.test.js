import { describe, expect, test } from 'vitest';
import { planSectionChunks } from './corpus-plan.js';
import { planMarkdownUnits } from './markdown-units.js';
import { renderChunkFragments } from './render-corpus.js';
import { compareCodeUnits } from '../../base/shared/compare.js';
import { countApproximateTokens, createApproximateTokenCounter, runCorpusPlanWithTokenizer } from './corpus-tokenizer.js';

// The chunk planner of 2.2.0 and the `astro-aeo-approx@1` counter of 2.2.0, kept
// verbatim (apart from types) as the reference the faster code must reproduce.
// They live only in this test.

const LATIN_RUN_START = /[\p{Script=Latin}0-9_]/u;
const LATIN_RUN_MARK = /\p{Mark}/u;
const COUNTED_NON_LATIN_CODE_POINT = /[\p{Letter}\p{Number}\p{Punctuation}\p{Symbol}]/u;

/** @param {string} text */
function referenceCount(text) {
  let total = 0;
  let latinRun = 0;
  const finishLatinRun = () => {
    if (latinRun > 0) total += Math.ceil(latinRun / 4);
    latinRun = 0;
  };
  for (const codePoint of text.replace(/\r\n?/g, '\n')) {
    if (LATIN_RUN_START.test(codePoint) || (latinRun > 0 && LATIN_RUN_MARK.test(codePoint))) {
      latinRun++;
      continue;
    }
    finishLatinRun();
    if (COUNTED_NON_LATIN_CODE_POINT.test(codePoint)) total++;
  }
  finishLatinRun();
  return total;
}

/** @param {{ pages: any[]; maxTokens: number; count: (text: string) => Promise<number> }} input */
async function referencePlanSectionChunks(input) {
  const chunks = [];
  let fragments = [];
  const diagnostics = [];
  const finalize = async (overBudget = false) => {
    if (fragments.length === 0) return;
    const text = renderChunkFragments(fragments);
    const tokenCount = await input.count(text);
    chunks.push({ part: chunks.length + 1, text, tokenCount, overBudget: overBudget || tokenCount > input.maxTokens, pageIds: [...new Set(fragments.map((fragment) => fragment.page.id))] });
    fragments = [];
  };
  for (const page of [...input.pages].sort((left, right) => compareCodeUnits(left.canonicalUrl, right.canonicalUrl) || compareCodeUnits(left.id, right.id))) {
    const plannedUnits = planMarkdownUnits(page.markdown);
    const blocks = plannedUnits.map((block) => block.text);
    const units = blocks.length > 0 ? blocks : [null];
    let emittedForPage = false;
    for (let blockIndex = 0; blockIndex < units.length; blockIndex++) {
      const unit = units[blockIndex];
      if (plannedUnits[blockIndex]?.sectionStart && fragments.length) {
        let end = blockIndex + 1;
        while (end < plannedUnits.length && !plannedUnits[end].sectionStart) end++;
        const alreadyInChunk = fragments.some((fragment) => fragment.page.id === page.id);
        const section = { page, blocks: blocks.slice(blockIndex, end), includeDescription: !emittedForPage && !alreadyInChunk };
        const combined = fragments.map((fragment) => ({ ...fragment, blocks: [...fragment.blocks] }));
        if (combined.at(-1)?.page.id === page.id) combined[combined.length - 1].blocks.push(...section.blocks);
        else combined.push(section);
        const freshCount = await input.count(renderChunkFragments([section]));
        if (freshCount <= input.maxTokens && (await input.count(renderChunkFragments(combined))) > input.maxTokens) {
          if (alreadyInChunk) emittedForPage = true;
          await finalize();
        }
      }
      const last = fragments.at(-1);
      const extendsCurrentFragment = unit !== null && last?.page.id === page.id;
      const proposed = fragments.map((fragment) => ({ ...fragment, blocks: [...fragment.blocks] }));
      if (extendsCurrentFragment) proposed[proposed.length - 1].blocks.push(unit);
      else proposed.push({ page, blocks: unit === null ? [] : [unit], includeDescription: !emittedForPage });
      const candidateCount = await input.count(renderChunkFragments(proposed));
      if (candidateCount <= input.maxTokens) {
        fragments = proposed;
        continue;
      }
      if (fragments.length > 0) {
        const currentContainsPage = fragments.some((fragment) => fragment.page.id === page.id);
        await finalize();
        if (currentContainsPage) emittedForPage = true;
      }
      fragments = [{ page, blocks: unit === null ? [] : [unit], includeDescription: !emittedForPage }];
      const indivisibleCount = await input.count(renderChunkFragments(fragments));
      if (indivisibleCount > input.maxTokens) {
        const part = chunks.length + 1;
        diagnostics.push({
          code: 'corpus-chunk-over-budget',
          pageId: page.id,
          ...(unit === null ? {} : { block: blockIndex }),
          part,
          message: `An indivisible unit for "${page.id}" requires ${indivisibleCount} tokens and exceeds the ${input.maxTokens}-token chunk budget.`,
        });
        await finalize(true);
        emittedForPage = true;
      }
    }
  }
  await finalize();
  return { chunks, diagnostics };
}

/** Mulberry32. @param {number} seed */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// Latin words, marks after Latin and after non-Latin letters, CJK, Arabic, emoji
// (surrogate pairs), lone surrogates, CR and CRLF, punctuation and symbols.
const PIECES = ['astro', 'chunk_42', 'Cafe\u0301', 'e\u0301\u0301', 'd\u00e9j\u00e0', '\u6771\u4eac', '\u0645\u0631\u062d\u0628\u064b\u0627', '\ud83c\udf0d', '\ud83d\udc69\u200d\ud83d\udcbb', '\ud83c', '\udf0d', '\u0301', '!', '\u2014', '$', '\r\n', '\r', '`', '|', '-', '#'];

/** @param {() => number} next */
function words(next, count) {
  return Array.from({ length: count }, () => PIECES[Math.floor(next() * PIECES.length)] + (next() < 0.7 ? ' ' : '')).join('');
}

/** @param {number} seed @param {number} pageCount */
function corpus(seed, pageCount) {
  const next = random(seed);
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const block = () => {
    const roll = next();
    if (roll < 0.15) return `${'#'.repeat(int(1, 3))} ${words(next, int(1, 4))}`;
    if (roll < 0.3) return ['```js', ...Array.from({ length: int(1, 6) }, () => words(next, int(2, 8))), '```'].join('\n');
    if (roll < 0.4) return Array.from({ length: int(2, 5) }, () => `- ${words(next, int(2, 6))}`).join('\n');
    if (roll < 0.47) return Array.from({ length: int(2, 4) }, () => `| ${words(next, 2)} | ${words(next, 2)} |`).join('\n');
    if (roll < 0.5) return words(next, int(150, 400)); // an oversized paragraph at small budgets
    return words(next, int(3, 40));
  };
  return Array.from({ length: pageCount }, (_, index) => ({
    id: `/p${index}`,
    title: `Page ${index} ${words(next, 2)}`,
    canonicalUrl: `https://example.test/${index % 3}/p${index}`,
    description: next() < 0.7 ? words(next, int(1, 6)) : '',
    markdown: index % 11 === 10 ? '' : Array.from({ length: int(1, 18) }, block).join(next() < 0.1 ? '\r\n\r\n' : '\n\n'),
  }));
}

/** Deterministic, neither additive nor monotone in the text. @param {string} text */
function nonAdditive(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 7) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  return Math.floor(Math.sqrt(text.length) * 3) + (hash % 13) - (text.split('\n').length % 5);
}

const SEEDS = [1, 2, 3, 4, 5, 6];
const BUDGETS = [1, 8, 40, 150, 600, 100_000];

describe('astro-aeo-approx@1 against the 2.2.0 counter', () => {
  test('every text of generated corpora counts the same, alone and resumed from a shared prefix', () => {
    const counter = createApproximateTokenCounter();
    for (const seed of SEEDS) {
      for (const item of corpus(seed, 12)) {
        const text = item.markdown;
        expect(countApproximateTokens(text)).toBe(referenceCount(text));
        // Grow one text unit by unit, as the chunk planner does, and revisit shorter prefixes.
        for (let end = 0; end <= text.length; end += Math.max(1, Math.floor(text.length / 9))) {
          expect(counter(text.slice(0, end))).toBe(referenceCount(text.slice(0, end)));
          expect(counter(`${text.slice(0, end)}\n\n---\n`)).toBe(referenceCount(`${text.slice(0, end)}\n\n---\n`));
        }
        expect(counter(text)).toBe(referenceCount(text));
      }
    }
  });

  test('a checkpoint never splits a surrogate pair that a later text completes', () => {
    const counter = createApproximateTokenCounter();
    // Position 4096 falls right after a lone high surrogate in the first text and
    // inside a pair in the second, so the checkpoint there must not be reused.
    const prefix = `${'a'.repeat(4095)}\ud83c`;
    for (const text of [`${prefix}x${'b'.repeat(5000)}`, `${prefix}\udf0d${'b'.repeat(5000)}`, prefix, `${prefix}\udf0d`, `${'a'.repeat(4095)}\u0301\ud83c\udf0d`]) {
      expect(counter(text)).toBe(referenceCount(text));
    }
  });

  test('every Basic Multilingual Plane code unit and a sample of astral code points classify the same', () => {
    const units = Array.from({ length: 0x10000 }, (_, unit) => String.fromCharCode(unit));
    for (const unit of units) expect(countApproximateTokens(`a${unit}${unit}b`)).toBe(referenceCount(`a${unit}${unit}b`));
    for (let codePoint = 0x10000; codePoint <= 0x10ffff; codePoint += 997) {
      const text = `${String.fromCodePoint(codePoint)}á${String.fromCodePoint(codePoint)}`;
      expect(countApproximateTokens(text)).toBe(referenceCount(text));
    }
  });
});

describe('chunk planning against the 2.2.0 planner', () => {
  const builtin = async (/** @type {any[]} */ pages, /** @type {number} */ maxTokens) => (await runCorpusPlanWithTokenizer(undefined, undefined, ({ count }) => planSectionChunks({ pages, maxTokens, count }))).result;

  test.each(SEEDS)('built-in counter, corpus %i: same chunks, counts and diagnostics at every budget', async (seed) => {
    const pages = corpus(seed, 9);
    for (const maxTokens of BUDGETS) {
      const expected = await referencePlanSectionChunks({ pages, maxTokens, count: async (text) => referenceCount(text) });
      expect(await builtin(pages, maxTokens)).toEqual(expected);
      if (maxTokens <= 40) expect(expected.chunks.length).toBeGreaterThan(3);
    }
  });

  test('a long section resumes from checkpoints and still plans the same chunks', async () => {
    // Long Latin runs make checkpoints fall inside a run, so a resumed state carries one.
    const pages = corpus(7, 60).map((page, index) => ({ ...page, markdown: `${page.markdown}\n\n${'Loremipsumdolorsitamet_consectetur '.repeat(4 * (index % 9))}` }));
    for (const maxTokens of [2_000, 100_000]) {
      const expected = await referencePlanSectionChunks({ pages, maxTokens, count: async (text) => referenceCount(text) });
      // Longer than one checkpoint interval (4,096 code units), or than three at the large budget.
      expect(Math.max(...expected.chunks.map((chunk) => chunk.text.length))).toBeGreaterThan(maxTokens === 2_000 ? 4_096 : 3 * 4_096);
      /** @type {Array<[string, number]>} */
      const counted = [];
      const planned = await runCorpusPlanWithTokenizer(undefined, undefined, ({ count }) => planSectionChunks({ pages, maxTokens, count }), {
        cachedCount: async (_identity, text, _options, compute) => {
          const result = await compute();
          counted.push([text, result]);
          return result;
        },
      });
      expect(planned.result).toEqual(expected);
      // Every intermediate count is exact too, not only the ones that decided a boundary.
      expect(counted.filter(([text, result]) => result !== referenceCount(text))).toEqual([]);
    }
  });

  test('small budgets do produce oversized units across the generated corpora', async () => {
    const diagnostics = (await Promise.all(SEEDS.map((seed) => builtin(corpus(seed, 9), 8)))).flatMap((result) => result.diagnostics);
    expect(diagnostics.filter((diagnostic) => diagnostic.code === 'corpus-chunk-over-budget').length).toBeGreaterThan(10);
  });

  test.each(SEEDS)('a non-additive custom counter, corpus %i: same texts counted in the same order and the same plan', async (seed) => {
    const pages = corpus(seed, 9);
    for (const maxTokens of [5, 25, 90, 400]) {
      /** @type {string[]} */
      const referenceTexts = [];
      const expected = await referencePlanSectionChunks({
        pages,
        maxTokens,
        count: async (text) => {
          referenceTexts.push(text);
          return nonAdditive(text.replace(/\r\n?/g, '\n'));
        },
      });
      /** @type {string[]} */
      const texts = [];
      const tokenizer = {
        apiVersion: 1,
        name: 'non-additive',
        version: '1',
        approximate: false,
        count(/** @type {string} */ text) {
          texts.push(text);
          return nonAdditive(text);
        },
      };
      /** @type {unknown[]} */
      const hints = [];
      const planned = await runCorpusPlanWithTokenizer(tokenizer, undefined, ({ count }) => planSectionChunks({ pages, maxTokens, count }), {
        skipProbe: true,
        cachedCount: (_identity, _text, _options, compute, hint) => {
          hints.push(hint);
          return compute();
        },
      });
      expect(planned.fallback).toBeUndefined();
      expect(planned.result).toEqual(expected);
      expect(texts).toEqual(referenceTexts.map((text) => text.replace(/\r\n?/g, '\n')));
      // A custom counter's intermediate counts stay cacheable: no hint reaches the cache.
      expect(hints.every((hint) => hint === undefined)).toBe(true);
    }
  });

  test('the built-in counter marks exactly the counts that are not a published chunk as transient', async () => {
    const pages = corpus(3, 9);
    /** @type {Array<{ text: string; transient: boolean }>} */
    const calls = [];
    const planned = await runCorpusPlanWithTokenizer(undefined, undefined, ({ count }) => planSectionChunks({ pages, maxTokens: 40, count }), {
      cachedCount: (_identity, text, _options, compute, hint) => {
        calls.push({ text, transient: hint?.transient === true });
        return compute();
      },
    });
    const published = planned.result.chunks.map((chunk) => chunk.text.replace(/\r\n?/g, '\n'));
    expect(calls.filter((call) => !call.transient).map((call) => call.text)).toEqual(published);
    expect(calls.filter((call) => call.transient).length).toBeGreaterThan(published.length);
  });
});
