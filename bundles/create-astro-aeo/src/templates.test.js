// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';
import { findRepository, known, openTemplates, outsideLinkTarget, pinAstroAeo, readExampleIndex, exampleDescriptions, repositoryWebUrl, rewriteMarkdownLinks, trackedExampleFolders, withoutGeneratedBlocks } from './templates.js';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const repository = await findRepository(PACKAGE_ROOT);
const scratch = await mkdtemp(join(tmpdir(), 'create-astro-aeo-templates-'));
after(() => rm(scratch, { recursive: true, force: true }));

/**
 * A scratch `examples/` folder in a new git repository, with `tracked` added to git (nothing is
 * committed, so no identity is needed). The developer's own git configuration stays out.
 *
 * @param {string} name
 * @param {Record<string, string>} files Paths below `examples/`, with their text.
 * @param {string[]} tracked Paths below `examples/` to add to git.
 * @returns {Promise<string>} The absolute path of `examples/`.
 */
async function scratchExamples(name, files, tracked) {
  const examples = join(scratch, name, 'examples');
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(examples, path)), { recursive: true });
    await writeFile(join(examples, path), text);
  }
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  const init = spawnSync('git', ['init', '-q'], { cwd: join(scratch, name), env, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  // -f: a global ignore file (~/.config/git/ignore) is read even without a global configuration.
  const add = spawnSync('git', ['add', '-f', '--', ...tracked], { cwd: examples, env, encoding: 'utf8' });
  assert.equal(add.status, 0, add.stderr);
  return examples;
}

describe('template transforms', () => {
  test('pin astro-aeo and keep every other byte of package.json', () => {
    const source = `${JSON.stringify(
      {
        name: 'astro-aeo-example-blog',
        private: true,
        scripts: { build: 'astro build' },
        dependencies: { astro: '^7.4.13', 'astro-aeo': '^2.0.0' },
      },
      null,
      2,
    )}\n`;
    const pinned = String(pinAstroAeo(source, '2.1.0'));
    assert.equal(pinned, source.replace('"^2.0.0"', '"^2.1.0"'));
    assert.throws(() => pinAstroAeo('{"dependencies":{}}', '2.1.0'), /does not depend on/);
  });
});

describe('example descriptions', () => {
  test('come from the table in examples/README.md, as plain text', () => {
    const table = exampleDescriptions(['| Example | Shows |', '|---|---|', '| [blog](blog/) | dated posts, `ArticleJsonLd`, [links](x.md) kept as text |', '| [other](elsewhere/) | not an example row |'].join('\n'));
    assert.deepEqual([...table], [['blog', 'dated posts, ArticleJsonLd, links kept as text']]);
  });

  test('every example in this repository has one, in table order', async () => {
    const entries = await readExampleIndex(repository.examplesDir);
    assert.equal(entries.length, 14);
    for (const entry of entries) assert.ok(entry.description.length > 10, entry.name);
    assert.deepEqual(
      entries.filter((entry) => entry.database).map((entry) => entry.name),
      ['emdash', 'emdash-blog', 'emdash-marketing', 'emdash-portfolio', 'emdash-starter', 'emdash-cloudflare'],
    );
  });

  test('an example without a row, or a row without an example, fails', async () => {
    const examples = await scratchExamples(
      'missing-rows',
      {
        'README.md': '| Example | Shows |\n|---|---|\n| [blog](blog/) | a blog |\n| [gone](gone/) | removed |\n',
        'blog/package.json': '{}\n',
        'new-one/package.json': '{}\n',
      },
      ['.'],
    );
    await assert.rejects(readExampleIndex(examples), (error) => {
      assert.match(String(error), /example new-one has no description/);
      assert.match(String(error), /names gone, which is not an example: examples\/gone\/package\.json is missing or git does not track it/);
      return true;
    });
  });

  test('a folder git does not track is not an example', async () => {
    // What switching to a branch without an example leaves behind: its ignored node_modules and
    // dist. Also a stray package.json git does not track, a tracked folder without one, and an
    // example deleted from disk but not yet from git.
    const examples = await scratchExamples(
      'leftovers',
      {
        'README.md': '| Example | Shows |\n|---|---|\n| [blog](blog/) | a blog |\n',
        'blog/package.json': '{}\n',
        'removed/node_modules/astro/package.json': '{}\n',
        'removed/dist/index.html': '',
        'stray/package.json': '{}\n',
        'assets/logo.svg': '<svg/>\n',
        'deleted/package.json': '{}\n',
      },
      ['README.md', 'blog/package.json', 'assets/logo.svg', 'deleted/package.json'],
    );
    await rm(join(examples, 'deleted'), { recursive: true });
    assert.deepEqual(trackedExampleFolders(examples), ['blog']);
    assert.deepEqual(await readExampleIndex(examples), [{ name: 'blog', description: 'a blog', database: false }]);
  });
});

describe('the repository source', () => {
  test('is the clone this tool sits in, with the version of astro-aeo/', async () => {
    const pkg = JSON.parse(await readFile(join(repository.examplesDir, '..', 'astro-aeo', 'package.json'), 'utf8'));
    assert.equal(repository.astroAeoVersion, pkg.version);
    assert.equal(repository.examplesDir, join(PACKAGE_ROOT, '..', '..', 'examples'));
  });

  test('fails with a clear message outside a clone of the repository', async () => {
    await assert.rejects(findRepository(scratch), /runs only inside a clone of the Astro-AEO repository/);
  });

  test('lists the examples of the clone', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    assert.deepEqual(source.entries, await readExampleIndex(repository.examplesDir));
    assert.equal(source.entries.length, 14);
  });

  test('accepts only names from its own list, never a path', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    for (const name of ['../examples/blog', 'blog/', '/tmp', 'README.md', 'nope']) {
      assert.throws(() => known(source.entries, name), /unknown template/, name);
      await assert.rejects(source.files(name), /unknown template/, name);
    }
  });
});

describe('links that leave the example', () => {
  const repository = 'https://github.com/ZAAI-com/Astro-AEO';
  const directories = new Set(['examples/emdash', 'docs']);
  const context = {
    from: 'examples/emdash-blog',
    example: 'examples/emdash-blog',
    repository,
    isDirectory: (/** @type {string} */ path) => directories.has(path),
  };
  /** @param {string} markdown */
  const rewrite = (markdown) => rewriteMarkdownLinks(markdown, (target) => outsideLinkTarget(target, context));

  test('the repository address comes from repository.url of astro-aeo/package.json', async () => {
    assert.equal(repositoryWebUrl('git+https://github.com/ZAAI-com/Astro-AEO.git'), repository);
    assert.equal((await findRepository(PACKAGE_ROOT)).webUrl, repository);
  });

  test('stay as written when they stay inside the example', () => {
    for (const target of ['seed/seed.json', './src/pages/', 'README.md#run-it', '.']) {
      assert.equal(outsideLinkTarget(target, context), target);
    }
    const nested = { ...context, from: 'examples/emdash-blog/src/content' };
    assert.equal(outsideLinkTarget('../../seed/seed.json', nested), '../../seed/seed.json');
  });

  test('keep absolute URLs, root-absolute paths and pure anchors', () => {
    for (const target of ['https://emdashcms.com/', 'mailto:a@example.com', '/guides/', '#run-it']) {
      assert.equal(outsideLinkTarget(target, context), target);
    }
  });

  test('point a sibling folder at tree/main and a file at blob/main', () => {
    assert.equal(outsideLinkTarget('../emdash/', context), `${repository}/tree/main/examples/emdash`);
    assert.equal(outsideLinkTarget('../emdash', context), `${repository}/tree/main/examples/emdash`);
    assert.equal(outsideLinkTarget('../../docs', context), `${repository}/tree/main/docs`);
    assert.equal(outsideLinkTarget('../README.md', context), `${repository}/blob/main/examples/README.md`);
    assert.equal(outsideLinkTarget('../..', context), `${repository}/tree/main`);
  });

  test('keep the fragment and the query string', () => {
    assert.equal(outsideLinkTarget('../emdash/README.md#run-it', context), `${repository}/blob/main/examples/emdash/README.md#run-it`);
    assert.equal(outsideLinkTarget('../../docs/rules.md?plain=1#rule-ids', context), `${repository}/blob/main/docs/rules.md?plain=1#rule-ids`);
  });

  test('refuse a link that leaves the repository', () => {
    assert.throws(() => outsideLinkTarget('../../../x.md', context), /leaves the repository/);
  });

  test('rewrite inline links, images, definitions and HTML, but never code', () => {
    const source = [
      'The [emdash](../emdash/) example and [seed](seed/seed.json) and [top](#top).',
      '![shot](../emdash/shot.png) <a href="../README.md">index</a>',
      'Use `[x](../emdash/)` literally, and [angle](<../emdash/>).',
      '[ref]: ../README.md#examples',
      '```md',
      '[fenced](../emdash/)',
      '```',
    ].join('\n');
    assert.equal(
      rewrite(source),
      [
        `The [emdash](${repository}/tree/main/examples/emdash) example and [seed](seed/seed.json) and [top](#top).`,
        `![shot](${repository}/blob/main/examples/emdash/shot.png) <a href="${repository}/blob/main/examples/README.md">index</a>`,
        `Use \`[x](../emdash/)\` literally, and [angle](<${repository}/tree/main/examples/emdash>).`,
        `[ref]: ${repository}/blob/main/examples/README.md#examples`,
        '```md',
        '[fenced](../emdash/)',
        '```',
      ].join('\n'),
    );
  });
});

describe('generated blocks', () => {
  const block = '<!-- generated:numbers -->\n\n## Numbers and proof\n\n- **Checked:** the release gate builds it.\n\n<!-- /generated:numbers -->';

  test('leave a README that ends with one, and one between two sections', () => {
    assert.equal(withoutGeneratedBlocks(`# Blog\n\nNext: the index.\n\n${block}\n`), '# Blog\n\nNext: the index.\n');
    assert.equal(withoutGeneratedBlocks(`# Blog\n\nText.\n\n${block}\n\n## More\n`), '# Blog\n\nText.\n\n## More\n');
    assert.equal(withoutGeneratedBlocks('# Blog\n\n<!-- a note -->\n'), '# Blog\n\n<!-- a note -->\n');
  });

  test('are in no file of a real template', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    for (const entry of source.entries) {
      for (const file of await source.files(entry.name)) {
        if (/\.mdx?$/.test(file.path)) assert.doesNotMatch(String(file.data), /generated:|^## Numbers and proof$/m, `${entry.name}/${file.path}`);
      }
    }
  });
});

describe('every real template', () => {
  test('has no Markdown link that leaves it and no README that says cd examples/', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    assert.equal(source.entries.length, 14);
    let rewritten = 0;
    for (const entry of source.entries) {
      for (const file of await source.files(entry.name)) {
        if (!/\.mdx?$/.test(file.path)) continue;
        const text = String(file.data);
        if (posix.basename(file.path) === 'README.md') {
          assert.doesNotMatch(text, /cd examples\//, `${entry.name}/${file.path}`);
        }
        const from = posix.join('template', posix.dirname(file.path));
        rewriteMarkdownLinks(text, (target) => {
          if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[/#]/.test(target)) {
            if (target.startsWith('https://github.com/ZAAI-com/Astro-AEO/')) rewritten++;
            return target;
          }
          const path = target.split(/[?#]/)[0];
          const resolved = posix.normalize(posix.join(from, path));
          assert.ok(resolved === 'template' || resolved.startsWith('template/'), `${entry.name}/${file.path} links to ${target}, outside the template`);
          return target;
        });
      }
    }
    // The EmDash READMEs link to each other: 2 in each of four, 1 in emdash-cloudflare, 5 in emdash
    // (14). Each of the eight recipes links to feature pages and to the examples index: 3 in each
    // of seven (two feature pages and ../README.md), 5 in ssr (four feature pages and
    // ../README.md) (26).
    assert.equal(rewritten, 40);
  });

  test('tracks a .gitignore that keeps installs, builds and secrets out of a new repository', async () => {
    // A scaffolded project gets only the files git tracks in its example, so the repository's
    // own .gitignore no longer covers it.
    const source = await openTemplates(PACKAGE_ROOT);
    for (const entry of source.entries) {
      const gitignore = (await source.files(entry.name)).find((file) => file.path === '.gitignore');
      assert.ok(gitignore, `${entry.name} tracks no .gitignore`);
      const patterns = String(gitignore.data).split('\n');
      for (const pattern of ['node_modules/', 'dist/', '.astro/', '.env', '.env.*']) {
        assert.ok(patterns.includes(pattern), `${entry.name}/.gitignore does not list ${pattern}`);
      }
    }
  });
});
