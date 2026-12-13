import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PACKAGE_ROOT } from '../testing/paths.js';

const UPDATER = resolve(PACKAGE_ROOT, 'benchmarks/update-benchmark-baseline.mjs');

/** @type {string} */
let folder;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'astro-aeo-baseline-'));
});

afterAll(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
});

/** A passing report shaped like the one `run.mjs` writes, with every measurement recorded. */
function completeReport() {
  const bundle = { path: '/tmp/dist', files: 3, rawBytes: 1000, gzipBytes: 400, deltaRawBytes: 200, deltaGzipBytes: 80, baseline: { path: '/tmp/base', files: 2, rawBytes: 800, gzipBytes: 320 } };
  return {
    version: 1,
    generatedAt: '2026-12-06T10:00:00.000Z',
    environment: { node: 'v22.22.1', platform: 'linux', architecture: 'x64', ci: true, runnerClass: 'test-runner' },
    package: { packedBytes: 500000, unpackedBytes: 1900000, files: 230 },
    extraction: {},
    memory: { retainedBytes: 1000 },
    corpus: {},
    corpusPlanning: { pages: 360, markdownBytes: 3000000, chunks: { samples: 3, medianMs: 2500, maxMs: 2600 } },
    requests: { p95OverheadMs: 1, conditionalStatus: 304, rawSamplesMs: [1, 2, 3] },
    bundles: { node: bundle, cloudflare: bundle },
    cloudflareStartupMs: 12,
    failures: [],
  };
}

/**
 * Runs the updater on a report in the temporary folder, writing the baseline there too.
 * @param {string} name
 * @param {Record<string, any>} report
 * @param {string[]} [flags]
 */
async function update(name, report, flags = []) {
  const input = join(folder, `${name}-report.json`);
  const output = join(folder, `${name}-baseline.json`);
  await writeFile(input, JSON.stringify(report));
  const result = spawnSync(process.execPath, [UPDATER, input, '--output', output, ...flags], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr, output, written: existsSync(output) };
}

describe('update-benchmark-baseline', () => {
  test('writes a baseline from a complete report, without the raw request samples', async () => {
    const result = await update('complete', completeReport());
    expect(result.status).toBe(0);
    const baseline = JSON.parse(await readFile(result.output, 'utf8'));
    expect(baseline.requests).toEqual({ p95OverheadMs: 1, conditionalStatus: 304 });
    expect(baseline.cloudflareStartupMs).toBe(12);
    // Recorded, so a later run on the same runner compares its corpus planning median with it.
    expect(baseline.corpusPlanning.chunks.medianMs).toBe(2500);
    expect(baseline.bundles.node.path).toBeUndefined();
  });

  test('refuses a report without request metrics, bundles, Worker startup or corpus planning, naming each', async () => {
    const report = { ...completeReport(), requests: null, bundles: { node: null, cloudflare: null }, cloudflareStartupMs: null, corpusPlanning: undefined };
    const result = await update('incomplete', report);
    expect(result.status).not.toBe(0);
    expect(result.written).toBe(false);
    expect(result.stderr).toContain('Refusing to record an incomplete benchmark: request benchmarks were not recorded; Node bundle sizes were not recorded; Cloudflare bundle sizes were not recorded; Cloudflare Worker startup active time was not recorded; 3 MB corpus planning was not recorded');
  });

  test('refuses a report missing only one of them', async () => {
    const result = await update('no-cloudflare', { ...completeReport(), bundles: { ...completeReport().bundles, cloudflare: null } });
    expect(result.status).not.toBe(0);
    expect(result.written).toBe(false);
    expect(result.stderr).toContain('Refusing to record an incomplete benchmark: Cloudflare bundle sizes were not recorded');
  });

  test('refuses empty or non-numeric measurements, and bundles without their integration deltas', async () => {
    const { deltaRawBytes: _raw, deltaGzipBytes: _gzip, ...withoutDeltas } = completeReport().bundles.node;
    const report = { ...completeReport(), package: { packedBytes: '500000', unpackedBytes: 1900000 }, requests: {}, bundles: { node: withoutDeltas, cloudflare: {} } };
    const result = await update('empty-containers', report);
    expect(result.status).not.toBe(0);
    expect(result.written).toBe(false);
    expect(result.stderr).toContain('Refusing to record an incomplete benchmark: package sizes were not recorded; request benchmarks were not recorded; Node integration deltas were not recorded (pass --node-baseline-bundle); Cloudflare bundle sizes were not recorded');
    const sizesOnly = await update('sizes-without-deltas', { ...completeReport(), bundles: { ...completeReport().bundles, node: withoutDeltas } }, ['--sizes-only']);
    expect(sizesOnly.status).not.toBe(0);
    expect(sizesOnly.stderr).toContain('Refusing to record an incomplete benchmark (--sizes-only): Node integration deltas were not recorded (pass --node-baseline-bundle)');
  });

  test('--sizes-only needs the package sizes and both bundles, not the timings', async () => {
    const timingsMissing = await update('sizes', { ...completeReport(), requests: null, cloudflareStartupMs: null, corpusPlanning: undefined }, ['--sizes-only']);
    expect(timingsMissing.status).toBe(0);
    const baseline = JSON.parse(await readFile(timingsMissing.output, 'utf8'));
    expect(baseline.package.packedBytes).toBe(500000);
    expect(baseline.requests).toBeUndefined();
    const timed = await update('sizes-timed', completeReport(), ['--sizes-only']);
    expect(JSON.parse(await readFile(timed.output, 'utf8')).corpusPlanning).toBeUndefined();

    const sizesMissing = await update('sizes-incomplete', { ...completeReport(), package: undefined, bundles: { node: completeReport().bundles.node, cloudflare: null } }, ['--sizes-only']);
    expect(sizesMissing.status).not.toBe(0);
    expect(sizesMissing.written).toBe(false);
    expect(sizesMissing.stderr).toContain('Refusing to record an incomplete benchmark (--sizes-only): package sizes were not recorded; Cloudflare bundle sizes were not recorded');
  });

  test('still refuses a report without a runner class or with failures first', async () => {
    const noRunner = await update('no-runner', { ...completeReport(), environment: { ...completeReport().environment, runnerClass: undefined } });
    expect(noRunner.status).not.toBe(0);
    expect(noRunner.stderr).toContain('without ASTRO_AEO_BENCHMARK_RUNNER');
    const failing = await update('failing', { ...completeReport(), requests: null, failures: ['packed package 2 > 1 bytes'] });
    expect(failing.status).not.toBe(0);
    expect(failing.stderr).toContain('Refusing to record a failing benchmark: packed package 2 > 1 bytes');
  });
});
