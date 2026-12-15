import { test, expect, describe, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT, fixture } from '../../../testing/paths.js';

const FIXTURE = fixture('sites', 'starlight-node');
const PORT = 4473;
const SITE_HOST = 'starlight-node.example.com';

let server;

/** @param {string} path @param {Record<string, string>} [headers] */
function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port: PORT, path, headers: { host: SITE_HOST, ...headers } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    request.on('error', reject);
    request.end();
  });
}

beforeAll(async () => {
  execFileSync('node', [ASTRO_BIN, 'build', '--root', FIXTURE], { cwd: PACKAGE_ROOT, stdio: 'ignore' });
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(PORT) };
  for (const key of Object.keys(env)) {
    if (/^(VITEST|__VITEST|TINYPOOL)/.test(key)) delete env[key];
  }
  delete env.NODE_OPTIONS;
  server = spawn('node', [join(FIXTURE, 'dist/server/entry.mjs')], { cwd: PACKAGE_ROOT, env, stdio: 'ignore' });
  for (let attempt = 0; ; attempt++) {
    try {
      await get('/');
      break;
    } catch (error) {
      if (attempt > 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
});

afterAll(() => {
  server?.kill();
});

describe('Starlight plugin on demand', () => {
  test('a visitor never receives the inferred source marker', async () => {
    const response = await get('/guides/install/');
    expect(response.status).toBe(200);
    expect(response.body).toContain('Run the installer.');
    expect(response.body).not.toContain('data-astro-aeo-marker');
    expect(response.body).not.toContain('application/vnd.astro-aeo+json');
  });

  test('the Markdown companion is the authored source with labeled asides', async () => {
    const response = await get('/guides/install.md');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/markdown/);
    expect(response.body).toContain('# Install');
    expect(response.body).toContain('> **Caution: Back up first**');
    expect(response.body).not.toContain('data-astro-aeo-marker');
  });

  test('unconvertible MDX falls back to the rendered content region, framed like a converted page', async () => {
    const response = await get('/guides/dynamic.md');
    expect(response.status).toBe(200);
    expect(response.body).toBe(['# Dynamic page', '', 'The rendered year is 2026.', '', '## Where the year comes from', '', 'An `export` in the page sets it.', '', '---', '', '- Previous: [Fixture Docs Home](/)', '- Next: [Install](/guides/install/)', ''].join('\n'));
  });

  test('content negotiation serves the same companion', async () => {
    const response = await get('/guides/install/', { accept: 'text/markdown' });
    expect(response.headers['content-type']).toMatch(/^text\/markdown/);
    expect(response.body).toContain('> **Caution: Back up first**');
  });
});
