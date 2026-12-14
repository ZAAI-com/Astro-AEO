import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareBenchmarkReports, findBenchmarkRegressionExplanations, hasBenchmarkRegressionExplanation, missingBenchmarkMeasurements } from './comparison.mjs';
import { PACKAGE_ROOT } from '../testing/paths.js';

const baselineEnvironment = {
  node: 'v24.0.0',
  platform: 'darwin',
  architecture: 'arm64',
  ci: false,
  runnerClass: 'reference-mac',
};

describe('benchmark regression comparison', () => {
  it('gates portable size regressions when release CI runs on another platform', () => {
    const baseline = report({ packedBytes: 100, parseMs: 10 }, baselineEnvironment);
    const current = report({ packedBytes: 111, parseMs: 20 }, { ...baselineEnvironment, platform: 'linux', architecture: 'x64', ci: true });

    const comparison = compareBenchmarkReports(current, baseline);

    expect(comparison.comparable).toBe(true);
    expect(comparison.portable.metricsCompared).toBe(1);
    expect(comparison.portable.regressions).toEqual([
      expect.objectContaining({
        metric: 'packed package bytes',
        portability: 'portable',
        changePercent: 11,
      }),
    ]);
    expect(comparison.environmentSensitive.comparable).toBe(false);
    expect(comparison.regressions).toHaveLength(1);
  });

  it('gates integration deltas even when the total adapter bundle barely changes', () => {
    const baseline = report({ packedBytes: 100, parseMs: 10 });
    const current = report({ packedBytes: 100, parseMs: 10 });
    baseline.bundles = {
      cloudflare: { rawBytes: 1_000_000, deltaRawBytes: 10_000 },
    };
    current.bundles = {
      cloudflare: { rawBytes: 1_001_100, deltaRawBytes: 11_100 },
    };

    const comparison = compareBenchmarkReports(current, baseline);
    expect(comparison.portable.regressions).toEqual([expect.objectContaining({ metric: 'Cloudflare integration delta raw bytes', changePercent: 11 })]);
  });

  it('compares timings and Worker startup only on an equivalent runner', () => {
    const baseline = report({ packedBytes: 100, parseMs: 10, previewReadyMs: 100 });
    const current = report({ packedBytes: 100, parseMs: 12, previewReadyMs: 111 });

    const comparison = compareBenchmarkReports(current, baseline);

    expect(comparison.environmentSensitive.comparable).toBe(true);
    expect(comparison.environmentSensitive.regressions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: '100000-byte parse p95' }),
        expect.objectContaining({
          metric: 'Cloudflare Worker startup active time',
        }),
      ]),
    );
  });
});

describe('missingBenchmarkMeasurements', () => {
  // The shape run.mjs records when run-release-benchmark.mjs passes both bundles and both baselines.
  const bundle = { path: '/tmp/dist', files: 3, rawBytes: 1000, gzipBytes: 400, baseline: { path: '/tmp/base', files: 2, rawBytes: 800, gzipBytes: 320 }, deltaRawBytes: 200, deltaGzipBytes: 80 };
  const releaseRun = {
    package: { packedBytes: 500000, unpackedBytes: 1900000, files: 230 },
    requests: { firstResponseMs: 3, p95OverheadMs: 1, conditionalStatus: 304 },
    bundles: { node: bundle, cloudflare: bundle },
    cloudflareStartupMs: 12,
    corpusPlanning: { pages: 360, markdownBytes: 3000000, chunks: { samples: 3, medianMs: 2500, maxMs: 2600 } },
  };

  it('finds nothing missing in a release run, in either mode', () => {
    expect(missingBenchmarkMeasurements(releaseRun)).toEqual([]);
    expect(missingBenchmarkMeasurements(releaseRun, { sizesOnly: true })).toEqual([]);
  });

  it('rejects empty containers and non-finite values', () => {
    const empty = { requests: {}, bundles: { node: {}, cloudflare: { rawBytes: 1000, gzipBytes: Number.NaN } }, cloudflareStartupMs: 5 };
    expect(missingBenchmarkMeasurements(empty)).toEqual(['package sizes were not recorded', 'request benchmarks were not recorded', 'Node bundle sizes were not recorded', 'Cloudflare bundle sizes were not recorded', '3 MB corpus planning was not recorded']);
    expect(missingBenchmarkMeasurements({ ...releaseRun, package: { packedBytes: 1 }, cloudflareStartupMs: null })).toEqual(['package sizes were not recorded', 'Cloudflare Worker startup active time was not recorded']);
  });

  it('requires the corpus planning median, a timing, only outside sizesOnly', () => {
    for (const corpusPlanning of [undefined, { chunks: {} }, { chunks: { medianMs: Number.NaN } }]) {
      expect(missingBenchmarkMeasurements({ ...releaseRun, corpusPlanning })).toEqual(['3 MB corpus planning was not recorded']);
      expect(missingBenchmarkMeasurements({ ...releaseRun, corpusPlanning }, { sizesOnly: true })).toEqual([]);
    }
  });

  it('requires the integration deltas, which need the baseline bundles, in both modes', () => {
    const { deltaRawBytes: _raw, ...withoutRawDelta } = bundle;
    const report = { ...releaseRun, bundles: { node: withoutRawDelta, cloudflare: { ...bundle, deltaGzipBytes: undefined } } };
    const expected = ['Node integration deltas were not recorded (pass --node-baseline-bundle)', 'Cloudflare integration deltas were not recorded (pass --cloudflare-baseline-bundle)'];
    expect(missingBenchmarkMeasurements(report)).toEqual(expected);
    expect(missingBenchmarkMeasurements({ ...report, requests: null, cloudflareStartupMs: null }, { sizesOnly: true })).toEqual(expected);
  });
});

describe('metrics a baseline does not have', () => {
  it('skips the 3 MB corpus planning metric when the baseline predates it', () => {
    const baseline = report({ packedBytes: 100, parseMs: 10 });
    const current = { ...report({ packedBytes: 100, parseMs: 10 }), corpusPlanning: { chunks: { medianMs: 2_500 } } };

    const comparison = compareBenchmarkReports(current, baseline);

    expect(comparison.environmentSensitive.comparable).toBe(true);
    expect(comparison.environmentSensitive.metricsCompared).toBe(1);
    expect(comparison.regressions).toEqual([]);
  });

  it('compares it once both sides record it', () => {
    const baseline = { ...report({ packedBytes: 100, parseMs: 10 }), corpusPlanning: { chunks: { medianMs: 2_000 } } };
    const current = { ...report({ packedBytes: 100, parseMs: 10 }), corpusPlanning: { chunks: { medianMs: 2_500 } } };

    expect(compareBenchmarkReports(current, baseline).regressions).toEqual([expect.objectContaining({ metric: '3 MB corpus chunk planning median', changePercent: 25 })]);
  });

  it('compares a current report with the committed 2.3.0 baseline, which lacks the metric', () => {
    const baseline = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'benchmarks', 'baselines', 'baseline-2.3.0.json'), 'utf8'));
    expect(baseline.corpusPlanning).toBeUndefined();
    const current = { ...structuredClone(baseline), corpusPlanning: { chunks: { medianMs: 2_500 } } };

    const comparison = compareBenchmarkReports(current, baseline);

    expect(comparison.portable.metricsCompared).toBeGreaterThan(0);
    expect(comparison.regressions).toEqual([]);
  });
});

describe('benchmark regression explanations', () => {
  it('accepts the explicit marker from a pending changeset or current release changelog', () => {
    const explanations = findBenchmarkRegressionExplanations({
      version: '1.1.0',
      changesets: [
        {
          name: 'fast-bears.md',
          contents: '---\n"astro-aeo": minor\n---\n\nBenchmark regression explanation: The bundle grows to preserve edge-safe DOM parsing.',
        },
      ],
      changelog: ['# Changelog', '', '## 1.1.0', '', '- Benchmark regression explanation: Request latency grows because auth now runs on Markdown.', '', '## 1.0.0', '', '- Benchmark regression explanation: This older note must not decide the current release.'].join('\n'),
    });

    expect(explanations).toEqual(['.changeset/fast-bears.md', 'CHANGELOG.md#1.1.0']);
  });

  it('rejects generic benchmark mentions and short marker text', () => {
    expect(hasBenchmarkRegressionExplanation('Adds reproducible performance benchmarks and a package size report.')).toBe(false);
    expect(hasBenchmarkRegressionExplanation('Benchmark regression explanation: too short')).toBe(false);
    expect(
      findBenchmarkRegressionExplanations({
        version: '1.1.0',
        changelog: '## 1.1.0\n\nNo accepted regression.\n\n## 1.0.0\n\nBenchmark regression explanation: This applies only to the older release.',
      }),
    ).toEqual([]);
  });
});

function report(values, environment = baselineEnvironment) {
  return {
    environment,
    package: { packedBytes: values.packedBytes },
    extraction: {
      100000: { parse: { p95Ms: values.parseMs } },
    },
    cloudflareStartupMs: values.previewReadyMs,
  };
}
