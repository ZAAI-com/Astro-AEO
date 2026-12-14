import { execFileSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnProcessTree, stopProcessTree } from '../ops/lib/process-tree.mjs';
import { ASTRO_BIN, PACKAGE_ROOT, fixture as sharedFixture } from './paths.js';

export { ASTRO_BIN };

/** The package root, under the name existing callers import. */
export const REPO = PACKAGE_ROOT;
export const FIXTURES = sharedFixture('adapters');

/** @param {string} name */
export function fixture(name) {
  return join(FIXTURES, name);
}

/**
 * Where a Cloudflare fixture's build lands. From `@astrojs/cloudflare` 15 the Cloudflare Vite
 * plugin writes one folder per Worker under `.cloudflare/output/v1/workers/`: the deployed Worker
 * is `default`, with its server bundle in `bundle/`, the files its `ASSETS` binding serves in
 * `assets/` (the `dir` Astro hands `astro:build:done`) and its generated configuration in
 * `worker.config.json`.
 *
 * @param {string} name
 */
export function cloudflareOutput(name) {
  const worker = join(fixture(name), '.cloudflare/output/v1/workers/default');
  return { bundle: join(worker, 'bundle'), assets: join(worker, 'assets'), config: join(worker, 'worker.config.json') };
}

/**
 * The server bundle and static assets of an adapter fixture's build.
 *
 * @param {string} name
 */
export function serverOutput(name) {
  if (name === 'cloudflare' || name === 'static-cloudflare') {
    const { bundle, assets } = cloudflareOutput(name);
    return { server: bundle, client: assets };
  }
  return { server: join(fixture(name), 'dist/server'), client: join(fixture(name), 'dist/client') };
}

/**
 * @param {string} name
 * @param {{ config?: string }} [options]
 */
export function buildAdapter(name, options = {}) {
  for (const generated of ['dist', '.cloudflare', '.wrangler', '.vercel', '.netlify']) {
    rmSync(join(fixture(name), generated), {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
  const args = [ASTRO_BIN, 'build', '--root', fixture(name)];
  if (options.config) args.push('--config', options.config);
  return execFileSync(process.execPath, args, {
    cwd: PACKAGE_ROOT,
    env: cleanEnvironment(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** @param {string} file */
export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Return every relative import in generated JavaScript whose target is absent.
 * Provider manifests can look valid while referring to a missing chunk, so the
 * adapter gate validates the complete emitted module graph as well as filenames.
 *
 * @param {string} root
 * @returns {string[]}
 */
export function unresolvedRelativeImports(root) {
  const failures = [];
  for (const file of filesBelow(root).filter((path) => /\.(?:mjs|js)$/.test(path))) {
    const source = readFileSync(file, 'utf8');
    for (const raw of source.split('\n')) {
      if (/^\s*(?:\/\/|\/\*|\*)/.test(raw)) continue;
      // Rolldown 1.2 keeps inline JSDoc casts such as
      // `/** @type {import('../core/page-model.js').AeoPage} */`, which name
      // source paths that never exist in the output and are not imports.
      const line = raw.replace(/\/\*.*?\*\//g, '');
      const specifiers = [];
      const staticImport = line.match(/^\s*(?:import|export)\s+(?:.+?\s+from\s+)?["'](\.[^"']+)["']/);
      if (staticImport) specifiers.push(staticImport[1]);
      for (const match of line.matchAll(/\bimport\(\s*["'](\.[^"']+)["']\s*\)/g)) {
        specifiers.push(match[1]);
      }
      for (const imported of specifiers) {
        const specifier = imported.replace(/[?#].*$/, '');
        const target = resolve(dirname(file), specifier);
        if (!existsSync(target)) failures.push(`${file}: ${specifier}`);
      }
    }
  }
  return failures;
}

/** @param {string} root */
export function emittedJavaScript(root) {
  return filesBelow(root)
    .filter((path) => /\.(?:mjs|js)$/.test(path))
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n');
}

/** @param {string} path */
export function nonEmptyFile(path) {
  return existsSync(path) && statSync(path).size > 0;
}

/** @param {string} executable */
export function executableAvailable(executable) {
  try {
    execFileSync(executable, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 */
export function startProcess(command, args, options = {}) {
  const child = spawnProcessTree(command, args, {
    cwd: PACKAGE_ROOT,
    env: { ...cleanEnvironment(), ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));
  return { child, output: () => output };
}

/**
 * Node's fetch forbids overriding Host. Adapter runtimes build the request URL
 * from that header, so production host scoping must be exercised with a raw
 * HTTP client that can send `Host: adapter.example.com` to a loopback listener.
 * @param {string} urlString
 * @param {string} host
 * @returns {Promise<Response>}
 */
export function fetchWithHost(urlString, host) {
  const url = new URL(urlString);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        headers: { host },
      },
      (res) => {
        /** @type {Buffer[]} */
        const chunks = [];
        // A reset after the headers arrive surfaces on the request on current Node, but
        // handle it on the response too: an unhandled 'error' there would throw out of the
        // stream rather than settle this promise.
        res.on('error', reject);
        res.on('aborted', () => reject(new Error('fetchWithHost response aborted')));
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 500,
              headers: /** @type {HeadersInit} */ (res.headers),
            }),
          );
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => {
      req.destroy(new Error('fetchWithHost timed out'));
    });
    req.end();
  });
}

/**
 * @param {string} base
 * @param {{ child: import('node:child_process').ChildProcess; output(): string }} process
 */
export async function waitForReady(base, process) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (process.child.exitCode !== null) {
      throw new Error(`Adapter server exited before becoming ready:\n${process.output()}`);
    }
    try {
      const response = await fetch(`${base}/`);
      if (response.ok) return;
    } catch {
      // The runtime is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Adapter server did not become ready:\n${process.output()}`);
}

/** @param {import('node:child_process').ChildProcess | undefined} child */
export async function stopProcess(child) {
  await stopProcessTree(child);
}

function cleanEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(?:VITEST|__VITEST|TINYPOOL)/.test(key)) delete env[key];
  }
  delete env.NODE_OPTIONS;
  return env;
}

/** @param {string} root */
function filesBelow(root) {
  if (!existsSync(root)) return [];
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...filesBelow(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}
