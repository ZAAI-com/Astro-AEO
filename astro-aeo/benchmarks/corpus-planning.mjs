#!/usr/bin/env node
// @ts-check
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { resolveConfig } from '../src/engine/config/config.js';
import { planCorpusArtifacts } from '../src/content/corpus/corpus-artifacts.js';
import { generateMarkdownCorpus } from './corpus-fixture.mjs';
import { RELEASE_THRESHOLDS } from './thresholds.mjs';

/**
 * Time the corpus planner on the generated 3 MB documentation corpus (360 pages),
 * with `corpus.chunks` on at its default budget and the built-in counter, as a
 * build plans it. One warm-up plan, then `samples` timed plans. The counts are
 * deterministic and say how much text the planner hands to the counter.
 * `samples` must be a positive integer: with none, the median would be missing and pass the ceiling.
 * @param {{ samples?: number }} [options]
 */
export async function benchmarkCorpusPlanning({ samples = 3 } = {}) {
  if (!Number.isInteger(samples) || samples < 1) throw new RangeError(`Expected a positive integer number of samples, received ${samples}`);
  const corpus = generateMarkdownCorpus();
  const config = resolveConfig({
    corpus: {
      index: { sections: corpus.sections },
      small: { enabled: true },
      chunks: { enabled: true },
      manifest: { enabled: true },
      rag: { enabled: true, publish: true },
    },
  });
  let countCalls = 0;
  let countedChars = 0;
  let chunkFiles = 0;
  const plan = () =>
    planCorpusArtifacts({
      pages: corpus.pages,
      config,
      siteMeta: { name: 'Benchmark', description: 'Generated documentation corpus' },
      origin: 'https://example.test',
      base: '',
      cachedCount: (_tokenizer, text, _options, count) => {
        countCalls++;
        countedChars += text.length;
        return count();
      },
    });
  await plan();
  const durations = [];
  let counts;
  for (let index = 0; index < samples; index++) {
    countCalls = 0;
    countedChars = 0;
    const start = performance.now();
    const result = await plan();
    durations.push(performance.now() - start);
    chunkFiles = result.artifacts.filter((artifact) => artifact.kind === 'chunk').length;
    counts = { countCalls, countedChars, chunkFiles };
  }
  const sorted = [...durations].sort((left, right) => left - right);
  return {
    pages: corpus.pages.length,
    markdownBytes: corpus.markdownBytes,
    chunks: {
      samples,
      medianMs: round(sorted[Math.floor(sorted.length / 2)]),
      maxMs: round(sorted.at(-1) ?? 0),
      ...counts,
    },
  };
}

/** @param {{ chunks: { medianMs: number } }} measured @param {typeof RELEASE_THRESHOLDS} limits */
export function corpusPlanningFailures(measured, limits) {
  return measured.chunks.medianMs > limits.corpusChunkPlanningMs ? [`3 MB corpus chunk planning median ${measured.chunks.medianMs} > ${limits.corpusChunkPlanningMs} ms`] : [];
}

/** @param {number} value */
function round(value) {
  return Math.round(value * 1000) / 1000;
}

/**
 * The command line of a run alone. `--samples N` and `--samples=N` both work; an unknown option
 * throws, and so does a sample count that is not a positive integer, before anything is planned.
 * @param {readonly string[]} args the arguments after the script path
 */
export function parseCorpusPlanningArgs(args) {
  const { values } = parseArgs({ args: [...args], options: { samples: { type: 'string', default: '3' }, enforce: { type: 'boolean', default: false } }, strict: true, allowPositionals: false });
  const samples = /^\d+$/u.test(values.samples) ? Number(values.samples) : Number.NaN;
  if (!Number.isInteger(samples) || samples < 1) throw new RangeError(`Expected a positive integer number of samples, received ${values.samples}`);
  return { samples, enforce: values.enforce };
}

// Run alone: `node benchmarks/corpus-planning.mjs [--samples 3] [--enforce]`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { samples, enforce } = parseCorpusPlanningArgs(process.argv.slice(2));
  const measured = await benchmarkCorpusPlanning({ samples });
  console.log(JSON.stringify(measured, null, 2));
  const failures = corpusPlanningFailures(measured, RELEASE_THRESHOLDS);
  for (const failure of failures) console.error(`${enforce ? 'FAILED' : 'WOULD FAIL WITH --enforce'}: ${failure}`);
  if (failures.length && enforce) process.exitCode = 1;
}
