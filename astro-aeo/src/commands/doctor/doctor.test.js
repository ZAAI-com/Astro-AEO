// @ts-check
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { serializeDeploymentFacts } from '../../base/cache/deployment-facts.js';
import { outputRootId, representationMetadata } from '../../base/output/build/ownership.js';
import { prefersMarkdown } from '../../base/shared/http/negotiate.js';
import { DoctorInvocationError, runDoctor } from './doctor.js';
import { runFix } from './fix/fix.js';
import { CLI_BIN } from '../../../testing/paths.js';

/** @type {string[]} */
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** @param {Record<string, string>} files @param {Record<string, unknown> | null} [facts] */
function project(files, facts = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-doctor-')));
  roots.push(root);
  const all = { ...files };
  if (facts) {
    all['.astro/aeo-cache/deployment-v1.json'] = serializeDeploymentFacts({
      output: 'static',
      adapter: null,
      base: '',
      buildFormat: 'directory',
      trailingSlash: 'ignore',
      negotiation: 'off',
      edgeProvider: null,
      ownership: [],
      .../** @type {any} */ (facts),
    });
  }
  for (const [name, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), contents);
  }
  return root;
}

/** @param {import('./doctor.js').DoctorCheck[]} checks */
const statuses = (checks) => Object.fromEntries(checks.map((check) => [check.id, check.status]));
const MANIFEST = JSON.stringify({ version: 1, provider: 'cloudflare', mode: 'response', base: '/', routes: [{ html: '/', markdown: '/index.md' }] });

describe('doctor, local files only', () => {
  test('reports a project that was never built', async () => {
    const result = await runDoctor([project({}, null)]);
    expect(statuses(result.checks)).toEqual({ 'build-facts': 'missing', 'markdown-mime': 'unverified', negotiation: 'unverified' });
    expect(result.exitCode).toBe(1);
  });

  test.each([
    ['netlify', { 'netlify.toml': '' }],
    ['cloudflare', { 'wrangler.toml': '' }],
    ['cloudflare 15', { 'cloudflare.config.ts': '' }],
    ['vercel', { 'vercel.json': '{}' }],
    ['render', { 'render.yaml': 'services:\n  - type: web\n    name: site\n    runtime: static\n' }],
  ])('%s: missing before fix, and only ever unverified after it', async (_provider, files) => {
    const root = project(files);
    expect(statuses((await runDoctor([root])).checks)['markdown-mime']).toBe('missing');
    await runFix([root, '--write']);
    const after = await runDoctor([root]);
    // Correct local configuration is never reported as a verified deployment.
    expect(statuses(after.checks)).toEqual({ 'build-facts': 'unverified', 'markdown-mime': 'unverified', negotiation: 'unverified' });
    expect(after.exitCode).toBe(0);
    expect(after.output).toContain('Pass --url');
  });

  test('reports a file fix would refuse as conflicting, with the reason', async () => {
    const result = await runDoctor([project({ 'vercel.json': '{ // comment\n}' })]);
    expect(result.checks.find((check) => check.id === 'markdown-mime')).toMatchObject({ status: 'conflicting', message: expect.stringContaining('not valid JSON') });
    expect(statuses((await runDoctor([project({ 'vercel.json': '{}', 'netlify.toml': '' })])).checks)['markdown-mime']).toBe('conflicting');
  });

  test('negotiation on a static site needs a provider, a manifest and a handler', async () => {
    const negotiation = async (/** @type {Record<string, string>} */ files, /** @type {Record<string, unknown>} */ facts) => (await runDoctor([project(files, facts)])).checks.find((check) => check.id === 'negotiation');
    expect(await negotiation({}, { negotiation: 'response' })).toMatchObject({ status: 'missing', message: expect.stringContaining('nothing that can negotiate') });
    const facts = { negotiation: 'response', edgeProvider: 'cloudflare' };
    expect(await negotiation({}, facts)).toMatchObject({ status: 'missing', message: expect.stringContaining('no valid edge manifest') });
    const manifest = { 'dist/.well-known/astro-aeo-edge-v1.json': MANIFEST };
    expect(await negotiation(manifest, facts)).toMatchObject({ status: 'missing', message: expect.stringContaining('no cloudflare handler') });
    const handler = { 'functions/_middleware.js': "import { createCloudflareHandler } from 'astro-aeo/edge/cloudflare';" };
    expect(await negotiation({ ...manifest, ...handler }, facts)).toMatchObject({ status: 'unverified' });
    expect(await negotiation({ ...manifest, 'functions/_middleware.js': 'export const onRequest = () => {};' }, facts)).toMatchObject({ status: 'missing' });
    expect(await negotiation({}, { negotiation: 'response', adapter: '@astrojs/node', output: 'server' })).toMatchObject({ status: 'unverified' });
  });

  test('honors a base in the manifest location and finds a Netlify edge function by content', async () => {
    const root = project(
      {
        'dist/docs/.well-known/astro-aeo-edge-v1.json': MANIFEST,
        'netlify/edge-functions/aeo.js': "import { createNetlifyHandler } from 'astro-aeo/edge/netlify';",
      },
      { negotiation: 'redirect', edgeProvider: 'netlify', base: '/docs' },
    );
    expect(statuses((await runDoctor([root])).checks).negotiation).toBe('unverified');
  });
});

describe('doctor --provider and a _headers file without a provider file', () => {
  const mime = (/** @type {import('./doctor.js').DoctorCheck[]} */ checks) => checks.find((check) => check.id === 'markdown-mime');
  const HEADERS_ONLY = { 'public/_headers': '/*\n  X-Frame-Options: DENY\n' };

  test('reads public/_headers as evidence when no provider file is found', async () => {
    const root = project(HEADERS_ONLY);
    const before = mime((await runDoctor([root])).checks);
    expect(before).toMatchObject({
      status: 'missing',
      message: 'public/_headers does not set the Markdown content type',
      hint: 'run `astro-aeo fix --provider cloudflare --write` (or --provider netlify, which edits the same file)',
      evidence: [{ source: 'public/_headers', confidence: 'medium' }],
    });
    // fix keeps its own detection, so the hint names a provider; both edit this file.
    await expect(runFix([root, '--write'])).rejects.toThrow(/no supported provider configuration/);
    await runFix([root, '--provider', 'cloudflare', '--write']);
    const after = await runDoctor([root, '--json']);
    expect(mime(after.checks)).toMatchObject({ status: 'unverified', message: 'public/_headers serves .md as text/markdown', evidence: [{ source: 'public/_headers' }] });
    expect(after.exitCode).toBe(0);
    // The JSON report keeps its shape: the same top-level keys and check fields.
    const report = JSON.parse(after.output);
    expect(Object.keys(report)).toEqual(['version', 'checks']);
    expect(Object.keys(mime(report.checks) ?? {})).toEqual(['id', 'status', 'message', 'hint', 'evidence']);
  });

  test('honors --public-dir and refuses a linked _headers file', async () => {
    const managed = '# astro-aeo:start markdown-mime\n/*.md\n  Content-Type: text/markdown; charset=utf-8\n# astro-aeo:end markdown-mime\n';
    const root = project({ 'static/_headers': managed });
    expect(mime((await runDoctor([root])).checks)).toMatchObject({ status: 'unverified', message: expect.stringContaining('no provider configuration found') });
    expect(mime((await runDoctor([root, '--public-dir', 'static'])).checks)).toMatchObject({ status: 'unverified', message: 'static/_headers serves .md as text/markdown' });
    const outside = project({ headers: '/*.md\n  Content-Type: text/markdown; charset=utf-8\n' });
    const linked = project({});
    mkdirSync(join(linked, 'public'));
    symlinkSync(join(outside, 'headers'), join(linked, 'public/_headers'));
    expect(mime((await runDoctor([linked])).checks)?.status).toBe('conflicting');
  });

  test('reads the file fix edits for an absolute --public-dir, inside or outside the project', async () => {
    const managed = '# astro-aeo:start markdown-mime\n/*.md\n  Content-Type: text/markdown; charset=utf-8\n# astro-aeo:end markdown-mime\n';
    const root = project({ 'static/_headers': managed, 'netlify.toml': '' });
    const inside = join(root, 'static');
    const shown = join(inside, '_headers').split(sep).join('/');
    expect(mime((await runDoctor([root, '--public-dir', inside])).checks)).toMatchObject({ status: 'unverified', message: `${shown} serves .md as text/markdown` });
    expect((await runFix([root, '--public-dir', inside])).output).toContain('already serves .md as text/markdown');
    const outside = project({ 'static/_headers': managed });
    expect(mime((await runDoctor([root, '--public-dir', join(outside, 'static')])).checks)).toMatchObject({ status: 'conflicting', message: expect.stringContaining('outside the project') });
    await expect(runFix([root, '--public-dir', join(outside, 'static')])).rejects.toThrow(/outside the project/);
  });

  test('names a public directory other than the default in the fix command, so fix edits the file checked', async () => {
    const root = project({ 'static/_headers': '/*\n  X-Frame-Options: DENY\n', 'my static/_headers': '/*\n  X-Frame-Options: DENY\n', 'netlify.toml': '' });
    expect(mime((await runDoctor([root, '--public-dir', 'static'])).checks)).toMatchObject({ status: 'missing', message: 'static/_headers does not set the Markdown content type', hint: 'run `astro-aeo fix --public-dir static --write`' });
    await runFix([root, '--public-dir', 'static', '--write']);
    expect(mime((await runDoctor([root, '--public-dir', 'static'])).checks)).toMatchObject({ status: 'unverified', message: 'static/_headers serves .md as text/markdown' });
    // An absolute path with a space or a quote is quoted as a POSIX shell reads it back.
    const spaced = join(root, 'my static');
    expect(mime((await runDoctor([root, '--public-dir', spaced])).checks)?.hint).toBe(`run \`astro-aeo fix --public-dir '${spaced}' --write\``);
    expect(mime((await runDoctor([root, '--public-dir', "it's"])).checks)?.hint).toBe("run `astro-aeo fix --public-dir 'it'\\''s' --write`");
  });

  test('a hand-written .md rule passes when it sets the Markdown type, bare or with a provider file', async () => {
    const handWritten = { 'public/_headers': '/*.md\r\n  content-type: text/markdown; charset=utf-8\r\n' };
    const bare = mime((await runDoctor([project(handWritten)])).checks);
    const netlify = mime((await runDoctor([project({ ...handWritten, 'netlify.toml': '' })])).checks);
    expect(bare).toMatchObject({ status: 'unverified', message: 'public/_headers serves .md as text/markdown', hint: 'local configuration only; pass --url to verify the deployment', evidence: [{ source: 'public/_headers' }] });
    expect(netlify).toMatchObject({ status: 'unverified', message: 'public/_headers serves .md as text/markdown', hint: 'local configuration only; pass --url to verify the deployment' });
    expect(netlify?.evidence).toBeUndefined();
  });

  test.each([
    ['another type', '/*.md\n  Content-Type: text/plain\n'],
    ['a narrower path only', '/docs/*.md\n  Content-Type: text/markdown; charset=utf-8\n'],
  ])('a hand-written .md rule with %s stays conflicting', async (_label, headers) => {
    for (const files of [{ 'public/_headers': headers }, { 'public/_headers': headers, 'wrangler.toml': '' }]) {
      expect(mime((await runDoctor([project(files)])).checks)).toMatchObject({ status: 'conflicting', message: expect.stringContaining('outside an astro-aeo block') });
    }
  });

  test('a provider file wins over a bare _headers file', async () => {
    const root = project({ ...HEADERS_ONLY, 'vercel.json': '{}' });
    expect(mime((await runDoctor([root])).checks)).toMatchObject({ status: 'missing', message: 'vercel.json does not set the Markdown content type', hint: 'run `astro-aeo fix --write`' });
    expect(mime((await runDoctor([root])).checks)?.evidence).toBeUndefined();
  });

  test('--provider wins over detection', async () => {
    const root = project({ 'vercel.json': '{}', 'netlify.toml': '' });
    expect(mime((await runDoctor([root])).checks)?.status).toBe('conflicting');
    expect(mime((await runDoctor([root, '--provider', 'vercel'])).checks)).toMatchObject({ status: 'missing', message: 'vercel.json does not set the Markdown content type', hint: 'run `astro-aeo fix --provider vercel --write`' });
    expect(mime((await runDoctor([root, '--provider', 'netlify'])).checks)).toMatchObject({ status: 'missing', message: 'public/_headers does not set the Markdown content type', hint: 'run `astro-aeo fix --provider netlify --write`' });
    expect(mime((await runDoctor([project({}), '--provider', 'render'])).checks)).toMatchObject({ status: 'missing', message: 'render.yaml does not exist' });
  });

  test('--provider accepts the snippet hosts and rejects unknown names like fix', async () => {
    const check = mime((await runDoctor([project({}), '--provider', 'nginx'])).checks);
    expect(check).toMatchObject({ status: 'unverified', hint: expect.stringContaining('astro-aeo fix --provider nginx') });
    await expect(runDoctor([project({}), '--provider', 'fastly'])).rejects.toThrow(DoctorInvocationError);
    await expect(runDoctor([project({}), '--provider', 'fastly'])).rejects.toThrow(/--provider must be one of cloudflare, netlify, vercel, render, nginx/);
  });
});

describe('doctor evidence and read-only advice', () => {
  test('Render MIME evidence needs both root and nested rules', async () => {
    const root = project({ 'render.yaml': 'services:\n  - runtime: static\n    headers:\n      - path: /*.md\n        name: Content-Type\n        value: text/markdown; charset=utf-8\n' });
    expect(statuses((await runDoctor([root])).checks)['markdown-mime']).toBe('missing');
    await runFix([root, '--write']);
    expect(statuses((await runDoctor([root])).checks)['markdown-mime']).toBe('unverified');
  });

  test.each([
    ['node', 'server.mjs', "import express from 'express';\napp.use(express.static('dist'));"],
    ['deno', 'deno.json', '{"tasks":{"start":"deno run main.ts"}}'],
    ['nginx', 'nginx.conf', 'types { text/markdown md; }'],
    ['apache', '.htaccess', 'AddType text/markdown .md'],
  ])('%s evidence stays unverified and --print supplies a manual example', async (provider, file, contents) => {
    const root = project({ [file]: contents });
    const result = await runDoctor([root, '--print', '--json']);
    const report = JSON.parse(result.output);
    expect(report.checks.find((/** @type {any} */ check) => check.id === `provider-${provider}`)).toMatchObject({
      status: 'unverified',
      evidence: [{ source: file, confidence: 'medium' }],
    });
    expect(report.advice.find((/** @type {any} */ advice) => advice.id === `provider-${provider}`).snippet).toContain('text/markdown');
    expect(readFileSync(join(root, file), 'utf8')).toBe(contents);
    expect(result.checks.some((check) => check.status === 'configured')).toBe(false);
  });

  test('distinguishes package declarations from textual references without executing config', async () => {
    const sentinel = join(tmpdir(), `astro-aeo-doctor-never-execute-${process.pid}`);
    const config = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(sentinel)}, 'executed');\nthrow new Error('must not execute');\n// import robots from 'astro-robots-txt';\n`;
    const root = project({
      'package.json': JSON.stringify({ dependencies: { '@astrojs/sitemap': '1', 'astro-robots-txt': '1' } }),
      'astro.config.mjs': config,
    });
    const before = readdirSync(root).sort();
    const result = await runDoctor([root, '--print', '--json']);
    const report = JSON.parse(result.output);
    const sitemap = result.checks.find((check) => check.id === 'package-overlap:@astrojs/sitemap');
    const robots = result.checks.find((check) => check.id === 'package-overlap:astro-robots-txt');
    expect(sitemap).toMatchObject({ status: 'unverified', evidence: [{ source: 'package.json', confidence: 'low' }] });
    expect(robots?.evidence?.map((entry) => entry.confidence)).toEqual(['low', 'medium']);
    expect(robots?.evidence?.[1].detail).toContain('comments and inactive');
    expect(report.advice.find((/** @type {any} */ entry) => entry.id === sitemap?.id).message).toContain('already registered');
    expect(existsSync(sentinel)).toBe(false);
    expect(readdirSync(root).sort()).toEqual(before);
    expect(readFileSync(join(root, 'astro.config.mjs'), 'utf8')).toBe(config);
    expect((await runDoctor([root, '--print'])).output).toContain('evidence (low): package.json:');
  });

  test('hints at removed 1.0 keys from config text without executing it', async () => {
    const sentinel = join(tmpdir(), `astro-aeo-doctor-removed-never-execute-${process.pid}`);
    const config = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(sentinel)}, 'executed');\n` + `export default { integrations: [aeo({ robotsTxt: { enabled: true }, 'domainProfile': {}, pages: { exclude: [] } })] };\n`;
    const root = project({ 'package.json': '{}', 'astro.config.mjs': config });
    const result = await runDoctor([root, '--print', '--json']);
    const report = JSON.parse(result.output);
    const ids = result.checks.filter((check) => check.id.startsWith('removed-config:')).map((check) => check.id);
    expect(ids).toEqual(['removed-config:robotsTxt', 'removed-config:domainProfile']);
    expect(result.checks.find((check) => check.id === 'removed-config:robotsTxt')).toMatchObject({
      status: 'unverified',
      evidence: [{ source: 'astro.config.mjs', confidence: 'low' }],
    });
    expect(report.advice.find((/** @type {any} */ entry) => entry.id === 'removed-config:robotsTxt').message).toContain('Migrating to 2.0');
    expect(existsSync(sentinel)).toBe(false);
  });

  test('does not hint at removed keys for a canonical config', async () => {
    const config = `export default { integrations: [aeo({ pages: { exclude: [] }, corpus: { urlMap: { enabled: true } }, discovery: { robots: {}, sitemap: {} } })] };\n// robotsTxt was the 1.0 name\n`;
    const root = project({ 'package.json': '{}', 'astro.config.mjs': config });
    const result = await runDoctor([root, '--json']);
    expect(result.checks.some((check) => check.id.startsWith('removed-config:'))).toBe(false);
  });

  test('does not treat transitive packages or generic server files as provider evidence', async () => {
    const root = project({ 'pnpm-lock.yaml': 'astro-robots-txt: 1\n', 'server.ts': 'export const answer = 42;', 'package.json': '{}' });
    const result = await runDoctor([root, '--print']);
    expect(result.checks.some((check) => check.id.startsWith('package-overlap:') || check.id.startsWith('provider-'))).toBe(false);
    expect(result.output).toContain('nothing executed or written');
  });

  test('ignores linked evidence and refuses linked provider configuration', async () => {
    const outside = project({ 'config.mjs': "'astro-robots-txt'", headers: '/*.md\n  Content-Type: text/markdown; charset=utf-8\n' });
    const root = project({ 'netlify.toml': '' });
    mkdirSync(join(root, 'public'));
    symlinkSync(join(outside, 'config.mjs'), join(root, 'astro.config.mjs'));
    symlinkSync(join(outside, 'headers'), join(root, 'public/_headers'));
    const result = await runDoctor([root, '--print']);
    expect(statuses(result.checks)['markdown-mime']).toBe('conflicting');
    expect(result.checks.some((check) => check.id.startsWith('package-overlap:'))).toBe(false);
  });

  /** @param {string} root @param {any[]} artifacts @param {string} [dist] @param {string} [base] */
  function ledger(root, artifacts, dist = 'dist', base = '/') {
    writeFileSync(
      join(root, '.astro/aeo-cache/ownership-v1.json'),
      JSON.stringify({
        version: 1,
        outputRootId: outputRootId(join(root, dist)),
        base,
        artifacts,
        groups: [],
      }),
    );
    writeFileSync(
      join(root, '.astro/aeo-cache/deployment-v1.json'),
      serializeDeploymentFacts({
        output: 'static',
        adapter: null,
        base,
        buildFormat: 'directory',
        trailingSlash: 'ignore',
        negotiation: 'off',
        edgeProvider: null,
        ownership: artifacts,
      }),
    );
  }
  const emitted = { pathname: '/index.md', status: 'emitted', owner: { kind: 'core', name: 'markdown' }, outputPath: 'index.md', representation: { contentType: 'text/markdown', ...representationMetadata('# t') } };

  const CLOUDFLARE_ASSETS = '.cloudflare/output/v1/workers/default/assets';

  test.each([
    ['a static build', 'dist', '/'],
    ['a server build', 'dist/client', '/'],
    ['an @astrojs/cloudflare 15 build', CLOUDFLARE_ASSETS, '/'],
    // Cloudflare 15 hands Astro-AEO the base folder inside its assets.
    ['an @astrojs/cloudflare 15 build under a base path', `${CLOUDFLARE_ASSETS}/docs`, '/docs/'],
  ])('finds %s without --dist', async (_kind, dist, base) => {
    const root = project({ [`${dist}/index.md`]: '# t' });
    // The writer records the served pathname, so under a base it starts with the base.
    ledger(root, [{ ...emitted, pathname: base === '/' ? emitted.pathname : `${base.replace(/\/+$/, '')}${emitted.pathname}` }], dist, base);
    expect(statuses((await runDoctor([root])).checks)).toMatchObject({ 'build-evidence': 'unverified', 'emitted-artifacts': 'unverified' });
  });

  test('an explicit --dist wins over the folder the ledger names', async () => {
    const root = project({ 'dist/client/index.md': '# t' });
    ledger(root, [emitted], 'dist/client');
    expect(statuses((await runDoctor([root, '--dist', 'dist'])).checks)['build-evidence']).toBe('conflicting');
  });

  test('falls back to dist when the ledger names no known build folder', async () => {
    const root = project({ 'out/index.md': '# t' });
    ledger(root, [emitted], 'out');
    expect(statuses((await runDoctor([root])).checks)['build-evidence']).toBe('conflicting');
    expect(statuses((await runDoctor([root, '--dist', 'out'])).checks)['build-evidence']).toBe('unverified');
  });

  test('checks emitted bytes locally and detects changed or missing artifacts', async () => {
    const root = project({ 'dist/index.md': '# t' });
    ledger(root, [emitted]);
    expect(statuses((await runDoctor([root])).checks)).toMatchObject({ 'build-evidence': 'unverified', 'artifact-ownership': 'unverified', 'emitted-artifacts': 'unverified' });
    writeFileSync(join(root, 'dist/index.md'), '# changed');
    expect(statuses((await runDoctor([root])).checks)['emitted-artifacts']).toBe('conflicting');
    rmSync(join(root, 'dist/index.md'));
    expect(statuses((await runDoctor([root])).checks)['emitted-artifacts']).toBe('missing');
    // A deleted build folder is missing output, not an unread linked folder.
    rmSync(join(root, 'dist'), { recursive: true });
    const result = await runDoctor([root]);
    expect(statuses(result.checks)['emitted-artifacts']).toBe('missing');
    expect(result.exitCode).not.toBe(0);
  });

  test('rejects stale deployment digests and a ledger for a different output', async () => {
    const root = project({ 'dist/index.md': '# t' });
    ledger(root, [emitted]);
    writeFileSync(join(root, '.astro/aeo-cache/deployment-v1.json'), readFileSync(join(root, '.astro/aeo-cache/deployment-v1.json'), 'utf8').replace(/sha256:[a-f\d]{64}/, `sha256:${'0'.repeat(64)}`));
    let result = await runDoctor([root]);
    expect(statuses(result.checks)['build-evidence']).toBe('conflicting');
    expect(statuses(result.checks)['emitted-artifacts']).toBeUndefined();
    ledger(root, [emitted], 'different-dist');
    result = await runDoctor([root]);
    expect(statuses(result.checks)['build-evidence']).toBe('conflicting');
  });

  /** A project at <outer>/real/site, typed as <outer>/link/site. @param {Record<string, string>} files */
  function linkedParentProject(files) {
    const outer = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-doctor-link-')));
    roots.push(outer);
    const real = join(outer, 'real', 'site');
    mkdirSync(join(real, '.astro/aeo-cache'), { recursive: true });
    for (const [name, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(real, name)), { recursive: true });
      writeFileSync(join(real, name), contents);
    }
    symlinkSync(join(outer, 'real'), join(outer, 'link'), 'dir');
    return { outer, real, typed: join(outer, 'link', 'site') };
  }

  test('resolves a project reached through a linked parent folder', async () => {
    const { real, typed } = linkedParentProject({ 'dist/index.md': '# t' });
    ledger(real, [emitted]);
    expect(statuses((await runDoctor([typed])).checks)).toMatchObject({ 'build-evidence': 'unverified', 'artifact-ownership': 'unverified', 'emitted-artifacts': 'unverified' });
    // A build given the linked path records that spelling of its output folder.
    ledger(typed, [emitted]);
    expect(statuses((await runDoctor([typed])).checks)).toMatchObject({ 'build-evidence': 'unverified', 'emitted-artifacts': 'unverified' });
  });

  test('still refuses a project folder that is itself a link', async () => {
    const { outer, real } = linkedParentProject({});
    symlinkSync(real, join(outer, 'site'), 'dir');
    await expect(runDoctor([join(outer, 'site')])).rejects.toThrow(DoctorInvocationError);
    await expect(runDoctor([join(outer, 'site')])).rejects.toThrow(/symbolic link/);
  });

  test('tells fix to run from the project when the typed path is linked', async () => {
    const { real, typed } = linkedParentProject({ 'vercel.json': '{}' });
    const hint = async (/** @type {string} */ path) => (await runDoctor([path])).checks.find((check) => check.id === 'markdown-mime')?.hint;
    expect(await hint(typed)).toContain('from inside the project directory');
    expect(await hint(real)).toBe('run `astro-aeo fix --write`');
  });

  test('keeps a build folder reached through a link below the project unread', async () => {
    const outside = project({ 'out/index.md': '# t' });
    const root = project({});
    ledger(root, [emitted], 'link/out');
    symlinkSync(outside, join(root, 'link'), 'dir');
    const result = await runDoctor([root, '--dist', 'link/out']);
    const check = result.checks.find((entry) => entry.id === 'emitted-artifacts');
    expect(check).toMatchObject({ status: 'unverified', hint: expect.stringContaining('--dist') });
    expect(check?.message).toContain('not checked');
    expect(result.exitCode).toBe(0);
  });

  test('does not follow linked emitted artifacts even when their bytes match', async () => {
    const outside = project({ 'index.md': '# t' });
    const root = project({ 'dist/placeholder': '' });
    ledger(root, [emitted]);
    symlinkSync(join(outside, 'index.md'), join(root, 'dist/index.md'));
    const result = await runDoctor([root]);
    expect(statuses(result.checks)['emitted-artifacts']).toBe('missing');
    expect(readFileSync(join(outside, 'index.md'), 'utf8')).toBe('# t');
  });

  test('withholds artifact conclusions for malformed or linked ownership evidence', async () => {
    const root = project({ 'dist/index.md': '# t' });
    const path = join(root, '.astro/aeo-cache/ownership-v1.json');
    writeFileSync(path, '{not json');
    let result = await runDoctor([root]);
    expect(statuses(result.checks)['build-evidence']).toBe('conflicting');
    expect(statuses(result.checks)['emitted-artifacts']).toBeUndefined();
    rmSync(path);
    const outside = project({ 'ledger.json': '{not json' });
    symlinkSync(join(outside, 'ledger.json'), path);
    result = await runDoctor([root]);
    expect(statuses(result.checks)['build-evidence']).toBe('conflicting');
    expect(statuses(result.checks)['emitted-artifacts']).toBeUndefined();
  });

  test('uses writer arbitration evidence without inferring collisions from package names', async () => {
    const root = project({ 'package.json': '{"dependencies":{"astro-robots-txt":"1"}}' });
    ledger(root, [{ pathname: '/robots.txt', status: 'conflict', claimants: [{ owner: { kind: 'core', name: 'robots' }, count: 2 }] }]);
    const result = await runDoctor([root, '--json']);
    expect(statuses(result.checks)).toMatchObject({ 'artifact-ownership': 'conflicting', 'package-overlap:astro-robots-txt': 'unverified' });
    expect(result.exitCode).toBe(1);
  });
});

describe('doctor --url', () => {
  const html = '<!doctype html><html lang="en"><head><title>t</title><link rel="alternate" type="text/markdown" href="/index.md"></head><body></body></html>';

  /** A deployment that negotiates correctly in `mode`, serving `.md` as `mime`. @param {'off'|'response'|'redirect'} mode @param {string} mime */
  function deployment(mode, mime) {
    /** @type {Request[]} */
    const seen = [];
    const fetch = /** @type {typeof globalThis.fetch} */ (
      async (input, init) => {
        const request = new Request(input, init);
        seen.push(request);
        const path = new URL(request.url).pathname;
        if (path === '/index.md') return new Response('# t', { headers: { 'content-type': mime } });
        const vary = mode === 'off' ? {} : { vary: 'Accept' };
        if (mode !== 'off' && prefersMarkdown(request.headers.get('accept'))) {
          if (mode === 'redirect') return new Response(null, { status: 303, headers: { location: '/index.md', ...vary } });
          if (request.headers.get('if-none-match') === '"e"') return new Response(null, { status: 304, headers: vary });
          return new Response(request.method === 'HEAD' ? null : '# t', { headers: { 'content-type': 'text/markdown; charset=utf-8', etag: '"e"', ...vary } });
        }
        return new Response(html, { headers: { 'content-type': 'text/html', ...vary } });
      }
    );
    return { fetch, seen };
  }

  test.each(/** @type {const} */ (['off', 'response', 'redirect']))('verifies a correct deployment with negotiation %s', async (mode) => {
    const site = deployment(mode, 'text/markdown; charset=utf-8');
    const root = project({ 'netlify.toml': '' }, { negotiation: mode, adapter: mode === 'off' ? null : '@astrojs/node' });
    const result = await runDoctor([root, '--url', 'https://example.com/'], { fetch: site.fetch });
    expect(statuses(result.checks)).toMatchObject({ 'build-facts': 'unverified', 'markdown-mime': 'configured', negotiation: 'configured' });
    expect(result.checks.filter((check) => check.status === 'configured').map((check) => check.id)).toEqual(['markdown-mime', 'negotiation']);
    expect(result.exitCode).toBe(0);
    // Bounded and anonymous: a fixed request count, same origin, no credentials.
    expect(site.seen.length).toBeLessThan(40);
    for (const request of site.seen) {
      expect(new URL(request.url).origin).toBe('https://example.com');
      expect(request.headers.get('cookie')).toBeNull();
      expect(request.headers.get('authorization')).toBeNull();
    }
  });

  test('a deployment overrules correct local files', async () => {
    const root = project({ 'netlify.toml': '' }, { negotiation: 'response', adapter: '@astrojs/node' });
    await runFix([root, '--write']);
    const result = await runDoctor([root, '--url', 'https://example.com/'], { fetch: deployment('off', 'text/plain').fetch });
    expect(statuses(result.checks)).toMatchObject({ 'markdown-mime': 'conflicting', negotiation: 'conflicting' });
    expect(result.exitCode).toBe(1);
  });

  test('flags negotiation the project did not ask for', async () => {
    const result = await runDoctor([project({}), '--url', 'https://example.com/'], { fetch: deployment('response', 'text/markdown').fetch });
    expect(statuses(result.checks).negotiation).toBe('conflicting');
  });

  test.each([
    ['https://user:pw@example.com/', /without credentials/],
    ['ftp://example.com/', /http\(s\)/],
    ['not a url', /not a valid URL/],
  ])('refuses the target %s', async (url, message) => {
    await expect(runDoctor([project({}), '--url', url])).rejects.toThrow(message);
  });

  test('an unreachable or failing page is an invocation error, not a finding', async () => {
    const down = /** @type {typeof globalThis.fetch} */ (
      async () => {
        throw new Error('ECONNREFUSED');
      }
    );
    await expect(runDoctor([project({}), '--url', 'https://example.com/'], { fetch: down })).rejects.toBeInstanceOf(DoctorInvocationError);
    const notFound = /** @type {typeof globalThis.fetch} */ (async () => new Response('', { status: 404 }));
    await expect(runDoctor([project({}), '--url', 'https://example.com/'], { fetch: notFound })).rejects.toThrow(/HTTP 404/);
  });
});

describe('doctor and fix through the CLI', () => {
  test('exit codes: 1 for a missing check, 0 once fixed, 2 for a bad invocation or a refusal', () => {
    const root = project({ 'vercel.json': '{}' });
    const run = (/** @type {string[]} */ args) => spawnSync(process.execPath, [CLI_BIN, ...args], { encoding: 'utf8' });
    expect(run(['doctor', root]).status).toBe(1);
    const dry = run(['fix', root]);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain('dry run');
    expect(run(['fix', root, '--write']).status).toBe(0);
    const doctor = run(['doctor', root, '--json']);
    expect(doctor.status).toBe(0);
    expect(JSON.parse(doctor.stdout).checks.map((/** @type {any} */ check) => check.status)).toEqual(['unverified', 'unverified', 'unverified']);
    expect(run(['doctor', root, '--bogus']).status).toBe(2);
    expect(run(['doctor', 'no-such-dir']).status).toBe(2);
    expect(run(['fix', root, '--provider', 'fastly']).status).toBe(2);
    expect(run(['doctor', root, '--provider', 'fastly']).status).toBe(2);
    const refused = run(['fix', project({})]);
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('no supported provider configuration');
  });
});
