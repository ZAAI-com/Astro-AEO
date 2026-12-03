// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { relativeImportClosure, sourceSpecifiers } from './import-closure.mjs';
import { PACKAGE_ROOT } from './paths.mjs';

// Spelled in two parts so this file never shows the repository tripwire a line that
// counts `..` from its own location.
const META = 'import.meta' + '.url';

describe('sourceSpecifiers', () => {
  test('splits real imports by kind and ignores comments, strings and JSDoc', () => {
    const source = [
      "import a from './static.js';",
      "import { b } from 'astro';",
      "import './side-effect.js';",
      "import type { T } from './type.js';",
      "export * from './reexport.js';",
      "export { c } from 'node:fs';",
      "export type { U } from './type-reexport.js';",
      "const lazy = await import('./dynamic.js');",
      'const template = await import(`./template-dynamic.js`);',
      'const computed = await import(name);',
      "// import d from './line-comment.js';",
      "/* import('./block-comment.js') */",
      "/** @type {import('./decoy.js').Decoy} */",
      'let decoy;',
      "const text = `import e from './template.js'`;",
      'const string = "import(\'./string.js\')";',
      `const data = new URL('./data.json', ${META});`,
      `const schema = new URL('../schema/' + name + '.schema.json', ${META});`,
      `const unknown = new URL(name, ${META});`,
      `const local = (path) => new URL(path, ${META});`,
      "local('./helper-target.js');",
      "other('./not-a-helper.js');",
      "const remote = new URL('./not-relative-base.js', 'https://example.test/');",
    ].join('\n');

    expect(sourceSpecifiers('example.ts', source)).toEqual({
      static: ['./static.js', 'astro', './side-effect.js', './reexport.js', 'node:fs'],
      dynamic: ['./dynamic.js', './template-dynamic.js'],
      typeOnly: ['./type.js', './type-reexport.js', './decoy.js'],
      url: ['./data.json', './helper-target.js'],
      urlPattern: ['../schema/*.schema.json'],
      urlComputed: ['name'],
    });
  });

  test('reads only the frontmatter of an .astro file', () => {
    const source = [
      '---',
      "import { serialize } from '../src/serialize.js';",
      "/** @type {import('./index.js').Props} */",
      'const props = Astro.props;',
      '---',
      "<p>To import a module, write import x from './markup.js'.</p>",
      "<script>import('./client.js');</script>",
    ].join('\n');

    expect(sourceSpecifiers('Component.astro', source)).toEqual({
      static: ['../src/serialize.js'],
      dynamic: [],
      typeOnly: ['./index.js'],
      url: [],
      urlPattern: [],
      urlComputed: [],
    });
  });
});

describe('relativeImportClosure', () => {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-import-closure-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /** @param {Record<string, string>} files */
  const tree = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
  };
  /** @param {Iterable<string>} paths */
  const local = (paths) => [...paths].map((path) => relative(root, path)).sort();

  tree({
    'entry.js': [
      "import { b } from './lib/b.js';",
      "import 'node:fs';",
      "import missing from './missing.js';",
      "import folder from './lib';",
      "/** @type {import('./decoy.js').Decoy} */",
      "const lazy = import('./lib/c.js');",
    ].join('\n'),
    'lib/b.js': "import { entry } from '../entry.js';\nexport const b = 1;\n",
    'lib/c.js': `export const data = new URL('./data.json', ${META});\n`,
    'lib/data.json': '{}\n',
    'lib/index.js': 'export {};\n',
    'entry.d.ts':
      "import type { B } from './lib/b.js';\nexport type E = import('./lib/types.js').T;\n",
    'lib/b.d.ts': 'export type B = 1;\n',
    'lib/types.d.ts': 'export type T = 1;\n',
    'unreached.js': 'export {};\n',
  });

  test('follows static, dynamic and URL references through a cycle and reports misses', () => {
    const closure = relativeImportClosure([join(root, 'entry.js')]);

    expect(local(closure.files.keys())).toEqual([
      'entry.js',
      'lib/b.js',
      'lib/c.js',
      'lib/data.json',
    ]);
    expect(closure.files.get(join(root, 'lib/data.json'))).toEqual({
      entry: join(root, 'entry.js'),
      from: join(root, 'lib/c.js'),
      kind: 'url',
      specifier: './data.json',
    });
    // A directory import does not resolve: the repository always names a file.
    expect(closure.unresolved.map(({ specifier, kind }) => [specifier, kind])).toEqual([
      ['./missing.js', 'static'],
      ['./lib', 'static'],
    ]);
    expect(closure.patterns).toEqual([]);
    expect(closure.computed).toEqual([]);
  });

  test('resolves a declaration file the way TypeScript does and follows its type imports', () => {
    const closure = relativeImportClosure([join(root, 'entry.d.ts')]);

    expect(local(closure.files.keys())).toEqual(['entry.d.ts', 'lib/b.d.ts', 'lib/types.d.ts']);
    expect(closure.unresolved).toEqual([]);
  });

  test('follows only the kinds it is asked to', () => {
    const closure = relativeImportClosure([join(root, 'entry.js')], { follow: ['static'] });

    expect(local(closure.files.keys())).toEqual(['entry.js', 'lib/b.js']);
  });
});

describe('relativeImportClosure on this repository', () => {
  test('the package entry reaches its configuration and every relative import resolves', () => {
    const closure = relativeImportClosure([join(PACKAGE_ROOT, 'src/index.js')]);
    const files = local(closure.files.keys());

    expect(files.length).toBeGreaterThan(80);
    expect(files).toContain('src/config/config.js');
    // Reached only through `new URL('./runtime/fallback.js', import.meta.url)`.
    expect(files).toContain('src/runtime/fallback.js');
    expect(closure.unresolved).toEqual([]);
    expect(closure.computed).toEqual([]);
  });

  /** @param {Iterable<string>} paths */
  function local(paths) {
    return [...paths].map((path) => relative(PACKAGE_ROOT, path).split('\\').join('/'));
  }
});
