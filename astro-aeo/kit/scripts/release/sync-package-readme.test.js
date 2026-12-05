// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { SOURCES, expectedCopies, rebaseMarkdownLinks, rebaseTarget, staleCopies } from './sync-package-readme.mjs';

const FOLDER = 'packages/astro-aeo';

describe('rebaseTarget', () => {
  test('drops the package folder from a link into it', () => {
    expect(rebaseTarget('packages/astro-aeo/src/config/README.md', FOLDER)).toBe('src/config/README.md');
    expect(rebaseTarget('packages/astro-aeo/src/schema/README.md#json-ld-components', FOLDER)).toBe('src/schema/README.md#json-ld-components');
    expect(rebaseTarget('./packages/astro-aeo/CHANGELOG.md', FOLDER)).toBe('CHANGELOG.md');
    expect(rebaseTarget('packages/astro-aeo/', FOLDER)).toBe('./');
  });

  test('climbs to the repository root for any other relative link', () => {
    expect(rebaseTarget('docs/migrating.md', FOLDER)).toBe('../../docs/migrating.md');
    expect(rebaseTarget('./docs/rules.md#rule-ids', FOLDER)).toBe('../../docs/rules.md#rule-ids');
    expect(rebaseTarget('recipes/', FOLDER)).toBe('../../recipes/');
    expect(rebaseTarget('.github/CONTRIBUTING.md', FOLDER)).toBe('../../.github/CONTRIBUTING.md');
    expect(rebaseTarget('packages/other/README.md', FOLDER)).toBe('../other/README.md');
  });

  test('keeps absolute URLs, root-absolute paths and pure anchors', () => {
    for (const target of ['https://llmstxt.org/', 'mailto:security@example.com', '//example.com/x', '/docs/rules.md', '#migrating-to-20']) {
      expect(rebaseTarget(target, FOLDER)).toBe(target);
      expect(rebaseTarget(target, FOLDER, 'docs')).toBe(target);
    }
  });

  test('resolves a target against the folder of a source in a subfolder first', () => {
    expect(rebaseTarget('../packages/astro-aeo/src/config/README.md', FOLDER, 'docs')).toBe('src/config/README.md');
    expect(rebaseTarget('../packages/astro-aeo/', FOLDER, 'docs')).toBe('./');
    expect(rebaseTarget('rules.md#rule-ids', FOLDER, 'docs')).toBe('../../docs/rules.md#rule-ids');
    expect(rebaseTarget('./docs/migrating.md', FOLDER, 'docs')).toBe('../../docs/docs/migrating.md');
    expect(rebaseTarget('release-evidence/', FOLDER, 'docs')).toBe('../../docs/release-evidence/');
    expect(rebaseTarget('../recipes/', FOLDER, 'docs')).toBe('../../recipes/');
    expect(rebaseTarget('../.github/CONTRIBUTING.md', FOLDER, 'docs')).toBe('../../.github/CONTRIBUTING.md');
    expect(rebaseTarget('../packages/other/README.md', FOLDER, 'docs')).toBe('../other/README.md');
  });

  test('gives a link the same target from the root and from a subfolder', () => {
    for (const [fromRoot, fromDocs] of [
      ['packages/astro-aeo/src/index.js', '../packages/astro-aeo/src/index.js'],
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
      'See [config](packages/astro-aeo/src/config/README.md) and [rules](docs/rules.md "Rules").',
      '![logo](docs/logo.png) <a href="docs/x.md">x</a> <img src="docs/y.png">',
      '[spaced](<docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
      '[ref]: docs/migrating.md#migrating-to-20',
    ].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER)).toBe(
      [
        'See [config](src/config/README.md) and [rules](../../docs/rules.md "Rules").',
        '![logo](../../docs/logo.png) <a href="../../docs/x.md">x</a> <img src="../../docs/y.png">',
        '[spaced](<../../docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
        '[ref]: ../../docs/migrating.md#migrating-to-20',
      ].join('\n'),
    );
  });

  test('leaves fenced code and inline code spans alone', () => {
    const source = ['Use `[x](docs/a.md)` literally, then [y](docs/b.md).', '```md', '[z](docs/c.md)', '```', '~~~', '<a href="docs/d.md">', '~~~'].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER)).toBe(source.replace('[y](docs/b.md)', '[y](../../docs/b.md)'));
  });

  test('re-bases every link form from a source in a subfolder', () => {
    const source = [
      'See [config](../packages/astro-aeo/src/config/README.md) and [rules](rules.md "Rules").',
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
        'See [config](src/config/README.md) and [rules](../../docs/rules.md "Rules").',
        '![logo](../../docs/logo.png) <a href="../../.github/x.md">x</a> <img src="../../docs/docs/y.png">',
        '[spaced](<../../docs/a b.md>) and [top](#top) and [site](https://zaai.com/astro-aeo/).',
        '[ref]: ../../docs/docs/migrating.md#migrating-to-20',
        'Use `[x](rules.md)` literally.',
        '```md',
        '[z](rules.md)',
        '```',
      ].join('\n'),
    );
  });
});

describe('copies in a scratch repository', () => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-readme-sync-'));
  const packageRoot = join(root, FOLDER);
  mkdirSync(packageRoot, { recursive: true });
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs', 'README.md'), '# Title\n\n[a](a.md) [b](../packages/astro-aeo/b.md) [c](../LICENSE)\n');
  writeFileSync(join(root, 'LICENSE'), 'MIT\n');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test('reports both copies as stale until they are written, then neither', () => {
    expect(staleCopies(root, packageRoot)).toEqual(['README.md', 'LICENSE']);
    for (const { expected, path } of expectedCopies(root, packageRoot)) {
      writeFileSync(path, expected);
    }
    expect(staleCopies(root, packageRoot)).toEqual([]);
    expect(expectedCopies(root, packageRoot)[0].expected).toBe('# Title\n\n[a](../../docs/a.md) [b](b.md) [c](../../LICENSE)\n');
  });

  test('reports a copy edited by hand', () => {
    writeFileSync(join(packageRoot, 'LICENSE'), 'MIT, edited\n');
    expect(staleCopies(root, packageRoot)).toEqual(['LICENSE']);
  });
});

describe('this repository', () => {
  test('the README comes from docs/ and LICENSE from the root', () => {
    expect(SOURCES).toEqual({ 'README.md': 'docs/README.md', LICENSE: 'LICENSE' });
  });

  test('the committed package README and LICENSE match their sources', () => {
    expect(staleCopies()).toEqual([]);
  });
});
