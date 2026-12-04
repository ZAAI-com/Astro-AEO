// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import {
  LICENSE_COPIES,
  expectedCopies,
  rebaseMarkdownLinks,
  rebaseTarget,
  staleCopies,
  staleRepositoryCopies,
} from './sync-package-readme.mjs';

const FOLDER = 'packages/astro-aeo';

describe('rebaseTarget', () => {
  test('drops the package folder from a link into it', () => {
    expect(rebaseTarget('packages/astro-aeo/src/config/README.md', FOLDER)).toBe(
      'src/config/README.md',
    );
    expect(rebaseTarget('packages/astro-aeo/src/schema/README.md#json-ld-components', FOLDER)).toBe(
      'src/schema/README.md#json-ld-components',
    );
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
    for (const target of [
      'https://llmstxt.org/',
      'mailto:security@example.com',
      '//example.com/x',
      '/docs/rules.md',
      '#migrating-to-20',
    ]) {
      expect(rebaseTarget(target, FOLDER)).toBe(target);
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
    const source = [
      'Use `[x](docs/a.md)` literally, then [y](docs/b.md).',
      '```md',
      '[z](docs/c.md)',
      '```',
      '~~~',
      '<a href="docs/d.md">',
      '~~~',
    ].join('\n');
    expect(rebaseMarkdownLinks(source, FOLDER)).toBe(
      source.replace('[y](docs/b.md)', '[y](../../docs/b.md)'),
    );
  });
});

describe('copies in a scratch repository', () => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-readme-sync-'));
  const packageRoot = join(root, FOLDER);
  mkdirSync(packageRoot, { recursive: true });
  writeFileSync(
    join(root, 'README.md'),
    '# Title\n\n[a](docs/a.md) [b](packages/astro-aeo/b.md)\n',
  );
  writeFileSync(join(root, 'LICENSE'), 'MIT\n');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test('reports both copies as stale until they are written, then neither', () => {
    expect(staleCopies(root, packageRoot)).toEqual(['README.md', 'LICENSE']);
    for (const { expected, path } of expectedCopies(root, packageRoot)) {
      writeFileSync(path, expected);
    }
    expect(staleCopies(root, packageRoot)).toEqual([]);
    expect(expectedCopies(root, packageRoot)[0].expected).toBe(
      '# Title\n\n[a](../../docs/a.md) [b](b.md)\n',
    );
  });

  test('reports a copy edited by hand', () => {
    writeFileSync(join(packageRoot, 'LICENSE'), 'MIT, edited\n');
    expect(staleCopies(root, packageRoot)).toEqual(['LICENSE']);
  });

  test("reports the starter's LICENSE when it is missing or differs from the root", () => {
    writeFileSync(join(packageRoot, 'LICENSE'), 'MIT\n');
    expect(staleRepositoryCopies(root, packageRoot)).toEqual(['packages/create-astro-aeo/LICENSE']);
    mkdirSync(join(root, 'packages/create-astro-aeo'), { recursive: true });
    writeFileSync(join(root, 'packages/create-astro-aeo/LICENSE'), 'MIT, edited\n');
    expect(staleRepositoryCopies(root, packageRoot)).toEqual(['packages/create-astro-aeo/LICENSE']);
    writeFileSync(join(root, 'packages/create-astro-aeo/LICENSE'), 'MIT\n');
    expect(staleRepositoryCopies(root, packageRoot)).toEqual([]);
  });
});

describe('this repository', () => {
  test('the committed package README and LICENSE match the root', () => {
    expect(staleCopies()).toEqual([]);
  });

  test('the starter ships a byte copy of the root LICENSE', () => {
    expect(LICENSE_COPIES).toEqual(['packages/create-astro-aeo']);
    expect(staleRepositoryCopies()).toEqual([]);
  });
});
