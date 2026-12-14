#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PACKAGE_ROOT } from '../ops/lib/paths.mjs';
import { missingBenchmarkMeasurements } from './comparison.mjs';

const argv = process.argv.slice(2);
// A shared developer machine can measure deterministic sizes but not timings.
// Recording its noisy samples under a runner class would let a later run on the
// same laptop compare against them, so size-only references omit them instead.
const sizesOnly = argv.includes('--sizes-only');
const outputIndex = argv.indexOf('--output');
const outputValue = outputIndex >= 0 ? argv[outputIndex + 1] : undefined;
if (outputIndex >= 0 && (!outputValue || outputValue.startsWith('--'))) {
  throw new Error('--output requires a destination path.');
}
const positional = argv.filter((value, index) => !value.startsWith('--') && (outputIndex < 0 || index !== outputIndex + 1));
// No defaults: a default output would silently overwrite a historical baseline.
if (!positional[0] || !outputValue) {
  console.error('Usage: node benchmarks/update-benchmark-baseline.mjs <report.json> --output <baseline.json> [--sizes-only], ' + 'for example .astro/aeo-benchmarks/2.3.0-reference.json --output benchmarks/baselines/baseline-2.3.0.json');
  process.exit(1);
}
const input = resolve(PACKAGE_ROOT, positional[0]);
const output = resolve(PACKAGE_ROOT, outputValue);
const report = JSON.parse(await readFile(input, 'utf8'));

if (!report.environment?.runnerClass) {
  throw new Error('Refusing to update the baseline without ASTRO_AEO_BENCHMARK_RUNNER.');
}
if (report.failures?.length) {
  throw new Error(`Refusing to record a failing benchmark: ${report.failures.join('; ')}`);
}
// A report from a run without a request origin or adapter bundles has no failures, but a
// baseline written from it would silently stop later runs comparing what it lacks.
const missing = missingBenchmarkMeasurements(report, { sizesOnly });
if (missing.length > 0) {
  throw new Error(`Refusing to record an incomplete benchmark${sizesOnly ? ' (--sizes-only)' : ''}: ${missing.join('; ')}`);
}

const { rawSamplesMs: _rawSamples, ...requests } = report.requests ?? {};
const bundles = {
  node: compactBundle(report.bundles?.node),
  cloudflare: compactBundle(report.bundles?.cloudflare),
};
const baseline = sizesOnly
  ? {
      version: 1,
      recordedAt: String(report.generatedAt).slice(0, 10),
      environment: report.environment,
      package: report.package,
      bundles,
      notes: [
        'The package and bundle byte counts are deterministic build outputs measured by a complete release run.',
        'Timing, memory, corpus, and Worker-startup samples are omitted because this machine is not a controlled runner.',
        'Portable regressions over 10 percent always require an explanation; the absolute ceilings stay enforced by every complete release run.',
      ],
    }
  : {
      version: 1,
      recordedAt: String(report.generatedAt).slice(0, 10),
      environment: report.environment,
      package: report.package,
      extraction: report.extraction,
      memory: report.memory,
      corpus: report.corpus,
      corpusPlanning: report.corpusPlanning,
      requests,
      bundles,
      cloudflareStartupMs: report.cloudflareStartupMs,
      notes: [
        'This is a reproducible reference measurement, not a portable performance promise.',
        'Package and bundle byte regressions are compared across release runners; timing and memory comparisons require an equivalent environment.',
        'Request overhead uses 200 paired, interleaved samples per Markdown mode after 20 warm-up cycles.',
        'Portable regressions over 10 percent always require an explanation; environment-sensitive regressions do so on an equivalent runner.',
        "Cloudflare startup is Wrangler's local active CPU time for Worker module initialization; production hardware can differ.",
      ],
    };

await writeFile(output, `${JSON.stringify(baseline, null, 2)}\n`);
console.log(`Benchmark baseline updated from ${input}`);

function compactBundle(bundle) {
  if (!bundle) return null;
  const { path: _path, baseline, ...measurement } = bundle;
  if (!baseline) return measurement;
  const { path: _baselinePath, ...baselineMeasurement } = baseline;
  return { ...measurement, baseline: baselineMeasurement };
}
