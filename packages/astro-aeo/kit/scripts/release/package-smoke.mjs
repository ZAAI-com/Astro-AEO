#!/usr/bin/env node
// @ts-check
// Packs the package, checks its size and contents, then (unless --inspect-only) installs
// the tarball into a throwaway Astro project and builds it.
//
// The contents check derives what must ship from the code instead of a hand-written
// list, so moving a file cannot leave a stale or missing entry behind:
// - every `exports` and `bin` target, plus package.json, README.md and LICENSE;
// - every file those entries reach through relative imports, `import()` and
//   `new URL('<literal>', import.meta.url)` (directly or through a local helper);
// - for a computed `new URL('<dir>/' + name + '<suffix>', import.meta.url)`, every
//   tracked file matching that pattern. `src/reports/contracts.js` reads
//   `schema/<name>.schema.json` this way; the schemas named in `exports` are also
//   required as export targets.
// Nothing that is a test, a tsconfig.json, a maintainer note, repository tooling or
// untracked may ship.
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { RELEASE_THRESHOLDS } from '../../benchmarks/thresholds.mjs';
import { relativeImportClosure } from '../lib/import-closure.mjs';
import { isEntryPoint } from '../lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

const PACKED_LIMIT = RELEASE_THRESHOLDS.packagePackedBytes;
const UNPACKED_LIMIT = RELEASE_THRESHOLDS.packageUnpackedBytes;
const gitInstall = process.argv.includes('--git');
const inspectOnly = process.argv.includes('--inspect-only');
const allowSizeOverage = process.argv.includes('--allow-size-overage');
const keepTemporary = process.env.AEO_KEEP_PACKAGE_SMOKE === '1';

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, capture?: boolean, env?: NodeJS.ProcessEnv }} [options]
 */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? PACKAGE_ROOT,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    env: { ...process.env, ...options.env },
  });
  if (result.status !== 0) {
    if (options.capture) {
      if (result.stdout) process.stderr.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
    }
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? 'no status'}`);
  }
  return result.stdout ?? '';
}

/** Files that ship whatever the code reaches. */
const ALWAYS = ['package.json', 'README.md', 'LICENSE'];

/**
 * Package-relative paths that must never ship, and why.
 *
 * @type {ReadonlyArray<readonly [RegExp, string]>}
 */
export const FORBIDDEN = [
  [/(?:^|\/)[^/]+\.test\.[cm]?[jt]s$/, 'a test file'],
  [/(?:^|\/)tsconfig\.json$/, 'a TypeScript project file'],
  // Feature READMEs are user documentation and ship. These three describe the source
  // tree, the output writer and the shared helpers to maintainers only.
  [/^src\/(?:(?:output|shared)\/)?README\.md$/, 'a maintainer note'],
  [/^(?:kit|test|docs|recipes|\.github|\.changeset)\//, 'repository tooling, not package code'],
];

/**
 * @typedef {object} PackRequirements
 * @property {Map<string, string>} required Package-relative path, and why it must ship.
 * @property {Array<{ directory: string, name: RegExp, glob: string, reason: string }>} patterns
 *   Files read through a computed URL: every tracked file below `directory` whose
 *   remaining path matches `name` must ship.
 * @property {string[]} problems References the derivation itself cannot accept.
 */

/**
 * Every `exports` and `bin` target, with a label that names it in messages.
 *
 * @param {{ name?: string, exports?: unknown, bin?: unknown }} pkg
 * @returns {Array<{ path: string, label: string }>}
 */
export function packageEntries(pkg) {
  /** @type {Array<{ path: string, label: string }>} */
  const entries = [];
  /** @param {unknown} value @param {string} label */
  const add = (value, label) => {
    if (typeof value === 'string') entries.push({ path: value.replace(/^\.\//, ''), label });
    else if (value && typeof value === 'object') {
      for (const [condition, target] of Object.entries(value)) {
        add(target, `${label} (${condition})`);
      }
    }
  };
  const exports = pkg.exports;
  if (typeof exports === 'string') add(exports, 'export "."');
  else if (exports && typeof exports === 'object') {
    for (const [key, value] of Object.entries(exports)) add(value, `export "${key}"`);
  }
  if (typeof pkg.bin === 'string') add(pkg.bin, `bin "${pkg.name}"`);
  else if (pkg.bin && typeof pkg.bin === 'object') {
    for (const [name, target] of Object.entries(pkg.bin)) add(target, `bin "${name}"`);
  }
  return entries;
}

/**
 * What the tarball must contain, derived from the package's entries and the code they reach.
 *
 * @param {{ name?: string, exports?: unknown, bin?: unknown }} pkg
 * @param {string} [root] Package root the entries resolve from.
 * @returns {PackRequirements}
 */
export function derivePackRequirements(pkg, root = PACKAGE_ROOT) {
  /** @type {Map<string, string>} */
  const labels = new Map();
  for (const { path, label } of packageEntries(pkg)) {
    const file = resolve(root, path);
    if (!labels.has(file)) labels.set(file, label);
  }
  const closure = relativeImportClosure(labels.keys());
  /** @param {string} file */
  const local = (file) => relative(root, file).split(sep).join('/');
  /** @param {{ entry: string, from: string | null, kind: string | null, specifier: string | null }} reach */
  const why = (reach) => {
    const origin = labels.get(reach.entry) ?? local(reach.entry);
    if (reach.from === null) return origin;
    return `${reach.kind} reference '${reach.specifier}' in ${local(reach.from)}, from ${origin}`;
  };

  /** @type {PackRequirements} */
  const requirements = { required: new Map(), patterns: [], problems: [] };
  for (const path of ALWAYS) requirements.required.set(path, 'always shipped');
  for (const [file, reach] of closure.files) {
    const path = local(file);
    if (path.startsWith('../')) {
      requirements.problems.push(`reference leaves the package: ${path} (${why(reach)})`);
    } else if (!requirements.required.has(path)) requirements.required.set(path, why(reach));
  }
  // A missing entry is already a missing required file; only report what entries reach.
  for (const reach of closure.unresolved) {
    if (reach.kind === null) continue;
    requirements.problems.push(`relative reference does not resolve to a file: ${why(reach)}`);
  }
  for (const reach of closure.patterns) {
    const directory = local(reach.directory).replace(/\/$/, '');
    if (directory.startsWith('..')) {
      requirements.problems.push(`reference leaves the package: ${directory}/ (${why(reach)})`);
      continue;
    }
    const { specifier } = reach;
    const rest = specifier.slice(specifier.lastIndexOf('/', specifier.indexOf('*')) + 1);
    const glob = directory ? `${directory}/${rest}` : rest;
    requirements.patterns.push({ directory, name: reach.name, glob, reason: why(reach) });
  }
  for (const reach of closure.computed) {
    requirements.problems.push(
      `file reference cannot be derived: new URL(${reach.specifier}, import.meta.url) in ` +
        `${local(reach.from)}, from ${labels.get(reach.entry)}; start it with a literal path`,
    );
  }
  return requirements;
}

/**
 * Checks a tarball file list against derived requirements. Pure: every input is given.
 *
 * @param {{ files: string[], tracked: string[] | null, requirements: PackRequirements }} input
 *   `files` and `tracked` are package-relative; `tracked` is `null` outside a git checkout,
 *   which skips the untracked-file check.
 * @returns {string[]} One message per problem; empty when the contents are right.
 */
export function checkPackContents({ files, tracked, requirements }) {
  const packed = new Set(files);
  const known = tracked ? new Set(tracked) : null;
  const errors = [...requirements.problems];
  for (const [path, reason] of requirements.required) {
    if (!packed.has(path)) errors.push(`required package file is absent: ${path} (${reason})`);
  }
  for (const { directory, name, glob, reason } of requirements.patterns) {
    const prefix = directory ? `${directory}/` : '';
    const matches = (tracked ?? files).filter(
      (path) => path.startsWith(prefix) && name.test(path.slice(prefix.length)),
    );
    if (matches.length === 0) errors.push(`no package file matches ${glob} (${reason})`);
    for (const path of matches) {
      if (!packed.has(path)) {
        errors.push(`required package file is absent: ${path} (matches ${glob}: ${reason})`);
      }
    }
  }
  for (const path of files) {
    for (const [pattern, kind] of FORBIDDEN) {
      if (pattern.test(path)) errors.push(`forbidden package file is present: ${path} (${kind})`);
    }
    if (known && !known.has(path)) {
      errors.push(`untracked file is in the tarball: ${path} (git does not track it)`);
    }
  }
  return errors;
}

/**
 * Package-relative paths git tracks, or `null` when this is not a git checkout.
 *
 * @returns {string[] | null}
 */
function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    console.warn('git ls-files failed, so the untracked-file check is skipped (no checkout?).');
    return null;
  }
  return result.stdout.split('\0').filter(Boolean);
}

/**
 * The pnpm specifier that installs the package from this repository at `revision`. The
 * package lives in a workspace folder, so pnpm's `&path:` selector names that folder;
 * npm, yarn and bun have no equivalent and cannot install it from Git.
 *
 * @param {string} revision Commit to install.
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 * @returns {string}
 */
export function gitDependency(revision, repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const folder = relative(repoRoot, packageRoot).split(sep).join('/');
  return `git+${pathToFileURL(repoRoot).href}#${revision}${folder ? `&path:/${folder}` : ''}`;
}

// Importable for its pure checks; runs only as a script.
if (isEntryPoint(import.meta.url)) await main();

async function main() {
  const temporary = await mkdtemp(resolve(tmpdir(), 'astro-aeo-package-smoke-'));
  const packDirectory = resolve(temporary, 'pack');
  await mkdir(packDirectory);

  try {
    const output = run('npm', ['pack', '--json', '--pack-destination', packDirectory], {
      capture: true,
    });
    const jsonStart = output.indexOf('[');
    const metadata = JSON.parse(output.slice(jsonStart))[0];
    const sizeErrors = [];

    if (metadata.size > PACKED_LIMIT) {
      sizeErrors.push(`packed size ${metadata.size} exceeds ${PACKED_LIMIT} bytes`);
    }
    if (metadata.unpackedSize > UNPACKED_LIMIT) {
      sizeErrors.push(`unpacked size ${metadata.unpackedSize} exceeds ${UNPACKED_LIMIT} bytes`);
    }

    const pkg = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
    const contentErrors = checkPackContents({
      files: metadata.files.map((/** @type {{ path: string }} */ file) => file.path),
      tracked: trackedFiles(),
      requirements: derivePackRequirements(pkg),
    });

    if (contentErrors.length > 0) throw new Error(contentErrors.join('\n'));
    if (sizeErrors.length > 0 && !allowSizeOverage) throw new Error(sizeErrors.join('\n'));
    for (const error of sizeErrors) console.warn(`SIZE OVERAGE ALLOWED FOR DIAGNOSTICS: ${error}`);
    console.log(
      `Packed ${metadata.filename}: ${metadata.size} bytes packed, ${metadata.unpackedSize} bytes unpacked, ${metadata.entryCount} files.`,
    );

    if (!inspectOnly) {
      const consumer = resolve(temporary, 'consumer');
      await mkdir(resolve(consumer, 'src/pages'), { recursive: true });
      const tarball = resolve(packDirectory, metadata.filename);
      // Only a Git install needs a revision; tarball mode also runs outside a checkout.
      const revision = gitInstall
        ? run('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, capture: true }).trim()
        : null;
      const dependency = gitInstall ? gitDependency(revision ?? '') : `file:${tarball}`;
      console.log(
        `Installing ${gitInstall ? `Git HEAD ${revision} (committed files only)` : 'the working-tree tarball'}.`,
      );
      const installedAstro = JSON.parse(
        await readFile(resolve(PACKAGE_ROOT, 'node_modules/astro/package.json'), 'utf8'),
      ).version;
      await writeFile(
        resolve(consumer, 'package.json'),
        `${JSON.stringify(
          {
            name: 'astro-aeo-packed-smoke',
            private: true,
            type: 'module',
            dependencies: { astro: installedAstro, 'astro-aeo': dependency },
          },
          null,
          2,
        )}\n`,
      );
      await writeFile(
        resolve(consumer, 'astro.config.mjs'),
        `import { defineConfig } from 'astro/config';\nimport aeo from 'astro-aeo';\n\nexport default defineConfig({\n  site: 'https://example.test',\n  integrations: [aeo()],\n});\n`,
      );
      await writeFile(
        resolve(consumer, 'pnpm-workspace.yaml'),
        'allowBuilds:\n  esbuild: true\n  sharp: false\n',
      );
      await writeFile(resolve(consumer, '.npmrc'), 'auto-install-peers=false\n');
      await writeFile(
        resolve(consumer, 'src/pages/index.astro'),
        `---\nimport { AeoPage, FaqJsonLd } from 'astro-aeo/components';\n---\n<html><head><title>Packed consumer</title><meta name="description" content="Tarball smoke test" /></head><body><main><AeoPage markdown="# Authored source" title="Packed consumer" /><h1>Packed consumer</h1><FaqJsonLd items={[{ question: 'Packed?', answer: 'Yes.' }]} /></main></body></html>\n`,
      );

      // Prefer the content-addressed store populated by the root's frozen install,
      // while allowing pnpm to fill a missing optional tarball. This also avoids
      // npm independently re-resolving Astro's fast-moving prerelease graph.
      run('pnpm', ['install', '--prefer-offline'], { cwd: consumer });
      const importTargets = [
        'astro-aeo',
        'astro-aeo/page',
        'astro-aeo/extract',
        'astro-aeo/schema',
        'astro-aeo/content',
        'astro-aeo/starlight',
        'astro-aeo/emdash',
        'astro-aeo/emdash/catalog',
        'astro-aeo/analytics',
        'astro-aeo/edge',
        'astro-aeo/edge/cloudflare',
        'astro-aeo/edge/netlify',
        'astro-aeo/edge/vercel',
      ];
      run(
        'node',
        [
          '--input-type=module',
          '-e',
          `const imports = ${JSON.stringify(importTargets)};
  await Promise.all(imports.map((specifier) => import(specifier)));
  for (const specifier of ['astro-aeo/components', 'astro-aeo/middleware']) import.meta.resolve(specifier);
  const schema = (await import('astro-aeo/schema.json', { with: { type: 'json' } })).default;
  const pkg = (await import('astro-aeo/package.json', { with: { type: 'json' } })).default;
  if (schema.title !== 'Astro-AEO configuration' || pkg.name !== 'astro-aeo') process.exit(1);
  for (const specifier of Object.keys(pkg.exports).filter(key => key.endsWith('schema.json'))) {
    const contract = (await import('astro-aeo' + specifier.slice(1), { with: { type: 'json' } })).default;
    if (!contract || typeof contract !== 'object' || typeof contract.$schema !== 'string') process.exit(1);
  }`,
        ],
        { cwd: consumer },
      );
      run(resolve(consumer, 'node_modules/.bin/astro'), ['build'], { cwd: consumer });

      const markdown = await readFile(resolve(consumer, 'dist/index.md'), 'utf8');
      if (!markdown.includes('# Authored source')) {
        throw new Error('packed Astro fixture did not preserve the authored Markdown source');
      }
      const installedSchema = JSON.parse(
        await readFile(
          resolve(consumer, 'node_modules/astro-aeo/schema/astro-aeo.schema.json'),
          'utf8',
        ),
      );
      if (installedSchema.title !== 'Astro-AEO configuration') {
        throw new Error('installed configuration schema is missing or invalid');
      }

      run(
        'node',
        [
          '--input-type=module',
          '-e',
          `const isExpectedMissingPeer = (error, peer) =>
    error?.code === 'ERR_MODULE_NOT_FOUND' &&
    String(error.message).startsWith("Cannot find package '" + peer + "' imported from ");
  for (const [specifier, peer] of [['astro-aeo/mdx', '@mdx-js/mdx'], ['astro-aeo/defuddle', 'defuddle']]) {
    if (
      isExpectedMissingPeer({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED', message: "Cannot find package '" + peer + "' imported from smoke" }, peer) ||
      isExpectedMissingPeer({ code: 'ERR_MODULE_NOT_FOUND', message: "Cannot find module '/broken/adapter.js'" }, peer)
    ) process.exit(1);
    try { await import(specifier); process.exit(1); }
    catch (error) {
      if (!isExpectedMissingPeer(error, peer)) process.exit(1);
    }
  }`,
        ],
        { cwd: consumer },
      );

      // Installing optional peers must be the only action that activates their
      // importable adapter subpaths. Core imports and the ordinary Astro build
      // above deliberately run before either peer is declared by the consumer.
      const installedMdx = JSON.parse(
        await readFile(resolve(PACKAGE_ROOT, 'node_modules/@mdx-js/mdx/package.json'), 'utf8'),
      ).version;
      const installedDefuddle = JSON.parse(
        await readFile(resolve(PACKAGE_ROOT, 'node_modules/defuddle/package.json'), 'utf8'),
      ).version;
      const consumerPackage = JSON.parse(await readFile(resolve(consumer, 'package.json'), 'utf8'));
      consumerPackage.dependencies['@mdx-js/mdx'] = installedMdx;
      consumerPackage.dependencies.defuddle = installedDefuddle;
      await writeFile(
        resolve(consumer, 'package.json'),
        `${JSON.stringify(consumerPackage, null, 2)}\n`,
      );
      // This install must not be frozen. The consumer's manifest was just edited to
      // declare both optional peers, so its lockfile is intentionally stale here, and
      // pnpm defaults frozen-lockfile to true whenever CI is set.
      run('pnpm', ['install', '--prefer-offline', '--no-frozen-lockfile'], { cwd: consumer });
      run(
        'node',
        [
          '--input-type=module',
          '-e',
          `const [mdx, defuddle] = await Promise.all([import('astro-aeo/mdx'), import('astro-aeo/defuddle')]);
  if (mdx.default?.apiVersion !== 1 || defuddle.default?.apiVersion !== 1) process.exit(1);
  const mdxResult = await mdx.default.render({
    pathname: '/packed-mdx',
    html: '',
    source: { kind: 'mdx', body: '# Packed MDX' },
  });
  const defuddleResult = await defuddle.default.render({
    pathname: '/packed-defuddle',
    html: '<html><head><title>Packed</title></head><body><main><h1>Packed Defuddle</h1><p>Local body text.</p></main></body></html>',
    extraction: { selectors: ['main'], removeSelectors: [], keepSelectors: [] },
  });
  if (mdxResult.status !== 'rendered' || mdxResult.markdown !== '# Packed MDX') process.exit(1);
  if (defuddleResult.status !== 'rendered' || !defuddleResult.markdown.includes('Packed Defuddle')) process.exit(1);`,
        ],
        { cwd: consumer },
      );
      for (const fixture of ['types-consumer', 'js-consumer']) {
        const directory = resolve(consumer, 'fixtures', fixture);
        await mkdir(directory, { recursive: true });
        for (const file of [
          'tsconfig.json',
          fixture === 'types-consumer' ? 'consumer.ts' : 'consumer.js',
        ]) {
          await writeFile(
            resolve(directory, file),
            await readFile(resolve(PACKAGE_ROOT, 'test', 'fixtures', 'consumers', fixture, file)),
          );
        }
        run(
          'node',
          [
            resolve(PACKAGE_ROOT, 'node_modules/typescript-floor/bin/tsc'),
            '--noEmit',
            '-p',
            resolve(directory, 'tsconfig.json'),
          ],
          { cwd: consumer },
        );
      }
      console.log(
        `${gitInstall ? 'Git dependency' : 'Packed tarball'} imports, Astro build, TypeScript and JSDoc consumers passed.`,
      );
    }
  } finally {
    if (keepTemporary) console.log(`Kept package smoke directory: ${temporary}`);
    else await rm(temporary, { recursive: true, force: true });
  }
}
