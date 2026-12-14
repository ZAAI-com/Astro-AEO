import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PACKAGE_ROOT } from './paths.mjs';
import { installedBin, npmCommand, pnpmCommand } from './commands.mjs';

describe('installedBin', () => {
  /** @type {string} */
  let root;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-aeo-installed-bin-'));
    for (const [name, bin] of [
      ['single', './cli.js'],
      ['several', { first: 'bin/first.js', second: 'bin/second.mjs' }],
      ['none', undefined],
    ]) {
      await mkdir(join(root, 'node_modules', name), { recursive: true });
      await writeFile(join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, bin }));
    }
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  test('resolves a string bin and a named entry of a bin object', () => {
    expect(installedBin(root, 'single')).toBe(join(root, 'node_modules', 'single', 'cli.js'));
    expect(installedBin(root, 'several', 'second')).toBe(join(root, 'node_modules', 'several', 'bin', 'second.mjs'));
  });

  test('fails clearly when the package has no such bin', () => {
    expect(() => installedBin(root, 'several')).toThrow('several in');
    expect(() => installedBin(root, 'none')).toThrow('has no "none" bin');
  });

  test('finds the installed Astro, wrangler and cf entries the release scripts and tests run', () => {
    for (const [name, expected] of [
      ['astro', /node_modules[\\/]astro[\\/].+\.[cm]?js$/],
      ['wrangler', /node_modules[\\/]wrangler[\\/]bin[\\/]wrangler\.js$/],
      ['cf', /node_modules[\\/]cf[\\/]bin[\\/]cf$/],
    ]) {
      const bin = installedBin(PACKAGE_ROOT, name);
      expect(bin).toMatch(expected);
      const result = spawnSync(process.execPath, [bin, '--version'], { cwd: PACKAGE_ROOT, encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
      expect(result.status, `${name} --version: ${result.stderr}`).toBe(0);
    }
  });
});

describe('pnpmCommand', () => {
  test('runs the JavaScript entry of the pnpm that started the script with this Node', () => {
    for (const entry of ['/home/me/.cache/node/corepack/v1/pnpm/11.0.0/bin/pnpm.mjs', '/usr/lib/node_modules/pnpm/bin/pnpm.cjs', 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\pnpm\\bin\\pnpm.cjs']) {
      expect(pnpmCommand(['run', 'check'], { npm_execpath: entry })).toEqual([process.execPath, [entry, 'run', 'check']]);
    }
  });

  test('keeps pnpm from PATH without a JavaScript pnpm entry', () => {
    for (const env of [{}, { npm_execpath: '' }, { npm_execpath: '/usr/local/bin/pnpm' }, { npm_execpath: 'C:\\pnpm\\pnpm.exe' }, { npm_execpath: '/usr/lib/node_modules/npm/bin/npm-cli.js' }, { npm_execpath: '/usr/lib/node_modules/yarn/bin/yarn.js' }]) {
      expect(pnpmCommand(['test'], env)).toEqual(['pnpm', ['test']]);
    }
  });
});

describe('npmCommand', () => {
  /** @type {string} */
  let root;
  /** @param {string} path @param {string} [content] */
  const file = async (path, content = '') => {
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, content);
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'astro-aeo-npm-command-'));
    // macOS and Linux installers: bin/npm links to lib/node_modules/npm/bin/npm-cli.js.
    await file(join(root, 'unix', 'bin', 'node'));
    await file(join(root, 'unix', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
    // Windows may refuse to create a link (EPERM), and only the tests skipped there read it.
    if (process.platform !== 'win32') await symlink(join('..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(root, 'unix', 'bin', 'npm'));
    // Windows installer: npm.cmd and node_modules/npm beside node.exe.
    await file(join(root, 'windows', 'node.exe'));
    await file(join(root, 'windows', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
    await file(join(root, 'windows', 'npm.cmd'));
    // Another npm earlier on PATH (a version manager shim), and a Node with no npm beside it.
    await file(join(root, 'manager', 'npm'));
    await file(join(root, 'manager', 'npm.cmd'));
    // A Windows shim that a shell would run before the npm.cmd beside node.exe.
    await file(join(root, 'shim', 'npm.exe'));
    await file(join(root, 'bare', 'bin', 'node'));
    await mkdir(join(root, 'empty'));
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  test.skipIf(process.platform === 'win32')('runs the npm bundled with Node when PATH finds that same npm (macOS and Linux layout)', () => {
    const execPath = join(root, 'unix', 'bin', 'node');
    const entry = join(root, 'unix', 'bin', '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const env = { PATH: [join(root, 'empty'), join(root, 'unix', 'bin')].join(':') };
    expect(npmCommand(['pack', '--json'], { env, execPath, platform: 'linux' })).toEqual([execPath, [entry, 'pack', '--json']]);
  });

  test('runs the npm bundled with Node when PATH finds npm.cmd beside node.exe (Windows layout)', () => {
    const execPath = join(root, 'windows', 'node.exe');
    const entry = join(root, 'windows', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    expect(npmCommand(['pack'], { env: { Path: join(root, 'windows') }, execPath, platform: 'win32' })).toEqual([execPath, [entry, 'pack']]);
  });

  test.skipIf(process.platform === 'win32')('keeps npm from PATH when PATH finds another npm, none, or Node has no npm beside it', () => {
    const unix = { execPath: join(root, 'unix', 'bin', 'node'), platform: /** @type {NodeJS.Platform} */ ('linux') };
    for (const context of [
      { ...unix, env: { PATH: [join(root, 'manager'), join(root, 'unix', 'bin')].join(':') } },
      { ...unix, env: { PATH: join(root, 'empty') } },
      { ...unix, env: {} },
      { execPath: join(root, 'bare', 'bin', 'node'), platform: /** @type {NodeJS.Platform} */ ('linux'), env: { PATH: join(root, 'unix', 'bin') } },
    ]) {
      expect(npmCommand(['view'], context)).toEqual(['npm', ['view']]);
    }
  });

  // The platform is injected and the PATH uses ';', so these run on every host, Windows included.
  test('keeps npm from PATH when an earlier PATH folder holds another npm.cmd (Windows layout)', () => {
    const execPath = join(root, 'windows', 'node.exe');
    expect(npmCommand(['view'], { env: { Path: [join(root, 'manager'), join(root, 'windows')].join(';') }, execPath, platform: 'win32' })).toEqual(['npm', ['view']]);
  });

  test('keeps npm from PATH when an earlier PATH folder holds npm.exe (Windows layout)', () => {
    const execPath = join(root, 'windows', 'node.exe');
    expect(npmCommand(['pack'], { env: { Path: [join(root, 'shim'), join(root, 'windows')].join(';') }, execPath, platform: 'win32' })).toEqual(['npm', ['pack']]);
  });

  test.skipIf(process.platform === 'win32')('runs the same npm version as npm from PATH on this machine', () => {
    const [command, args] = npmCommand(['--version']);
    const resolved = spawnSync(command, args, { encoding: 'utf8' });
    const fromPath = spawnSync('npm', ['--version'], { encoding: 'utf8' });
    expect(resolved.status).toBe(0);
    expect(resolved.stdout.trim()).toBe(fromPath.stdout.trim());
  });
});
