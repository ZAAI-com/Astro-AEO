// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';
import { run } from './cli.js';
import { findRepository, readRecipeIndex } from './templates.js';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = fileURLToPath(new URL('./create-astro-aeo.js', import.meta.url));
const repository = await findRepository(PACKAGE_ROOT);
const scratch = await mkdtemp(join(tmpdir(), 'create-astro-aeo-cli-'));
after(() => rm(scratch, { recursive: true, force: true }));

/**
 * Runs the CLI in-process with collected output.
 *
 * @param {string[]} argv
 * @param {{ cwd?: string, tty?: boolean, answers?: string[], env?: NodeJS.ProcessEnv }} [options]
 */
async function cli(argv, { cwd = scratch, tty = false, answers = [], env = {} } = {}) {
  let out = '';
  let err = '';
  const stdin = Object.assign(new PassThrough(), { isTTY: tty });
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      // Answer the next question once the prompt, which ends in ") ", is shown.
      if (String(chunk).endsWith(') ') && answers.length > 0) {
        const answer = answers.shift();
        setImmediate(() => stdin.write(`${answer}\n`));
      }
      done();
    },
  });
  const stderr = new Writable({
    write(chunk, _encoding, done) {
      err += chunk;
      done();
    },
  });
  const code = await run(argv, { cwd, env, stdin, stdout, stderr, packageRoot: PACKAGE_ROOT });
  return { code, out, err };
}

/** @param {string} directory */
async function filesBelow(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
    .sort();
}

/** @param {string} directory */
function gitTracked(directory) {
  const result = spawnSync('git', ['ls-files', '-z', '--', '.'], {
    cwd: directory,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split('\0').filter(Boolean).sort();
}

describe('information', () => {
  test('--list prints every template on one line', async () => {
    const { code, out } = await cli(['--list']);
    assert.equal(code, 0);
    const lines = out.trimEnd().split('\n');
    describe('targets inside the clone', () => {
      const ROOT = join(repository.recipesDir, '..');
      const probe = `inside-probe-${process.pid}`;
      // Only a broken refusal writes these; remove them so the clone stays clean either way.
      after(async () => {
        for (const path of [join(ROOT, probe), join(ROOT, 'recipes', probe)]) await rm(path, { recursive: true, force: true });
      });
      /** @param {string} shown */
      const refusal = (shown) => `create-astro-aeo: ${shown} is inside the Astro-AEO repository; choose a folder outside it, for example ../my-site\n`;

      test('a relative name from a folder inside the clone is refused, with --force and --dry-run too', async () => {
        for (const extra of [[], ['--force'], ['--dry-run'], ['--install']]) {
          for (const cwd of [ROOT, join(ROOT, 'recipes')]) {
            const { code, out, err } = await cli([probe, '--template', 'blog', '--yes', ...extra], { cwd });
            assert.equal(code, 1, `${cwd} ${extra}`);
            assert.equal(err, refusal(probe));
            assert.equal(out, '');
            assert.equal(existsSync(join(cwd, probe)), false);
          }
        }
      });

      test('an absolute path below the clone, or the clone itself, is refused', async () => {
        const below = join(ROOT, 'recipes', probe);
        const refused = await cli([below, '--template', 'blog', '--yes']);
        assert.equal(refused.code, 1);
        assert.equal(refused.err, refusal(below));
        assert.equal(existsSync(below), false);
        // --dry-run, so a broken refusal could never overwrite the clone's own files.
        for (const [argv, cwd, shown] of [
          [[ROOT], scratch, ROOT],
          [['.'], ROOT, '.'],
          [['packages'], ROOT, 'packages'],
        ]) {
          const { code, err } = await cli([...argv, '--template', 'blog', '--yes', '--force', '--dry-run'], { cwd });
          assert.equal(code, 1, shown);
          assert.equal(err, refusal(shown));
        }
      });

      test('a symbolic link that leads into the clone is refused', async () => {
        const link = join(scratch, 'into-clone');
        await symlink(join(ROOT, 'recipes'), link, 'dir');
        for (const folder of [`into-clone/${probe}`, 'into-clone']) {
          const { code, err } = await cli([folder, '--template', 'blog', '--yes', '--force']);
          assert.equal(code, 1, folder);
          assert.equal(err, refusal(folder));
        }
        assert.equal(existsSync(join(ROOT, 'recipes', probe)), false);
        await rm(link);
      });

      test('a sibling of the clone and a temporary folder are accepted', async () => {
        const sibling = await cli([`../${probe}`, '--template', 'blog', '--yes', '--dry-run'], { cwd: ROOT });
        assert.equal(sibling.code, 0, sibling.err);
        assert.match(sibling.out, /^Dry run: would create /);
        assert.equal(existsSync(join(ROOT, '..', probe)), false);
        const temporary = await cli(['fresh', '--template', 'blog', '--yes']);
        assert.equal(temporary.code, 0, temporary.err);
        assert.ok(existsSync(join(scratch, 'fresh', 'package.json')));
        await rm(join(scratch, 'fresh'), { recursive: true });
      });
    });

    const entries = await readRecipeIndex(repository.recipesDir);
    assert.equal(lines.length, entries.length);
    for (const [index, entry] of entries.entries()) {
      assert.match(lines[index], new RegExp(`^${entry.name} +${entry.description}$`));
    }
  });

  test('--help prints the usage block, --version the astro-aeo version it pins', async () => {
    const help = await cli(['--help']);
    assert.equal(help.code, 0);
    assert.match(help.out, /^Usage:\n/);
    const version = await cli(['--version']);
    const pkg = JSON.parse(await readFile(join(repository.recipesDir, '..', 'packages', 'astro-aeo', 'package.json'), 'utf8'));
    assert.equal(version.code, 0);
    assert.equal(version.out, `${pkg.version}\n`);
    assert.notEqual(pkg.version, '0.0.0');
  });
});

describe('refusals', () => {
  test('an unknown template or a path as a template', async () => {
    for (const template of ['nope', '../recipes/blog', '/tmp/blog']) {
      const { code, err } = await cli(['site', '--template', template, '--yes']);
      assert.equal(code, 1);
      assert.match(err, /unknown template/);
      assert.match(err, /choose one of: marketing, blog/);
    }
    assert.deepEqual(await readdir(scratch), []);
  });

  test('a missing folder without a terminal, or with --yes, fails instead of waiting', async () => {
    for (const argv of [[], ['--yes'], ['--template', 'blog', '--no-install']]) {
      const { code, err } = await cli(argv);
      assert.equal(code, 1);
      assert.match(err, /missing the project folder/);
    }
    // --yes wins over a terminal.
    assert.match((await cli(['--yes'], { tty: true })).err, /missing the project folder/);
  });

  test('a path below a file', async () => {
    await writeFile(join(scratch, 'plain-file'), 'x');
    const { code, err } = await cli(['plain-file/site', '--template', 'blog', '--yes']);
    assert.equal(code, 1);
    assert.equal(err, 'create-astro-aeo: plain-file/site exists and is not a folder\n');
    await rm(join(scratch, 'plain-file'));
  });

  test('a folder that is not empty, unless --force is given', async () => {
    const target = join(scratch, 'occupied');
    await mkdir(target);
    await writeFile(join(target, 'keep.txt'), 'mine');
    const refused = await cli(['occupied', '--template', 'blog']);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /occupied is not empty \(keep\.txt\); choose another folder or pass --force/);
    assert.deepEqual(await readdir(target), ['keep.txt']);

    const forced = await cli(['occupied', '--template', 'blog', '--force']);
    assert.equal(forced.code, 0, forced.err);
    assert.equal(await readFile(join(target, 'keep.txt'), 'utf8'), 'mine');
    assert.ok((await readdir(target)).includes('astro.config.mjs'));
    await rm(target, { recursive: true });
  });

  test('bad arguments point to --help', async () => {
    const { code, err } = await cli(['--bogus']);
    assert.equal(code, 1);
    assert.match(err, /Pass --help for usage/);
  });
});

describe('--dry-run', () => {
  test('lists what it would write and writes nothing', async () => {
    const { code, out } = await cli(['dry', '--template', 'emdash-blog', '--install', '--dry-run']);
    assert.equal(code, 0);
    assert.match(out, /would create dry \(package "dry"\) from the emdash-blog template/);
    assert.match(out, /^ {2}\.gitignore$/m);
    assert.match(out, /^ {2}seed\/seed\.json$/m);
    assert.match(out, /Then would run: npm install/);
    assert.deepEqual(await readdir(scratch), []);
  });

  test('still refuses a folder that is not empty', async () => {
    const target = join(scratch, 'busy');
    await mkdir(target);
    await writeFile(join(target, 'x'), '');
    assert.equal((await cli(['busy', '--dry-run', '--yes'])).code, 1);
    await rm(target, { recursive: true });
  });
});

const entries = await readRecipeIndex(repository.recipesDir);
const { version } = JSON.parse(await readFile(join(repository.recipesDir, '..', 'packages', 'astro-aeo', 'package.json'), 'utf8'));

describe('scaffolding', () => {
  for (const entry of entries) {
    test(`${entry.name}: the files git tracks, a named package and a pinned astro-aeo`, async () => {
      const folder = `New ${entry.name}`;
      const { code, out, err } = await cli([folder, '--template', entry.name, '--yes']);
      assert.equal(code, 0, err);
      const target = join(scratch, folder);
      const recipe = join(repository.recipesDir, entry.name);
      const tracked = gitTracked(recipe);
      assert.deepEqual(await filesBelow(target), tracked);
      // Byte for byte, except package.json (below) and Markdown whose links leave the recipe:
      // those links become GitHub URLs (templates.test.js), so only the path is compared there.
      for (const file of tracked.filter((path) => path !== 'package.json')) {
        const original = await readFile(join(recipe, file));
        if (/\.mdx?$/.test(file) && /\]\(\.\.\//.test(String(original))) continue;
        assert.ok((await readFile(join(target, file))).equals(original), file);
      }
      const original = JSON.parse(await readFile(join(recipe, 'package.json'), 'utf8'));
      const scaffolded = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
      assert.equal(scaffolded.name, `new-${entry.name}`);
      assert.equal(scaffolded.dependencies['astro-aeo'], `^${version}`);
      assert.deepEqual(Object.keys(scaffolded), Object.keys(original));
      assert.deepEqual(
        {
          ...scaffolded,
          name: original.name,
          dependencies: {
            ...scaffolded.dependencies,
            'astro-aeo': original.dependencies['astro-aeo'],
          },
        },
        original,
      );
      // Next steps, for npm because no user agent is set.
      assert.match(out, /Next steps:\n {2}cd "New .+"\n {2}npm install\n/);
      assert.match(out, /npm run build/);
      assert.match(out, /npm run audit/);
      if (entry.database) assert.match(out, /db:setup|EmDash database/);
      else assert.doesNotMatch(out, /EmDash database/);
      await rm(target, { recursive: true });
    });
  }

  test('defaults to marketing with --yes, and names the next steps for pnpm', async () => {
    const { code, out } = await cli(['quick', '--yes'], {
      env: { npm_config_user_agent: 'pnpm/11.17.0 npm/? node/v24.15.0 darwin arm64' },
    });
    assert.equal(code, 0);
    assert.match(out, /from the marketing template/);
    assert.match(out, /^ {2}pnpm install$/m);
    assert.match(out, /pnpm run build/);
    await rm(join(scratch, 'quick'), { recursive: true });
  });

  test('EmDash next steps create the database first', async () => {
    const node = await cli(['shop', '--template', 'emdash', '--yes'], {
      env: { npm_config_user_agent: 'yarn/4.9.2 npm/? node/v24.15.0 linux x64' },
    });
    assert.match(node.out, /yarn install\n {2}yarn db:setup +# create the EmDash database/);
    const cloudflare = await cli(['edge', '--template', 'emdash-cloudflare', '--yes']);
    assert.match(cloudflare.out, /EmDash database\. README\.md \("Run it locally"\)/);
    await rm(join(scratch, 'shop'), { recursive: true });
    await rm(join(scratch, 'edge'), { recursive: true });
  });

  test('asks for what no option settles in a terminal', async () => {
    const { code, out, err } = await cli([], { tty: true, answers: ['asked', '2', 'n'] });
    assert.equal(code, 0, err);
    assert.match(out, /Where should the new project go\? \(astro-aeo-site\) /);
    assert.match(out, /Which template\?\n {2} 1\. marketing/);
    assert.match(out, /Install dependencies with npm\? \(Y\/n\) /);
    assert.match(out, /Created asked \(package "asked"\) from the blog template/);
    await rm(join(scratch, 'asked'), { recursive: true });
  });

  test('names a folder outside the current one by its absolute path', async () => {
    const elsewhere = join(scratch, 'elsewhere');
    const inner = join(scratch, 'inner');
    await mkdir(inner);
    const { code, out } = await cli([elsewhere, '--template', 'blog', '--yes'], { cwd: inner });
    assert.equal(code, 0);
    assert.ok(out.includes(`Created ${elsewhere} (package "elsewhere")`), out);
    assert.ok(out.includes(`  cd ${elsewhere}\n`), out);
    await rm(elsewhere, { recursive: true });
    await rm(inner, { recursive: true });
  });

  test('scaffolds into the current folder when it is "."', async () => {
    const here = join(scratch, 'Here Site');
    await mkdir(here);
    const { code, out } = await cli(['.', '--template', 'blog', '--yes'], { cwd: here });
    assert.equal(code, 0);
    assert.doesNotMatch(out, / cd /);
    assert.equal(JSON.parse(await readFile(join(here, 'package.json'), 'utf8')).name, 'here-site');
    await rm(here, { recursive: true });
  });
});

describe('the command', () => {
  test('never waits for input without a terminal', () => {
    // stdin is an open pipe that never ends: a prompt would hang until the timeout.
    const result = spawnSync(process.execPath, [BIN], {
      cwd: scratch,
      encoding: 'utf8',
      timeout: 20_000,
      stdio: 'pipe',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing the project folder/);
  });

  test('installs with the detected package manager, given an argument array', {
    skip: process.platform === 'win32',
  }, async () => {
    const bin = join(scratch, 'fake-bin');
    await mkdir(bin);
    const fake = join(bin, 'pnpm');
    await writeFile(fake, '#!/bin/sh\nprintf "%s|" "$@" > installed-with.txt\n');
    await chmod(fake, 0o755);
    const result = spawnSync(process.execPath, [BIN, 'Installed Site', '--template', 'blog', '--install'], {
      cwd: scratch,
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        npm_config_user_agent: 'pnpm/11.17.0 npm/? node/v24 linux x64',
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(join(scratch, 'Installed Site', 'installed-with.txt'), 'utf8'), 'install|');
    assert.match(result.stdout, /Installing dependencies with pnpm/);
    assert.doesNotMatch(result.stdout, /^ {2}pnpm install$/m);
    await rm(join(scratch, 'Installed Site'), { recursive: true });
    await rm(bin, { recursive: true });
  });

  test('reports a failed install and exits non-zero, keeping the project', {
    skip: process.platform === 'win32',
  }, async () => {
    const bin = join(scratch, 'failing-bin');
    await mkdir(bin);
    await writeFile(join(bin, 'bun'), '#!/bin/sh\nexit 3\n');
    await chmod(join(bin, 'bun'), 0o755);
    const result = spawnSync(process.execPath, [BIN, 'broken', '--template', 'blog', '--install'], {
      cwd: scratch,
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        npm_config_user_agent: 'bun/1.4.5',
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /bun install failed \(3\); the project is in broken/);
    assert.ok((await readdir(join(scratch, 'broken'))).includes('package.json'));
    await rm(join(scratch, 'broken'), { recursive: true });
    await rm(bin, { recursive: true });
  });
});
