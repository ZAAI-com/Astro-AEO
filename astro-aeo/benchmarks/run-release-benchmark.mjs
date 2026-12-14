#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { installedBin } from '../ops/lib/commands.mjs';
import { PACKAGE_ROOT } from '../ops/lib/paths.mjs';
import { spawnProcessTree, stopProcessTree } from '../ops/lib/process-tree.mjs';

const nodePort = 4581;
const cloudflarePort = 4582;
const origin = `http://127.0.0.1:${nodePort}`;
const astroPackage = JSON.parse(readFileSync(resolve(PACKAGE_ROOT, 'node_modules/astro/package.json'), 'utf8'));
const astroBin = resolve(PACKAGE_ROOT, 'node_modules/astro', typeof astroPackage.bin === 'string' ? astroPackage.bin : astroPackage.bin.astro);
const cfBin = installedBin(PACKAGE_ROOT, 'cf');
// From @astrojs/cloudflare 15 the deployed Worker's bundle sits in the Cloudflare Vite plugin's
// Build Output, not in dist/server.
const cloudflareBundle = 'workers/default/bundle';

for (const adapter of ['node', 'cloudflare']) rebuildAdapter(adapter);

const entry = resolve(PACKAGE_ROOT, 'fixtures/adapters/node/dist/server/entry.mjs');
const server = spawnProcessTree(process.execPath, [entry], {
  cwd: resolve(PACKAGE_ROOT, 'fixtures/adapters/node'),
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(nodePort) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
server.stdout.on('data', (chunk) => (output += chunk));
server.stderr.on('data', (chunk) => (output += chunk));
const cloudflare = spawnProcessTree(process.execPath, [astroBin, 'preview', '--ignore-lock', '--root', resolve(PACKAGE_ROOT, 'fixtures/adapters/cloudflare'), '--host', '127.0.0.1', '--port', String(cloudflarePort)], {
  cwd: PACKAGE_ROOT,
  // Keep Astro 7.2's agent-aware preview command attached so the benchmark
  // can measure readiness and stop the complete process tree. Astro 7.3
  // refuses to start against a live <root>/.astro/preview.json, so
  // --ignore-lock keeps the adapter suite from blocking this measurement.
  env: {
    ...process.env,
    ASTRO_PREVIEW_BACKGROUND: '1',
    FORCE_COLOR: '0',
    NO_COLOR: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let cloudflareOutput = '';
cloudflare.stdout.on('data', (chunk) => (cloudflareOutput += chunk));
cloudflare.stderr.on('data', (chunk) => (cloudflareOutput += chunk));

try {
  await Promise.all([waitForServer(`${origin}/docs/about/`, server, () => output), waitForCloudflarePreview(`http://127.0.0.1:${cloudflarePort}/docs/about/`, cloudflare, () => cloudflareOutput)]);
  await stop(cloudflare);
  const cloudflareStartupMs = measureCloudflareStartup();
  const result = spawnSync(
    process.execPath,
    [
      '--expose-gc',
      'benchmarks/run.mjs',
      '--enforce',
      '--require-complete',
      '--request-origin',
      origin,
      '--html-path',
      '/docs/about/',
      '--markdown-path',
      '/docs/about.md',
      '--node-bundle',
      'fixtures/adapters/node/dist/server',
      '--node-baseline-bundle',
      'fixtures/adapters/node-baseline/dist/server',
      '--cloudflare-bundle',
      `fixtures/adapters/cloudflare/.cloudflare/output/v1/${cloudflareBundle}`,
      '--cloudflare-baseline-bundle',
      `fixtures/adapters/cloudflare-baseline/.cloudflare/output/v1/${cloudflareBundle}`,
      '--cloudflare-startup-ms',
      String(cloudflareStartupMs),
      ...process.argv.slice(2),
    ],
    { cwd: PACKAGE_ROOT, stdio: 'inherit', env: process.env },
  );
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  await Promise.all([stop(server), stop(cloudflare)]);
}

async function waitForServer(url, child, readOutput) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Node benchmark server exited with ${child.exitCode}:\n${readOutput()}`);
    }
    try {
      const response = await fetch(url);
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // The socket is not accepting requests yet.
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Node benchmark server did not become ready:\n${readOutput()}`);
}

async function waitForCloudflarePreview(url, child, readOutput) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const output = readOutput();
    if (child.exitCode !== null) {
      throw new Error(`Cloudflare preview exited with ${child.exitCode}:\n${output}`);
    }
    try {
      const response = await fetch(url);
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // Workerd is not accepting requests yet.
    }
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`Cloudflare workerd-backed preview did not report readiness:\n${readOutput()}`);
}

function measureCloudflareStartup() {
  const profile = resolve(PACKAGE_ROOT, '.astro/aeo-benchmarks/cloudflare-startup.cpuprofile');
  mkdirSync(dirname(profile), { recursive: true });
  rmSync(profile, { force: true });
  // `cf workers check --prebuilt` profiles the Worker the build already wrote (it finds the
  // fixture's cloudflare.config.ts from its working directory) and prints a JSON report.
  const result = spawnSync(process.execPath, [cfBin, 'workers', 'check', '--prebuilt', '--outfile', profile], {
    cwd: resolve(PACKAGE_ROOT, 'fixtures/adapters/cloudflare'),
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.status !== 0) throw new Error(`Cloudflare startup profiling failed:\n${output}`);
  let active;
  try {
    active = JSON.parse(result.stdout).startup?.activeTimeMs;
  } catch {}
  if (!Number.isFinite(active)) throw new Error(`Cloudflare startup profile did not report active time:\n${output}`);
  return Number(active);
}

async function stop(child) {
  await stopProcessTree(child);
}

function rebuildAdapter(adapter) {
  const fixture = resolve(PACKAGE_ROOT, 'fixtures/adapters', adapter);
  for (const generated of ['dist', '.cloudflare', '.wrangler']) {
    rmSync(resolve(fixture, generated), {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
  const result = spawnSync(process.execPath, [astroBin, 'build', '--root', fixture], {
    cwd: PACKAGE_ROOT,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`${adapter} benchmark fixture build failed with ${result.status ?? 'no status'}`);
  }
}
