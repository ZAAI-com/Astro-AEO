import { describe, expect, it } from 'vitest';
import { generateMarkdownCorpus } from './corpus-fixture.mjs';
import { benchmarkCorpusPlanning, corpusPlanningFailures, parseCorpusPlanningArgs } from './corpus-planning.mjs';
import { RELEASE_THRESHOLDS } from './thresholds.mjs';

describe('3 MB corpus planning benchmark', () => {
  it('generates the same documentation corpus every time', () => {
    const first = generateMarkdownCorpus();
    const second = generateMarkdownCorpus();
    expect(second).toEqual(first);
    expect(first.pages).toHaveLength(360);
    expect(first.markdownBytes).toBeGreaterThan(2_900_000);
    expect(first.markdownBytes).toBeLessThan(3_200_000);
    const markdown = first.pages.map((page) => page.markdown).join('\n');
    for (const feature of [/^## /m, /^### /m, /^- /m, /^\| --- \|/m, /^```(?:js|ts|bash|json)$/m]) expect(markdown).toMatch(feature);
    // Every configured section is exercised: the page prefixes are exactly the sections' matches.
    expect(new Set(first.pages.map((page) => page.pathname.split('/')[1]))).toEqual(new Set(first.sections.map((section) => section.match.split('/')[1])));
  });

  it('refuses a sample count that would time nothing', async () => {
    for (const samples of [0, -1, 1.5, Number.NaN]) {
      await expect(benchmarkCorpusPlanning({ samples })).rejects.toThrow(`Expected a positive integer number of samples, received ${samples}`);
    }
  });

  it('reads --samples in both forms and refuses a bad count or an unknown option before planning', () => {
    expect(parseCorpusPlanningArgs([])).toEqual({ samples: 3, enforce: false });
    expect(parseCorpusPlanningArgs(['--samples', '5', '--enforce'])).toEqual({ samples: 5, enforce: true });
    expect(parseCorpusPlanningArgs(['--samples=7'])).toEqual({ samples: 7, enforce: false });
    for (const value of ['0', '-1', '1.5', 'abc', '']) {
      expect(() => parseCorpusPlanningArgs([`--samples=${value}`])).toThrow(`Expected a positive integer number of samples, received ${value}`);
    }
    expect(() => parseCorpusPlanningArgs(['--sample', '5'])).toThrow(/Unknown option/);
  });

  it('fails only a median above the ceiling', () => {
    const limit = RELEASE_THRESHOLDS.corpusChunkPlanningMs;
    expect(corpusPlanningFailures({ chunks: { medianMs: limit } }, RELEASE_THRESHOLDS)).toEqual([]);
    expect(corpusPlanningFailures({ chunks: { medianMs: limit + 1 } }, RELEASE_THRESHOLDS)).toEqual([`3 MB corpus chunk planning median ${limit + 1} > ${limit} ms`]);
  });
});
