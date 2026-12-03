import { test, expect, describe } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PACKAGE_ROOT } from '../../test/setup/paths.js';

// `src/core/` and `src/runtime/` are the halves of the pipeline that have to run
// where there is no filesystem: bundled into a consumer's SSR output, and
// eventually on an edge runtime. A `node:` import there does not fail here, it
// fails at the consumer's build, which is why this is asserted rather than left
// to review.
const SRC = join(PACKAGE_ROOT, 'src');
const CORE = join(SRC, 'core');
const RUNTIME = join(SRC, 'runtime');
const SCHEMA = join(SRC, 'schema.js');
// The Starlight route middleware and everything it imports run inside the consumer's
// SSR bundle on every collected page, exactly like the runtime directory.
const STARLIGHT = join(SRC, 'starlight');
// The edge subpaths are bundled into a Worker, an Edge Function or Routing Middleware.
const EDGE = join(SRC, 'edge');
const EDGE_ENTRY = join(SRC, 'edge.js');
// The EmDash catalog is bundled into the consumer's server and, on Cloudflare, a
// Worker. It builds its descriptors with the pure content and page helpers.
const EMDASH = join(SRC, 'emdash');
const CONTENT = join(SRC, 'content.js');
const ANALYTICS = join(SRC, 'analytics.js');
const PAGE = join(SRC, 'page.js');

/** @returns {string[]} every .js file under `dir`, excluding tests. */
function sourceFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return entry.endsWith('.js') && !entry.endsWith('.test.js') ? [full] : [];
  });
}

describe('src/core and src/runtime safety', () => {
  // The public schema entry is also bundled into edge/runtime consumers. It
  // lives at the package root to pair with its hand-written declaration.
  const files = [...sourceFiles(CORE), ...sourceFiles(RUNTIME), ...sourceFiles(STARLIGHT), ...sourceFiles(EDGE), ...sourceFiles(EMDASH), EDGE_ENTRY, SCHEMA, CONTENT, PAGE, ANALYTICS];

  test('the boundary covers a real set of modules, so an empty pass means nothing', () => {
    expect(files.length).toBeGreaterThan(10);
    expect(sourceFiles(RUNTIME).length).toBeGreaterThan(0);
  });

  test('no module imports a node: builtin', () => {
    const offenders = files
      .filter((file) => /(?:from|import)\s*\(?\s*['"]node:/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(CORE, file));
    expect(offenders).toEqual([]);
  });

  test('no module reaches into a directory that does read the filesystem', () => {
    // `src/lib/errors.js` is pure and allowed, as is anything in core (which this
    // same suite checks). Everything else in src/lib, src/build, src/sources,
    // src/generators, and src/hooks reads the filesystem.
    const offenders = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const [, specifier] of source.matchAll(/from\s*['"]([^'"]+)['"]/g)) {
        if (!specifier.startsWith('.')) continue;
        const target = join(file, '..', specifier);
        // Both safe directories may import from each other and from themselves.
        if (!relative(CORE, target).startsWith('..')) continue;
        if (!relative(RUNTIME, target).startsWith('..')) continue;
        if (!relative(STARLIGHT, target).startsWith('..')) continue;
        if (!relative(EDGE, target).startsWith('..')) continue;
        if (!relative(EMDASH, target).startsWith('..')) continue;
        if (target === SCHEMA || target === CONTENT || target === PAGE || target === ANALYTICS) continue;
        if (target.endsWith(join('lib', 'errors.js'))) continue;
        // Pure string escaping, shared with the components.
        if (target.endsWith(join('lib', 'serialize-jsonld.js'))) continue;
        offenders.push(`${relative(CORE, file)} -> ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('bare imports in bundled modules', () => {
  // Everything here is bundled into a consumer's server or edge output, so a new
  // package import is a new runtime dependency for every project. `yaml` in
  // particular belongs to `astro-aeo fix` alone and must never appear.
  const ALLOWED = [
    /^turndown$/,
    /^linkedom\/worker$/,
    /^astro:/,
    /^astro-aeo:/,
    /^virtual:astro-aeo\//,
  ];

  test('come only from the runtime dependency allowlist', () => {
    const files = [...sourceFiles(CORE), ...sourceFiles(RUNTIME), ...sourceFiles(STARLIGHT), ...sourceFiles(EDGE), ...sourceFiles(EMDASH), EDGE_ENTRY, SCHEMA, CONTENT, PAGE, ANALYTICS];
    const offenders = [];
    for (const file of files) {
      // JSDoc `import('astro')` type references are not imports.
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const specifiers = [
        ...source.matchAll(/^\s*(?:import|export)\s[^'"\n]*?from\s*['"]([^'"]+)['"]/gm),
        ...source.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm),
        ...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
      ].map((match) => match[1]);
      for (const specifier of specifiers) {
        if (specifier.startsWith('.') || ALLOWED.some((pattern) => pattern.test(specifier))) continue;
        offenders.push(`${relative(CORE, file)} -> ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('static edge bundles', () => {
  /** @param {string} entry @param {Set<string>} [seen] @returns {Set<string>} */
  function closure(entry, seen = new Set()) {
    if (seen.has(entry)) return seen;
    seen.add(entry);
    for (const [, specifier] of readFileSync(entry, 'utf8').matchAll(/from\s*['"](\.[^'"]+)['"]/g)) {
      closure(join(entry, '..', specifier), seen);
    }
    return seen;
  }

  test.each(['cloudflare', 'netlify', 'vercel'])('%s reaches no development-only or build module', (provider) => {
    const reached = [...closure(join(EDGE, `${provider}.js`))].map((file) => relative(join(CORE, '..'), file));
    expect(reached).toContain(join('runtime', 'edge', 'handler.js'));
    expect(reached.filter((file) => /dev-loopback|rewrite-diagnostics|^build|^hooks|^audit|^virtual|middleware\.js$/.test(file))).toEqual([]);
    // Small on purpose: an edge bundle pays for every module on every cold start.
    expect(reached.length).toBeLessThan(12);
  });
});
