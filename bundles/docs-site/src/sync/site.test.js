// @ts-check
import assert from 'node:assert/strict';
import { describe as suite, test } from 'node:test';
import { planSite } from './site.js';

/** @import { Page } from './pages.js' */

const REPOSITORY = 'https://github.com/owner/repo';

/** A small repository in memory: a front page, two feature pages, an example and loose files. */
const FILES = /** @type {Record<string, string>} */ ({
  'README.md': [
    '<h1 align="center">',
    '  <picture>',
    '    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/header-dark.png">',
    '    <img src="docs/assets/header-light.png" alt="Header">',
    '  </picture>',
    '</h1>',
    '',
    'The pitch, with a [feature](pkg/src/corpus/README.md) and [its options](pkg/src/corpus/README.md#options).',
    '',
    '<p align="center">',
    '  <picture>',
    '    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/build-dark.png">',
    '    <img src="docs/assets/build-light.png" alt="A build" width="100%">',
    '  </picture>',
    '</p>',
    '',
    '[Examples](examples/), [the blog](examples/blog/), [license](LICENSE), [tools](pkg/ops), [jump](#upgrading), [outside](https://example.com/a.md).',
    '',
    '## Upgrading',
    '',
    'See the [notes](pkg/docs/migrating.md).',
    '',
    '### Migrating to 2.0',
    '',
    'The table.',
    '',
    '## Contributing',
    '',
    'Thanks.',
  ].join('\n'),
  'pkg/src/corpus/README.md': [
    '# llms.txt',
    '',
    'Writes `llms.txt`. See [serving](../serving/README.md#when-it-fails) and [the files](#file-map), or [the front page](../../../README.md#migrating-to-20).',
    '',
    '## Options',
    '',
    'A table.',
    '',
    '## Working on this code',
    '',
    '### File map',
    '',
    'Files.',
  ].join('\n'),
  'pkg/src/serving/README.md': ['# Serving', '', 'Serves Markdown.', '', '## When it fails', '', 'A 503.', '', '## Working on this code', '', 'Notes.'].join('\n'),
  'pkg/docs/migrating.md': ['# Migrating', '', 'The 2.0 notes are [in the README](../../README.md#migrating-to-20).'].join('\n'),
  'examples/README.md': ['# Examples', '', 'All of them, such as [the blog](blog/).'].join('\n'),
  'examples/blog/README.md': ['# Blog example', '', 'Read [the config](astro.config.mjs) and [llms.txt](../../pkg/src/corpus/README.md).'].join('\n'),
  'examples/blog/astro.config.mjs': '',
  LICENSE: '',
  'docs/assets/header-dark.png': '',
  'docs/assets/header-light.png': '',
  'docs/assets/build-dark.png': '',
  'docs/assets/build-light.png': '',
});
const FOLDERS = ['', 'pkg/ops', 'examples', 'examples/blog'];

/** @type {Page[]} */
const PAGES = [
  { source: 'README.md', route: '', label: 'Home', group: '', title: 'Product', until: '## Upgrading', splash: true },
  { source: 'pkg/src/corpus/README.md', route: 'publish/llms-txt', label: 'llms.txt', group: 'Publish' },
  { source: 'pkg/src/serving/README.md', route: 'publish/serving', label: 'Serving', group: 'Publish' },
  { source: 'pkg/docs/migrating.md', route: 'reference/upgrade-notes', label: 'Upgrade notes', group: 'Reference' },
  { source: 'examples/README.md', route: 'examples', label: 'All examples', group: 'Examples' },
  { source: 'examples/blog/README.md', route: 'examples/blog', label: 'Blog', group: 'Examples' },
  { source: 'README.md', route: 'reference/migrating-to-2', label: 'Migrating to 2.0', group: 'Reference', title: 'Migrating to 2.0', from: '## Upgrading', until: '## Contributing' },
];

/**
 * @param {Partial<Parameters<typeof planSite>[0]>} [overrides]
 * @param {Record<string, string>} [files]
 */
function plan(overrides = {}, files = FILES) {
  return planSite({
    pages: PAGES,
    read: (path) => {
      if (!(path in files)) throw new Error(`No file ${path}`);
      return files[path];
    },
    kind: (path) => (path in files ? 'file' : FOLDERS.includes(path) ? 'dir' : null),
    repository: REPOSITORY,
    branch: 'main',
    maintainerHeading: '## Working on this code',
    hero: { tagline: 'Ready.', action: 'publish/llms-txt' },
    ...overrides,
  });
}

/** @param {ReturnType<typeof plan>} site @param {string} path */
const body = (site, path) => String(site.files.get(path)).replace(/^---\n[\s\S]*?\n---\n\n/, '');

suite('planSite', () => {
  test('writes one file per page, named by its route', () => {
    assert.deepEqual([...plan().files.keys()], ['index.md', 'publish/llms-txt.md', 'publish/serving.md', 'reference/upgrade-notes.md', 'examples.md', 'examples/blog.md', 'reference/migrating-to-2.md']);
  });

  test('gives a page the title, the first paragraph and the source to edit', () => {
    const file = String(plan().files.get('publish/llms-txt.md'));
    assert.match(file, /^---\ntitle: "llms.txt"\ndescription: "Writes llms.txt. See serving and the files, or the front page."\neditUrl: "https:\/\/github.com\/owner\/repo\/edit\/main\/pkg\/src\/corpus\/README.md"\n---\n\nWrites `llms.txt`/);
  });

  test('takes a description that the page list gives over the first paragraph', () => {
    const pages = PAGES.map((page) => (page.route === 'publish/serving' ? { ...page, description: 'How Markdown is served.' } : page));
    assert.match(String(plan({ pages }).files.get('publish/serving.md')), /\ndescription: "How Markdown is served."\n/);
  });

  test('stops a feature page before its maintainer notes', () => {
    const text = body(plan(), 'publish/llms-txt.md');
    assert.match(text, /## Options\n\nA table.\n$/);
    assert.doesNotMatch(text, /Working on this code|File map/);
  });

  test('leads a link to a page, with its anchor, and a folder link to the page of its README', () => {
    const home = body(plan(), 'index.md');
    assert.match(home, /\[feature\]\(\/publish\/llms-txt\/\) and \[its options\]\(\/publish\/llms-txt\/#options\)/);
    assert.match(home, /\[Examples\]\(\/examples\/\), \[the blog\]\(\/examples\/blog\/\)/);
    assert.match(body(plan(), 'examples.md'), /\[the blog\]\(\/examples\/blog\/\)/);
  });

  test('leads a link to what is no page to the repository: a file, a folder, the maintainer notes', () => {
    const home = body(plan(), 'index.md');
    assert.match(home, /\[license\]\(https:\/\/github.com\/owner\/repo\/blob\/main\/LICENSE\), \[tools\]\(https:\/\/github.com\/owner\/repo\/tree\/main\/pkg\/ops\)/);
    assert.match(home, /\[outside\]\(https:\/\/example.com\/a.md\)/);
    assert.match(body(plan(), 'publish/llms-txt.md'), /\[the files\]\(https:\/\/github.com\/owner\/repo\/blob\/main\/pkg\/src\/corpus\/README.md#file-map\)/);
    assert.match(body(plan(), 'examples/blog.md'), /\[the config\]\(https:\/\/github.com\/owner\/repo\/blob\/main\/examples\/blog\/astro.config.mjs\)/);
  });

  test('finds the page that holds an anchor when a source is split into several pages', () => {
    // `## Upgrading` became the title of its page, so the link leads to the page's top.
    assert.match(body(plan(), 'index.md'), /\[jump\]\(\/reference\/migrating-to-2\/\)/);
    assert.match(body(plan(), 'publish/llms-txt.md'), /\[the front page\]\(\/reference\/migrating-to-2\/#migrating-to-20\)/);
    assert.match(body(plan(), 'reference/upgrade-notes.md'), /\[in the README\]\(\/reference\/migrating-to-2\/#migrating-to-20\)/);
    assert.match(body(plan(), 'publish/llms-txt.md'), /\[serving\]\(\/publish\/serving\/#when-it-fails\)/);
  });

  test('keeps an anchor of the page itself as a plain fragment, and its own title as the top', () => {
    const files = { ...FILES, 'pkg/src/serving/README.md': '# Serving\n\nSee [below](#when-it-fails) and [above](#serving).\n\n## When it fails\n' };
    assert.match(body(plan({}, files), 'publish/serving.md'), /\[below\]\(#when-it-fails\) and \[above\]\(#_top\)/);
  });

  test('makes the front page a splash page without the README header', () => {
    const site = plan();
    const file = String(site.files.get('index.md'));
    assert.match(file, /\ntemplate: "splash"\nhero:\n {2}tagline: "Ready."\n {2}actions:\n {4}- text: "Get started"\n {6}link: "\/publish\/llms-txt\/"/);
    assert.match(body(site, 'index.md'), /^The pitch/);
    assert.doesNotMatch(file, /header-light|## Upgrading/);
  });

  test('copies the images a page shows and switches them by theme', () => {
    const site = plan();
    assert.deepEqual(
      [...site.images],
      [
        ['build-dark.png', 'docs/assets/build-dark.png'],
        ['build-light.png', 'docs/assets/build-light.png'],
      ],
    );
    assert.match(body(site, 'index.md'), /<img class="light:sl-hidden" src="\/readme\/build-dark.png" alt="A build" width="100%"><img class="dark:sl-hidden" src="\/readme\/build-light.png" alt="A build" width="100%">/);
  });

  test('puts the base path in front of pages and images', () => {
    const site = plan({ base: 'Astro-AEO' });
    assert.match(body(site, 'index.md'), /\[feature\]\(\/Astro-AEO\/publish\/llms-txt\/\)/);
    assert.match(body(site, 'index.md'), /src="\/Astro-AEO\/readme\/build-light.png"/);
    assert.match(String(site.files.get('index.md')), /link: "\/Astro-AEO\/publish\/llms-txt\/"/);
  });

  test('counts where the links lead', () => {
    assert.deepEqual(plan().counts, { pages: 7, toPages: 11, toRepository: 4, images: 2 });
  });

  test('fails on a link to nothing, a missing anchor, a missing source and a shared route', () => {
    assert.throws(() => plan({}, { ...FILES, 'examples/README.md': '# Examples\n\n[gone](gone.md)' }), /examples\/README.md links to gone.md, which does not exist/);
    assert.throws(() => plan({}, { ...FILES, 'examples/README.md': '# Examples\n\n[x](blog/README.md#nope)' }), /examples\/blog\/README.md has no anchor "nope"/);
    assert.throws(() => plan({}, { ...FILES, 'examples/README.md': '# Examples\n\n[x](../../other/a.md)' }), /outside the repository/);
    assert.throws(() => plan({}, { ...FILES, 'examples/README.md': '# Examples\n\n![x](missing.png)' }), /which is no file/);
    assert.throws(() => plan({ pages: [...PAGES, { source: 'pkg/gone.md', route: 'gone', label: 'Gone', group: 'Reference' }] }), /pkg\/gone.md: No file/);
    assert.throws(() => plan({ pages: [...PAGES, { ...PAGES[1], source: 'pkg/src/serving/README.md' }] }), /Two pages share the route "publish\/llms-txt"/);
  });
});
