// @ts-check
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';
import { findRepository, known, openTemplates, outsideLinkTarget, pinAstroAeo, readRecipeIndex, recipeDescriptions, repositoryWebUrl, rewriteMarkdownLinks, templatePath } from './templates.js';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const repository = await findRepository(PACKAGE_ROOT);
const scratch = await mkdtemp(join(tmpdir(), 'create-astro-aeo-templates-'));
after(() => rm(scratch, { recursive: true, force: true }));

describe('template transforms', () => {
  test('rename .gitignore at any depth and nothing else', () => {
    assert.equal(templatePath('.gitignore'), '_gitignore');
    assert.equal(templatePath('seed/.gitignore'), 'seed/_gitignore');
    assert.equal(templatePath('.gitignore.bak'), '.gitignore.bak');
    assert.equal(templatePath('src/pages/index.astro'), 'src/pages/index.astro');
  });

  test('pin astro-aeo and keep every other byte of package.json', () => {
    const source = `${JSON.stringify(
      {
        name: 'astro-aeo-recipe-blog',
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

describe('recipe descriptions', () => {
  test('come from the table in recipes/README.md, as plain text', () => {
    const table = recipeDescriptions(['| Recipe | Shows |', '|---|---|', '| [blog](blog/) | dated posts, `ArticleJsonLd`, [links](x.md) kept as text |', '| [other](elsewhere/) | not a recipe row |'].join('\n'));
    assert.deepEqual([...table], [['blog', 'dated posts, ArticleJsonLd, links kept as text']]);
  });

  test('every recipe in this repository has one, in table order', async () => {
    const entries = await readRecipeIndex(repository.recipesDir);
    const folders = (await readdir(repository.recipesDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    assert.equal(entries.length, 14);
    assert.deepEqual(entries.map((entry) => entry.name).sort(), folders.sort());
    for (const entry of entries) assert.ok(entry.description.length > 10, entry.name);
    assert.deepEqual(
      entries.filter((entry) => entry.database).map((entry) => entry.name),
      ['emdash', 'emdash-blog', 'emdash-marketing', 'emdash-portfolio', 'emdash-starter', 'emdash-cloudflare'],
    );
  });

  test('a recipe without a row, or a row without a recipe, fails', async () => {
    const recipes = join(scratch, 'recipes');
    for (const name of ['blog', 'new-one']) {
      await mkdir(join(recipes, name), { recursive: true });
      await writeFile(join(recipes, name, 'package.json'), '{}\n');
    }
    await writeFile(join(recipes, 'README.md'), '| Recipe | Shows |\n|---|---|\n| [blog](blog/) | a blog |\n| [gone](gone/) | removed |\n');
    await assert.rejects(readRecipeIndex(recipes), (error) => {
      assert.match(String(error), /recipe new-one has no description/);
      assert.match(String(error), /names gone, which is not a folder/);
      return true;
    });
  });
});

describe('the repository source', () => {
  test('is the clone this tool sits in, with the version of packages/astro-aeo', async () => {
    const pkg = JSON.parse(await readFile(join(repository.recipesDir, '..', 'packages', 'astro-aeo', 'package.json'), 'utf8'));
    assert.equal(repository.astroAeoVersion, pkg.version);
    assert.equal(repository.recipesDir, join(PACKAGE_ROOT, '..', '..', 'recipes'));
  });

  test('fails with a clear message outside a clone of the repository', async () => {
    await assert.rejects(findRepository(scratch), /runs only inside a clone of the Astro-AEO repository/);
  });

  test('is used when the package has no templates/ folder', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    assert.equal(source.origin, 'repository');
    assert.equal(source.entries.length, 14);
  });

  test('accepts only names from its own list, never a path', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    for (const name of ['../recipes/blog', 'blog/', '/tmp', 'README.md', 'nope']) {
      assert.throws(() => known(source.entries, name), /unknown template/, name);
      await assert.rejects(source.files(name), /unknown template/, name);
    }
  });
});

describe('links that leave the recipe', () => {
  const repository = 'https://github.com/ZAAI-com/Astro-AEO';
  const directories = new Set(['recipes/emdash', 'docs']);
  const context = {
    from: 'recipes/emdash-blog',
    recipe: 'recipes/emdash-blog',
    repository,
    isDirectory: (/** @type {string} */ path) => directories.has(path),
  };
  /** @param {string} markdown */
  const rewrite = (markdown) => rewriteMarkdownLinks(markdown, (target) => outsideLinkTarget(target, context));

  test('the repository address comes from repository.url of packages/astro-aeo', async () => {
    assert.equal(repositoryWebUrl('git+https://github.com/ZAAI-com/Astro-AEO.git'), repository);
    assert.equal((await findRepository(PACKAGE_ROOT)).webUrl, repository);
  });

  test('stay as written when they stay inside the recipe', () => {
    for (const target of ['seed/seed.json', './src/pages/', 'README.md#run-it', '.']) {
      assert.equal(outsideLinkTarget(target, context), target);
    }
    const nested = { ...context, from: 'recipes/emdash-blog/src/content' };
    assert.equal(outsideLinkTarget('../../seed/seed.json', nested), '../../seed/seed.json');
  });

  test('keep absolute URLs, root-absolute paths and pure anchors', () => {
    for (const target of ['https://emdashcms.com/', 'mailto:a@example.com', '/guides/', '#run-it']) {
      assert.equal(outsideLinkTarget(target, context), target);
    }
  });

  test('point a sibling folder at tree/main and a file at blob/main', () => {
    assert.equal(outsideLinkTarget('../emdash/', context), `${repository}/tree/main/recipes/emdash`);
    assert.equal(outsideLinkTarget('../emdash', context), `${repository}/tree/main/recipes/emdash`);
    assert.equal(outsideLinkTarget('../../docs', context), `${repository}/tree/main/docs`);
    assert.equal(outsideLinkTarget('../README.md', context), `${repository}/blob/main/recipes/README.md`);
    assert.equal(outsideLinkTarget('../..', context), `${repository}/tree/main`);
  });

  test('keep the fragment and the query string', () => {
    assert.equal(outsideLinkTarget('../emdash/README.md#run-it', context), `${repository}/blob/main/recipes/emdash/README.md#run-it`);
    assert.equal(outsideLinkTarget('../../docs/rules.md?plain=1#rule-ids', context), `${repository}/blob/main/docs/rules.md?plain=1#rule-ids`);
  });

  test('refuse a link that leaves the repository', () => {
    assert.throws(() => outsideLinkTarget('../../../x.md', context), /leaves the repository/);
  });

  test('rewrite inline links, images, definitions and HTML, but never code', () => {
    const source = [
      'The [emdash](../emdash/) recipe and [seed](seed/seed.json) and [top](#top).',
      '![shot](../emdash/shot.png) <a href="../README.md">index</a>',
      'Use `[x](../emdash/)` literally, and [angle](<../emdash/>).',
      '[ref]: ../README.md#recipes',
      '```md',
      '[fenced](../emdash/)',
      '```',
    ].join('\n');
    assert.equal(
      rewrite(source),
      [
        `The [emdash](${repository}/tree/main/recipes/emdash) recipe and [seed](seed/seed.json) and [top](#top).`,
        `![shot](${repository}/blob/main/recipes/emdash/shot.png) <a href="${repository}/blob/main/recipes/README.md">index</a>`,
        `Use \`[x](../emdash/)\` literally, and [angle](<${repository}/tree/main/recipes/emdash>).`,
        `[ref]: ${repository}/blob/main/recipes/README.md#recipes`,
        '```md',
        '[fenced](../emdash/)',
        '```',
      ].join('\n'),
    );
  });
});

describe('every real template', () => {
  test('has no Markdown link that leaves it and no README that says cd recipes/', async () => {
    const source = await openTemplates(PACKAGE_ROOT);
    assert.equal(source.entries.length, 14);
    let rewritten = 0;
    for (const entry of source.entries) {
      for (const file of await source.files(entry.name)) {
        if (!/\.mdx?$/.test(file.path)) continue;
        const text = String(file.data);
        if (posix.basename(file.path) === 'README.md') {
          assert.doesNotMatch(text, /cd recipes\//, `${entry.name}/${file.path}`);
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
    // The EmDash READMEs link to each other: 2 in each of four, 1 in emdash-cloudflare, 5 in emdash.
    assert.equal(rewritten, 14);
  });
});
