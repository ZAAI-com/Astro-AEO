// @ts-check
// The page list against the repository it runs in: every README a user should read is a
// page, and the real sources plan into a site without a broken link. This is the test that
// fails when a feature gains a README and nobody adds it to `pages.js`.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe as suite, test } from 'node:test';
import { MAINTAINER_READMES, PAGES } from './pages.js';
import { sectionsOf, sidebarOf } from './sidebar.js';
import { planFromDisk, REPO_ROOT } from './sync.js';

/**
 * @param {string} folder Repository path of a folder.
 * @returns {string[]} Repository paths of every `README.md` below it, `node_modules` aside.
 */
function readmesBelow(folder) {
  return readdirSync(join(REPO_ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === 'README.md')
    .map((entry) => relative(REPO_ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((path) => !path.includes('node_modules/'))
    .sort();
}

const sources = new Set(PAGES.map((page) => page.source));

suite('the page list', () => {
  test('names only files the repository has', () => {
    assert.deepEqual(
      [...sources].filter((source) => !existsSync(join(REPO_ROOT, source))),
      [],
    );
  });

  test('has a page for every feature README, the maintainer notes aside', () => {
    const features = readmesBelow('astro-aeo/src').filter((path) => !MAINTAINER_READMES.includes(path));
    assert.deepEqual(
      features.filter((path) => !sources.has(path)),
      [],
    );
    assert.equal(features.length, 24);
  });

  test('has a page for the examples index and for every example', () => {
    const examples = readdirSync(join(REPO_ROOT, 'examples'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(REPO_ROOT, 'examples', entry.name, 'package.json')))
      .map((entry) => `examples/${entry.name}/README.md`);
    assert.equal(examples.length, 14);
    assert.deepEqual(
      ['examples/README.md', ...examples].filter((path) => !sources.has(path)),
      [],
    );
  });

  test('has a page for every guide', () => {
    const guides = readdirSync(join(REPO_ROOT, 'docs', 'guides'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `docs/guides/${name}`);
    assert.ok(guides.length > 0);
    assert.deepEqual(
      guides.filter((path) => !sources.has(path)),
      [],
    );
  });

  test('puts every page but the home page in the sidebar, once', () => {
    const slugs = sidebarOf(PAGES).flatMap((group) => group.items.map((item) => item.slug));
    assert.equal(new Set(slugs).size, slugs.length);
    assert.deepEqual(
      PAGES.filter((page) => !slugs.includes(page.route)).map((page) => page.route),
      [''],
    );
  });

  test('gives llms.txt one section per sidebar group', () => {
    assert.deepEqual(
      sectionsOf(PAGES).map((section) => section.title),
      sidebarOf(PAGES).map((group) => group.label),
    );
  });
});

suite('the site planned from this repository', () => {
  const plan = planFromDisk(REPO_ROOT, '/');

  test('has one file per page and the three README images in both themes', () => {
    assert.equal(plan.files.size, PAGES.length);
    assert.deepEqual([...plan.images.keys()].sort(), ['readme-before-after-dark.png', 'readme-before-after-light.png', 'readme-build-output-dark.png', 'readme-build-output-light.png']);
  });

  test('shows no maintainer notes and leaves no relative link behind', () => {
    for (const [path, text] of plan.files) {
      assert.doesNotMatch(text, /^## Working on this code$/m, path);
      const body = text
        .replace(/^---\n[\s\S]*?\n---\n/, '')
        .replace(/^(`{3,}|~{3,})[\s\S]*?^\1\s*$/gm, '')
        .replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, '');
      for (const match of body.matchAll(/\]\(\s*<?([^)\s>]+)/g)) assert.match(match[1], /^(https?:|mailto:|\/|#)/, `${path} keeps the link ${match[1]}`);
    }
  });

  test('gives every page a title and a description that fits a search result', () => {
    for (const [path, text] of plan.files) {
      const title = /^title: "(.+)"$/m.exec(text);
      assert.ok(title, `${path} has no title`);
      const description = /^description: "(.*)"$/m.exec(text);
      assert.ok(description && description[1].length > 0 && description[1].length <= 160, `${path} has no description of 1 to 160 characters`);
    }
  });

  test('makes the 2.0 key table a page of its own, reachable by the anchor the error message names', () => {
    const page = String(plan.files.get('reference/migrating-to-2.md'));
    assert.match(page, /^title: "Migrating to 2.0"$/m);
    assert.match(page, /^### Migrating to 2.0$/m);
    assert.doesNotMatch(String(plan.files.get('index.md')), /^### Migrating to 2.0$/m);
  });
});
