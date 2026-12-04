// @ts-check
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';
import {
  findRepository,
  known,
  openTemplates,
  pinAstroAeo,
  readRecipeIndex,
  recipeDescriptions,
  templatePath,
} from './templates.js';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const repository = await findRepository(PACKAGE_ROOT);
if (!repository) throw new Error('these tests run inside the Astro-AEO repository');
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
    const table = recipeDescriptions(
      [
        '| Recipe | Shows |',
        '|---|---|',
        '| [blog](blog/) | dated posts, `ArticleJsonLd`, [links](x.md) kept as text |',
        '| [other](elsewhere/) | not a recipe row |',
      ].join('\n'),
    );
    assert.deepEqual([...table], [['blog', 'dated posts, ArticleJsonLd, links kept as text']]);
  });

  test('every recipe in this repository has one, in table order', async () => {
    const entries = await readRecipeIndex(repository.recipesDir);
    const folders = (await readdir(repository.recipesDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    assert.equal(entries.length, 14);
    assert.deepEqual(entries.map((entry) => entry.name).sort(), folders.sort());
    for (const entry of entries) assert.ok(entry.description.length > 10, entry.name);
    assert.deepEqual(
      entries.filter((entry) => entry.database).map((entry) => entry.name),
      [
        'emdash',
        'emdash-blog',
        'emdash-marketing',
        'emdash-portfolio',
        'emdash-starter',
        'emdash-cloudflare',
      ],
    );
  });

  test('a recipe without a row, or a row without a recipe, fails', async () => {
    const recipes = join(scratch, 'recipes');
    for (const name of ['blog', 'new-one']) {
      await mkdir(join(recipes, name), { recursive: true });
      await writeFile(join(recipes, name, 'package.json'), '{}\n');
    }
    await writeFile(
      join(recipes, 'README.md'),
      '| Recipe | Shows |\n|---|---|\n| [blog](blog/) | a blog |\n| [gone](gone/) | removed |\n',
    );
    await assert.rejects(readRecipeIndex(recipes), (error) => {
      assert.match(String(error), /recipe new-one has no description/);
      assert.match(String(error), /names gone, which is not a folder/);
      return true;
    });
  });
});

describe('the repository source', () => {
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
