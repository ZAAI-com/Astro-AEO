// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { SOURCES, expectedCopies, rawBaseUrl, rebaseImageTarget, rebaseMarkdownLinks, rebaseTarget, staleCopies } from './sync-package-readme.mjs';

const FOLDER = 'astro-aeo';
const RAW = 'https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main';

describe('rebaseTarget', () => {
  test('drops the package folder from a link into it', () => {
    expect(rebaseTarget('astro-aeo/src/engine/config/README.md', FOLDER)).toBe('src/engine/config/README.md');
    expect(rebaseTarget('astro-aeo/src/graph/schema/README.md#json-ld-components', FOLDER)).toBe('src/graph/schema/README.md#json-ld-components');
    expect(rebaseTarget('./astro-aeo/CHANGELOG.md', FOLDER)).toBe('CHANGELOG.md');
    expect(rebaseTarget('astro-aeo/', FOLDER)).toBe('./');
  });

  test('climbs to the repository root for any other relative link', () => {
    expect(rebaseTarget('docs/migrating.md', FOLDER)).toBe('../docs/migrating.md');
    expect(rebaseTarget('./docs/rules.md#rule-ids', FOLDER)).toBe('../docs/rules.md#rule-ids');
    expect(rebaseTarget('examples/', FOLDER)).toBe('../examples/');
    expect(rebaseTarget('.github/CONTRIBUTING.md', FOLDER)).toBe('../.github/CONTRIBUTING.md');
    expect(rebaseTarget('bundles/other/README.md', FOLDER)).toBe('../bundles/other/README.md');
  });

  test('keeps absolute URLs, root-absolute paths and pure anchors', () => {
    for (const target of ['https://llmstxt.org/', 'mailto:security@example.com', '//example.com/x', '/docs/rules.md', '#migrating-to-20']) {
      expect(rebaseTarget(target, FOLDER)).toBe(target);
      expect(rebaseTarget(target, FOLDER, 'docs')).toBe(target);
    }
  });

  test('resolves a target against the folder of a source in a subfolder first', () => {
    expect(rebaseTarget('../astro-aeo/src/engine/config/README.md', FOLDER, 'docs')).toBe('src/engine/config/README.md');
    expect(rebaseTarget('../astro-aeo/', FOLDER, 'docs')).toBe('./');
    expect(rebaseTarget('rules.md#rule-ids', FOLDER, 'docs')).toBe('../docs/rules.md#rule-ids');
    expect(rebaseTarget('./docs/migrating.md', FOLDER, 'docs')).toBe('../docs/docs/migrating.md');
    expect(rebaseTarget('release-evidence/', FOLDER, 'docs')).toBe('../docs/release-evidence/');
    expect(rebaseTarget('../examples/', FOLDER, 'docs')).toBe('../examples/');
    expect(rebaseTarget('../.github/CONTRIBUTING.md', FOLDER, 'docs')).toBe('../.github/CONTRIBUTING.md');
    expect(rebaseTarget('../bundles/other/README.md', FOLDER, 'docs')).toBe('../bundles/other/README.md');
  });

  test('gives a link the same target from the root and from a subfolder', () => {
    for (const [fromRoot, fromDocs] of [
      ['astro-aeo/src/index.js', '../astro-aeo/src/index.js'],
      ['docs/rules.md', 'rules.md'],
      ['LICENSE', '../LICENSE'],
    ]) {
      expect(rebaseTarget(fromDocs, FOLDER, 'docs')).toBe(rebaseTarget(fromRoot, FOLDER));
    }
  });
});

describe('rebaseMarkdownLinks', () => {
  test('rewrites inline links, images, titles, angle brackets, definitions and HTML', () => {
    const source = [
      'See [config](astro-aeo/src/engine/config/README.md) and [rules](docs/rules.md "Rules").',
      '![logo](docs/logo.png) <a href="docs/x.md">x</a> <img src="docs/y.png">',
      '[spaced](<docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
      '[ref]: docs/migrating.md#migrating-to-20',
    ].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER)).toBe(
      [
        'See [config](src/engine/config/README.md) and [rules](../docs/rules.md "Rules").',
        '![logo](../docs/logo.png) <a href="../docs/x.md">x</a> <img src="../docs/y.png">',
        '[spaced](<../docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
        '[ref]: ../docs/migrating.md#migrating-to-20',
      ].join('\n'),
    );
  });

  test('leaves fenced code and inline code spans alone', () => {
    const source = ['Use `[x](docs/a.md)` literally, then [y](docs/b.md).', '```md', '[z](docs/c.md)', '```', '~~~', '<a href="docs/d.md">', '~~~'].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER)).toBe(source.replace('[y](docs/b.md)', '[y](../docs/b.md)'));
  });

  test('re-bases every link form from a source in a subfolder', () => {
    const source = [
      'See [config](../astro-aeo/src/engine/config/README.md) and [rules](rules.md "Rules").',
      '![logo](logo.png) <a href="../.github/x.md">x</a> <img src="docs/y.png">',
      '[spaced](<a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
      '[ref]: docs/migrating.md#migrating-to-20',
      'Use `[x](rules.md)` literally.',
      '```md',
      '[z](rules.md)',
      '```',
    ].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER, 'docs')).toBe(
      [
        'See [config](src/engine/config/README.md) and [rules](../docs/rules.md "Rules").',
        '![logo](../docs/logo.png) <a href="../.github/x.md">x</a> <img src="../docs/docs/y.png">',
        '[spaced](<../docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
        '[ref]: ../docs/docs/migrating.md#migrating-to-20',
        'Use `[x](rules.md)` literally.',
        '```md',
        '[z](rules.md)',
        '```',
      ].join('\n'),
    );
  });
});

describe('images outside the package folder', () => {
  test('rawBaseUrl reads the owner and name of a GitHub repository URL', () => {
    expect(rawBaseUrl('git+https://github.com/ZAAI-com/Astro-AEO.git')).toBe(RAW);
    expect(rawBaseUrl('https://github.com/ZAAI-com/Astro-AEO')).toBe(RAW);
    expect(rawBaseUrl('git@github.com:ZAAI-com/Astro-AEO.git', '2.4.0')).toBe('https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/2.4.0');
    expect(() => rawBaseUrl('')).toThrow(/Not a GitHub repository URL/);
    expect(() => rawBaseUrl('https://example.com/x/y.git')).toThrow(/Not a GitHub repository URL/);
  });

  test('rebaseImageTarget names an image outside the folder by its address, and any other like a link', () => {
    expect(rebaseImageTarget('docs/assets/header.png', FOLDER, '', RAW)).toBe(`${RAW}/docs/assets/header.png`);
    expect(rebaseImageTarget('./docs/logo.png?v=2', FOLDER, '', RAW)).toBe(`${RAW}/docs/logo.png?v=2`);
    expect(rebaseImageTarget('logo.png', FOLDER, 'docs', RAW)).toBe(`${RAW}/docs/logo.png`);
    expect(rebaseImageTarget('astro-aeo/docs/logo.png', FOLDER, '', RAW)).toBe('docs/logo.png');
    expect(rebaseImageTarget('https://img.shields.io/npm/v/astro-aeo', FOLDER, '', RAW)).toBe('https://img.shields.io/npm/v/astro-aeo');
    expect(rebaseImageTarget('../outside.png', FOLDER, '', RAW)).toBe('../../outside.png');
    expect(rebaseImageTarget('docs/assets/header.png', FOLDER)).toBe('../docs/assets/header.png');
  });

  test('rewrites Markdown images, src and srcset, and leaves links and the link around a badge relative', () => {
    const source = [
      '<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/a-dark.png"><img src="docs/assets/a-light.png" alt="A"></picture>',
      '<source srcset="docs/assets/a.png 1x, docs/assets/a@2x.png 2x"> <a href=".github/CONTRIBUTING.md">c</a>',
      '![logo](docs/logo.png) and [rules](docs/rules.md) and ![inside](astro-aeo/docs/x.png "X").',
      '[![shot](docs/shot.png)](docs/rules.md) [![badge](https://img.shields.io/badge/a-b-blue)](LICENSE)',
      '`![code](docs/logo.png)` stays.',
    ].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER, '', RAW)).toBe(
      [
        `<picture><source media="(prefers-color-scheme: dark)" srcset="${RAW}/docs/assets/a-dark.png"><img src="${RAW}/docs/assets/a-light.png" alt="A"></picture>`,
        `<source srcset="${RAW}/docs/assets/a.png 1x, ${RAW}/docs/assets/a@2x.png 2x"> <a href="../.github/CONTRIBUTING.md">c</a>`,
        `![logo](${RAW}/docs/logo.png) and [rules](../docs/rules.md) and ![inside](docs/x.png "X").`,
        `[![shot](${RAW}/docs/shot.png)](../docs/rules.md) [![badge](https://img.shields.io/badge/a-b-blue)](../LICENSE)`,
        '`![code](docs/logo.png)` stays.',
      ].join('\n'),
    );
  });

  test('without a base, srcset is re-based like src', () => {
    expect(rebaseMarkdownLinks('<source srcset="docs/a.png 1x, docs/b.png 2x"><img src="docs/a.png">', FOLDER)).toBe('<source srcset="../docs/a.png 1x, ../docs/b.png 2x"><img src="../docs/a.png">');
  });
});

describe('copies in a scratch repository', () => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-readme-sync-'));
  const packageRoot = join(root, FOLDER);
  mkdirSync(packageRoot, { recursive: true });
  writeFileSync(join(root, 'README.md'), '# Title\n\n[a](docs/a.md) [b](astro-aeo/b.md) [c](LICENSE)\n');
  writeFileSync(join(root, 'LICENSE'), 'MIT\n');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test('reports both copies as stale until they are written, then neither', () => {
    expect(staleCopies(root, packageRoot)).toEqual(['README.md', 'LICENSE']);
    for (const { expected, path } of expectedCopies(root, packageRoot)) {
      writeFileSync(path, expected);
    }
    expect(staleCopies(root, packageRoot)).toEqual([]);
    expect(expectedCopies(root, packageRoot)[0].expected).toBe('# Title\n\n[a](../docs/a.md) [b](b.md) [c](../LICENSE)\n');
  });

  test('reports a copy edited by hand', () => {
    writeFileSync(join(packageRoot, 'LICENSE'), 'MIT, edited\n');
    expect(staleCopies(root, packageRoot)).toEqual(['LICENSE']);
  });

  test('takes the image address from the repository of the package manifest', () => {
    writeFileSync(join(root, 'README.md'), '<img src="assets/a.png"> ![b](assets/b.png) [c](assets/c.md)\n');
    expect(expectedCopies(root, packageRoot)[0].expected).toBe('<img src="../assets/a.png"> ![b](../assets/b.png) [c](../assets/c.md)\n');
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ repository: { url: 'git+https://github.com/ZAAI-com/Astro-AEO.git' } }));
    expect(expectedCopies(root, packageRoot)[0].expected).toBe(`<img src="${RAW}/assets/a.png"> ![b](${RAW}/assets/b.png) [c](../assets/c.md)\n`);
  });
});

describe('this repository', () => {
  test('the README and LICENSE come from the repository root', () => {
    expect(SOURCES).toEqual({ 'README.md': 'README.md', LICENSE: 'LICENSE' });
  });

  test('the committed package README and LICENSE match their sources', () => {
    expect(staleCopies()).toEqual([]);
  });
});
