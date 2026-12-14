// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { FALLBACK_NAME, assertSafePath, assertSameFile, insideFolder, inspectTarget, projectFiles, sanitizePackageName, writeFileAt, writeProject } from './scaffold.js';

const scratch = await mkdtemp(join(tmpdir(), 'create-astro-aeo-scaffold-'));
after(() => rm(scratch, { recursive: true, force: true }));

/**
 * The stats of a handle opened at `path` with an open that follows a symbolic link there, as
 * every open on Windows does.
 * @param {string} path
 */
async function openedStats(path) {
  const handle = await open(path, 'r');
  try {
    return await handle.stat({ bigint: true });
  } finally {
    await handle.close();
  }
}

describe('sanitizePackageName', () => {
  test('keeps a valid name', () => {
    assert.equal(sanitizePackageName('my-site'), 'my-site');
    assert.equal(sanitizePackageName('site.v2_final~x'), 'site.v2_final~x');
  });

  test('lowercases and replaces what npm does not allow', () => {
    assert.equal(sanitizePackageName('My Site'), 'my-site');
    assert.equal(sanitizePackageName('  Café & Bar!  '), 'caf-bar');
    assert.equal(sanitizePackageName('a///b'), 'a-b');
    assert.equal(sanitizePackageName('@scope/name'), 'scope-name');
  });

  test('drops leading dots and underscores, and trailing separators', () => {
    assert.equal(sanitizePackageName('.hidden'), 'hidden');
    assert.equal(sanitizePackageName('__site__'), 'site');
    assert.equal(sanitizePackageName('-site-'), 'site');
  });

  test('falls back when nothing usable remains or the name is reserved', () => {
    for (const folder of ['', '...', '!!!', '日本', 'node_modules', 'favicon.ico']) {
      assert.equal(sanitizePackageName(folder), FALLBACK_NAME, folder);
    }
  });

  test('stays within 214 characters', () => {
    assert.equal(sanitizePackageName('a'.repeat(300)).length, 214);
  });
});

describe('inspectTarget', () => {
  test('tells a missing, empty, non-empty folder and a file apart', async () => {
    assert.equal((await inspectTarget(join(scratch, 'missing'))).state, 'missing');
    const empty = join(scratch, 'empty');
    await mkdir(join(empty, '.git'), { recursive: true });
    assert.equal((await inspectTarget(empty)).state, 'empty');
    const full = join(scratch, 'full');
    await mkdir(full);
    await writeFile(join(full, 'notes.txt'), 'x');
    assert.deepEqual(await inspectTarget(full), { state: 'not-empty', entries: ['notes.txt'] });
    await writeFile(join(scratch, 'file'), 'x');
    assert.equal((await inspectTarget(join(scratch, 'file'))).state, 'not-a-folder');
  });
});

describe('insideFolder', () => {
  test('compares real locations, through the nearest existing parent of a missing path', async () => {
    const folder = join(scratch, 'clone');
    await mkdir(join(folder, 'examples'), { recursive: true });
    await symlink(join(folder, 'examples'), join(scratch, 'link-into-clone'), 'dir');
    for (const path of [folder, join(folder, 'examples'), join(folder, 'new', 'deeper'), join(scratch, 'link-into-clone'), join(scratch, 'link-into-clone', 'new')]) {
      assert.equal(await insideFolder(folder, path), true, path);
    }
    for (const path of [scratch, join(scratch, 'clone-sibling'), join(scratch, 'clone-sibling', 'new'), join(folder, '..', 'other')]) {
      assert.equal(await insideFolder(folder, path), false, path);
    }
    // Below a file: placed through the file, so the caller can still say it is not a folder.
    await writeFile(join(folder, 'notes.txt'), 'x');
    assert.equal(await insideFolder(folder, join(folder, 'notes.txt', 'new')), true);
  });
});

describe('projectFiles', () => {
  const template = [
    { path: '.gitignore', data: Buffer.from('dist/\n') },
    { path: 'README.md', data: Buffer.from('# Example\n') },
    {
      path: 'package.json',
      data: Buffer.from(`${JSON.stringify({ name: 'astro-aeo-example-blog', private: true, dependencies: { 'astro-aeo': '^2.0.1' } }, null, 2)}\n`),
    },
  ];

  test('names the package, leaving every other file alone', () => {
    const files = projectFiles(template, { name: 'my-site' });
    assert.deepEqual(
      files.map((file) => file.path),
      ['.gitignore', 'README.md', 'package.json'],
    );
    assert.equal(files[0].data, template[0].data);
    assert.equal(files[1].data, template[1].data);
    assert.deepEqual(JSON.parse(String(files[2].data)), {
      name: 'my-site',
      private: true,
      dependencies: { 'astro-aeo': '^2.0.1' },
    });
  });
});

describe('writeProject', () => {
  test('refuses template paths that leave the project', () => {
    for (const path of ['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'a\\b', 'a//b', './a', '']) {
      assert.throws(() => assertSafePath(path), /outside the project/, path);
    }
    assert.doesNotThrow(() => assertSafePath('src/pages/[slug].astro'));
  });

  test('writes nested files into a new folder', async () => {
    const target = join(scratch, 'written');
    await writeProject(target, [
      { path: 'a.txt', data: Buffer.from('a') },
      { path: 'src/pages/index.astro', data: Buffer.from('b') },
    ]);
    assert.deepEqual((await readdir(target, { recursive: true })).sort(), ['a.txt', 'src', 'src/pages', 'src/pages/index.astro']);
    assert.equal(await readFile(join(target, 'src/pages/index.astro'), 'utf8'), 'b');
  });

  test('never writes through a symbolic link that leads outside the folder', async () => {
    const outside = join(scratch, 'outside');
    await mkdir(outside);
    const target = join(scratch, 'linked');
    await mkdir(target);
    await symlink(outside, join(target, 'src'), 'dir');
    for (const path of ['src/index.astro', 'src/pages/index.astro', 'src/pages/blog/first-post.astro']) {
      await assert.rejects(writeProject(target, [{ path, data: Buffer.from('x') }]), /leads outside/, path);
    }
    // No folder was created through the link either.
    assert.deepEqual(await readdir(outside), []);
    await writeFile(join(outside, 'victim.txt'), 'safe');
    await symlink(join(outside, 'victim.txt'), join(target, 'victim.txt'));
    await assert.rejects(writeProject(target, [{ path: 'victim.txt', data: Buffer.from('x') }]), /other than a file/);
    assert.deepEqual(await readdir(outside), ['victim.txt']);
    assert.equal(await readFile(join(outside, 'victim.txt'), 'utf8'), 'safe');
  });

  // writeFileAt is the open that writeProject ends with; called alone it shows that the open
  // itself refuses a link planted after writeProject's checks, not only those checks.
  test('refuses at the open a symbolic link planted after the checks', { skip: process.platform === 'win32' && 'Windows has no O_NOFOLLOW' }, async () => {
    const outside = join(scratch, 'outside-open');
    await mkdir(outside);
    await writeFile(join(outside, 'victim.txt'), 'safe');
    const target = join(scratch, 'open-linked');
    await mkdir(target);
    await symlink(join(outside, 'victim.txt'), join(target, 'victim.txt'));
    await symlink(join(outside, 'missing.txt'), join(target, 'dangling.txt'));
    await assert.rejects(writeFileAt('victim.txt', join(target, 'victim.txt'), Buffer.from('x')), /victim\.txt: something other than a file is there/);
    await assert.rejects(writeFileAt('dangling.txt', join(target, 'dangling.txt'), Buffer.from('x')), /dangling\.txt: something other than a file is there/);
    assert.equal(await readFile(join(outside, 'victim.txt'), 'utf8'), 'safe');
    assert.deepEqual(await readdir(outside), ['victim.txt']);
  });

  // On Windows the open follows a link at the file's name, so the check after the open is what
  // refuses a link planted between writeProject's checks and the open. Fed the stats of a handle
  // opened through such a link, it shows that case on every platform.
  test('refuses after the open a name that no longer holds the opened file', async () => {
    const outside = join(scratch, 'outside-same');
    await mkdir(outside);
    const victim = join(outside, 'victim.txt');
    await writeFile(victim, 'safe');
    const target = join(scratch, 'same-file');
    await mkdir(target);
    const destination = join(target, 'victim.txt');
    await symlink(victim, destination);
    const throughLink = await openedStats(destination);
    await assert.rejects(assertSameFile('victim.txt', destination, throughLink), /victim\.txt: something other than a file is there/);
    await rm(destination);
    await writeFile(destination, 'other');
    await assert.rejects(assertSameFile('victim.txt', destination, throughLink), /victim\.txt: the file there changed while it was opened/);
    await assertSameFile('victim.txt', destination, await openedStats(destination));
    await rm(destination);
    await assert.rejects(assertSameFile('victim.txt', destination, throughLink), /victim\.txt: something other than a file is there/);
    assert.equal(await readFile(victim, 'utf8'), 'safe');
  });

  // The same race through writeFileAt itself: another file is renamed over the name right after the
  // open, so only the check the writer makes before truncating can refuse it.
  test('writeFileAt refuses, before truncating, a name swapped to another file after the open', async (t) => {
    const target = join(scratch, 'swapped-after-open');
    await mkdir(target);
    const destination = join(target, 'victim.txt');
    await writeFile(destination, 'opened');
    await writeFile(join(target, 'swap.txt'), 'swapped in');
    const probe = await open(destination, 'r');
    const FileHandle = Object.getPrototypeOf(probe);
    await probe.close();
    const stat = FileHandle.stat;
    t.mock.method(FileHandle, 'stat', async function (/** @type {any[]} */ ...args) {
      const stats = await stat.apply(this, args);
      await rename(join(target, 'swap.txt'), destination);
      return stats;
    });
    const truncate = t.mock.method(FileHandle, 'truncate');
    await assert.rejects(writeFileAt('victim.txt', destination, Buffer.from('x')), /victim\.txt: the file there changed while it was opened/);
    assert.equal(truncate.mock.callCount(), 0);
    assert.equal(await readFile(destination, 'utf8'), 'swapped in');
  });

  test('refuses at the open a hard link planted after the checks, before truncating it', async () => {
    const outside = join(scratch, 'outside-open-hard');
    await mkdir(outside);
    await writeFile(join(outside, 'victim.txt'), 'safe');
    const target = join(scratch, 'open-hard-linked');
    await mkdir(target);
    await link(join(outside, 'victim.txt'), join(target, 'README.md'));
    await assert.rejects(writeFileAt('README.md', join(target, 'README.md'), Buffer.from('x')), /README\.md: the file there is also linked from elsewhere/);
    assert.equal(await readFile(join(outside, 'victim.txt'), 'utf8'), 'safe');
  });

  // Without O_NONBLOCK the open waits for a reader. The timer bounds the wait: it opens the pipe
  // for reading, which releases a waiting open (so the run never hangs), and fails the test.
  test('refuses at the open a named pipe with no reader, without waiting for one', { skip: process.platform === 'win32' && 'Windows has no mkfifo' }, async (t) => {
    const target = join(scratch, 'open-fifo');
    await mkdir(target);
    const fifo = join(target, 'README.md');
    try {
      execFileSync('mkfifo', [fifo], { stdio: 'ignore' });
    } catch {
      t.skip('mkfifo is not available');
      return;
    }
    /** @type {import('node:fs/promises').FileHandle | undefined} */
    let reader;
    let waited = false;
    const timer = setTimeout(async () => {
      waited = true;
      reader = await open(fifo, constants.O_RDONLY | constants.O_NONBLOCK);
    }, 2000);
    try {
      await assert.rejects(writeFileAt('README.md', fifo, Buffer.from('x')), /README\.md: something other than a file is there/);
    } finally {
      clearTimeout(timer);
      await reader?.close();
    }
    assert.equal(waited, false, 'the open waited for a reader');
  });

  test('replaces a shorter or longer file at the open, and creates a missing one', async () => {
    const target = join(scratch, 'open-plain');
    await mkdir(target);
    await writeFile(join(target, 'short.txt'), 'old');
    await writeFileAt('short.txt', join(target, 'short.txt'), Buffer.from('new longer content'));
    await writeFile(join(target, 'long.txt'), 'a much longer old content');
    await writeFileAt('long.txt', join(target, 'long.txt'), Buffer.from('new'));
    await writeFileAt('new.txt', join(target, 'new.txt'), Buffer.from('fresh'));
    assert.equal(await readFile(join(target, 'short.txt'), 'utf8'), 'new longer content');
    assert.equal(await readFile(join(target, 'long.txt'), 'utf8'), 'new');
    assert.equal(await readFile(join(target, 'new.txt'), 'utf8'), 'fresh');
  });

  test('never writes through a hard link to a file outside the folder', async () => {
    const outside = join(scratch, 'outside-hard');
    await mkdir(outside);
    await writeFile(join(outside, 'victim.txt'), 'safe');
    const target = join(scratch, 'hard-linked');
    await mkdir(target);
    await link(join(outside, 'victim.txt'), join(target, 'README.md'));
    await assert.rejects(
      writeProject(target, [
        { path: 'a.txt', data: Buffer.from('a') },
        { path: 'README.md', data: Buffer.from('template') },
      ]),
      /README\.md: the file there is also linked from elsewhere/,
    );
    assert.equal(await readFile(join(outside, 'victim.txt'), 'utf8'), 'safe');
    assert.deepEqual(await readdir(target), ['README.md']);
  });

  test('refuses a template path that leaves the folder before it creates the folder', async () => {
    const target = join(scratch, 'never-created');
    await assert.rejects(writeProject(target, [{ path: '../escape.txt', data: Buffer.from('x') }]), /outside the project/);
    assert.equal((await readdir(scratch)).includes('never-created'), false);
  });

  test('checks every file before it writes the first', async () => {
    const outside = join(scratch, 'outside-late');
    await mkdir(outside);
    const target = join(scratch, 'late');
    await mkdir(target);
    await writeFile(join(target, 'README.md'), 'mine');
    await symlink(outside, join(target, 'src'), 'dir');
    const files = [
      { path: 'README.md', data: Buffer.from('template') },
      { path: 'astro.config.mjs', data: Buffer.from('x') },
      { path: 'src/pages/index.astro', data: Buffer.from('x') },
    ];
    await assert.rejects(writeProject(target, files), /leads outside/);
    assert.deepEqual((await readdir(target)).sort(), ['README.md', 'src']);
    assert.equal(await readFile(join(target, 'README.md'), 'utf8'), 'mine');
    assert.deepEqual(await readdir(outside), []);
  });

  test('refuses a file, or a symbolic link that leads nowhere, where a folder is needed', async () => {
    const outside = join(scratch, 'outside-dangling');
    await mkdir(outside);
    const target = join(scratch, 'blocked');
    await mkdir(target);
    await writeFile(join(target, 'src'), 'mine');
    await symlink(join(outside, 'missing'), join(target, 'lib'), 'dir');
    await symlink('loop', join(target, 'loop'));
    for (const [path, blocker] of [
      ['src/pages/index.astro', 'src'],
      ['lib/x.js', 'lib'],
      ['lib/deeper/x.js', 'lib'],
      ['loop/x.js', 'loop'],
    ]) {
      await assert.rejects(
        writeProject(target, [
          { path: 'a.txt', data: Buffer.from('a') },
          { path, data: Buffer.from('x') },
        ]),
        new RegExp(`${path}: ${blocker} is not a folder`),
        path,
      );
    }
    assert.deepEqual((await readdir(target)).sort(), ['lib', 'loop', 'src']);
    assert.equal(await readFile(join(target, 'src'), 'utf8'), 'mine');
    assert.deepEqual(await readdir(outside), []);
  });

  test('follows a symbolic link that stays inside the folder', async () => {
    const target = join(scratch, 'inner-link');
    await mkdir(join(target, 'real-src'), { recursive: true });
    await symlink('real-src', join(target, 'src'), 'dir');
    await writeProject(target, [{ path: 'src/pages/index.astro', data: Buffer.from('b') }]);
    assert.equal(await readFile(join(target, 'real-src', 'pages', 'index.astro'), 'utf8'), 'b');
  });
});
