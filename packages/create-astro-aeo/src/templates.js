// @ts-check
// Templates are the example projects in the repository's `recipes/` folder. One function,
// `recipeTemplate`, turns a recipe folder into a template: the files git tracks there (so
// never `node_modules`, `dist`, `.astro` or other build output), every `.gitignore` renamed to
// `_gitignore` (npm drops `.gitignore` files from a tarball), and the `astro-aeo` dependency
// pinned to `^<version of packages/astro-aeo>`. Scaffolding renames `_gitignore` back.
//
// A template's one-line description is its row in the table of `recipes/README.md`
// (`| [name](name/) | description |`), the index a reader of the repository already sees.
// A recipe folder without a row there is an error, not a template without a description.
//
// The package's `prepack` script writes every template into `templates/` with
// `writeTemplates`, so the published package scaffolds without the network or the repository.
// `templates/manifest.json` lists them. Without that folder (inside the repository, before a
// pack) the CLI reads `recipes/` through the same `recipeTemplate`.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative, sep } from 'node:path';

/**
 * One file of a template, by its template-relative POSIX path.
 *
 * @typedef {object} TemplateFile
 * @property {string} path For example `src/pages/index.astro` or `_gitignore`.
 * @property {Buffer} data
 */

/**
 * One template as `--list` and the manifest show it.
 *
 * @typedef {object} TemplateEntry
 * @property {string} name The recipe folder name, for example `blog`.
 * @property {string} description One line, plain text.
 * @property {boolean} database Whether the project keeps its content in an EmDash database
 *   that has to be created before the site shows anything.
 */

/**
 * `templates/manifest.json`, written at pack time.
 *
 * @typedef {object} TemplateManifest
 * @property {string} astroAeo The `astro-aeo` range every template's `package.json` declares.
 * @property {TemplateEntry[]} templates
 */

/**
 * Where scaffolding reads its templates from.
 *
 * @typedef {object} TemplateSource
 * @property {'packed' | 'repository'} origin `packed` reads `templates/`, `repository` reads
 *   `recipes/`.
 * @property {TemplateEntry[]} entries In the order `--list` prints them.
 * @property {(name: string) => Promise<TemplateFile[]>} files The files of one entry.
 */

/** The template file name that stands for `.gitignore`. */
export const GITIGNORE_STANDIN = '_gitignore';

/**
 * Path segments that only build output, installs or local state produce. Git never tracks
 * them in a recipe; a template that would contain one is refused instead of shipped.
 */
const GENERATED = new Set([
  'node_modules',
  'dist',
  '.astro',
  '.wrangler',
  '.vercel',
  '.netlify',
  '.emdash',
]);

/**
 * The template path of a recipe file: `.gitignore` at any depth becomes `_gitignore`.
 *
 * @param {string} path Recipe-relative POSIX path.
 * @returns {string}
 */
export function templatePath(path) {
  return posix.basename(path) === '.gitignore'
    ? posix.join(posix.dirname(path), GITIGNORE_STANDIN)
    : path;
}

/**
 * A recipe's `package.json` with its `astro-aeo` dependency set to `^<version>`. Everything
 * else keeps its order and formatting (recipes are written as `JSON.stringify(_, null, 2)`).
 *
 * @param {Buffer | string} source
 * @param {string} version
 * @returns {Buffer}
 */
export function pinAstroAeo(source, version) {
  const manifest = JSON.parse(String(source));
  const field = ['dependencies', 'devDependencies'].find(
    (key) => typeof manifest[key]?.['astro-aeo'] === 'string',
  );
  if (!field) throw new Error('the recipe package.json does not depend on astro-aeo');
  manifest[field]['astro-aeo'] = `^${version}`;
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * The files git tracks below a recipe folder, recipe-relative and sorted.
 *
 * @param {string} recipeDir
 * @returns {string[]}
 */
export function trackedRecipeFiles(recipeDir) {
  const result = spawnSync('git', ['ls-files', '-z', '--', '.'], {
    cwd: recipeDir,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `could not list the files git tracks in ${recipeDir}: ${result.error?.message ?? result.stderr.trim()}`,
    );
  }
  const files = result.stdout.split('\0').filter(Boolean).sort();
  for (const file of files) {
    const generated = file.split('/').find((segment) => GENERATED.has(segment));
    if (generated) throw new Error(`${recipeDir} tracks ${file}, which is ${generated} output`);
  }
  return files;
}

/**
 * Turns a recipe folder into a template.
 *
 * @param {string} recipeDir Absolute path of `recipes/<name>`.
 * @param {string} astroAeoVersion The version of `packages/astro-aeo`.
 * @returns {Promise<TemplateFile[]>}
 */
export async function recipeTemplate(recipeDir, astroAeoVersion) {
  const files = trackedRecipeFiles(recipeDir);
  if (!files.includes('package.json')) throw new Error(`${recipeDir} has no package.json`);
  const template = await Promise.all(
    files.map(async (path) => {
      const data = await readFile(join(recipeDir, path));
      return {
        path: templatePath(path),
        data: path === 'package.json' ? pinAstroAeo(data, astroAeoVersion) : data,
      };
    }),
  );
  return template.sort(byPath);
}

/**
 * Orders template files by path, by UTF-16 code unit, the same for every source.
 *
 * @param {TemplateFile} a
 * @param {TemplateFile} b
 */
function byPath(a, b) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * The description column of `recipes/README.md`, by recipe name, in table order.
 *
 * @param {string} readme
 * @returns {Map<string, string>}
 */
export function recipeDescriptions(readme) {
  /** @type {Map<string, string>} */
  const descriptions = new Map();
  for (const line of readme.split('\n')) {
    const row = /^\|\s*\[([a-z0-9-]+)\]\(\1\/?\)\s*\|(.*)\|\s*$/.exec(line);
    if (!row) continue;
    const text = row[2]
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    descriptions.set(row[1], text);
  }
  return descriptions;
}

/**
 * Every recipe as a template entry, in the order of the `recipes/README.md` table.
 *
 * @param {string} recipesDir Absolute path of `recipes/`.
 * @returns {Promise<TemplateEntry[]>}
 */
export async function readRecipeIndex(recipesDir) {
  const folders = (await readdir(recipesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const descriptions = recipeDescriptions(await readFile(join(recipesDir, 'README.md'), 'utf8'));
  const problems = [];
  for (const name of folders) {
    if (!descriptions.get(name)) {
      problems.push(`recipe ${name} has no description: add "| [${name}](${name}/) | ... |"`);
    }
  }
  for (const name of descriptions.keys()) {
    if (!folders.includes(name)) problems.push(`the table names ${name}, which is not a folder`);
  }
  if (problems.length > 0) {
    throw new Error(`recipes/README.md does not describe the recipes:\n${problems.join('\n')}`);
  }
  return Promise.all(
    [...descriptions].map(async ([name, description]) => {
      const manifest = JSON.parse(await readFile(join(recipesDir, name, 'package.json'), 'utf8'));
      return { name, description, database: typeof manifest.dependencies?.emdash === 'string' };
    }),
  );
}

/**
 * The repository this copy of the package sits in, when it does: the nearest ancestor with a
 * `pnpm-workspace.yaml`, `recipes/README.md` and `packages/astro-aeo/package.json`.
 *
 * @param {string} packageRoot
 * @returns {Promise<{ recipesDir: string, astroAeoVersion: string } | null>}
 */
export async function findRepository(packageRoot) {
  let directory = packageRoot;
  for (;;) {
    const astroAeo = join(directory, 'packages', 'astro-aeo', 'package.json');
    if (
      existsSync(join(directory, 'pnpm-workspace.yaml')) &&
      existsSync(join(directory, 'recipes', 'README.md')) &&
      existsSync(astroAeo)
    ) {
      const { version } = JSON.parse(await readFile(astroAeo, 'utf8'));
      return { recipesDir: join(directory, 'recipes'), astroAeoVersion: version };
    }
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

/**
 * Writes every recipe as a template below `outDir`, then `manifest.json`. The manifest comes
 * last, so a folder left half-written by a failed run is never taken for a complete one.
 *
 * @param {string} recipesDir Absolute path of `recipes/`.
 * @param {string} outDir Replaced entirely.
 * @param {string} astroAeoVersion
 * @returns {Promise<TemplateManifest>}
 */
export async function writeTemplates(recipesDir, outDir, astroAeoVersion) {
  const entries = await readRecipeIndex(recipesDir);
  await rm(outDir, { recursive: true, force: true });
  for (const entry of entries) {
    for (const file of await recipeTemplate(join(recipesDir, entry.name), astroAeoVersion)) {
      const destination = join(outDir, entry.name, ...file.path.split('/'));
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.data);
    }
  }
  /** @type {TemplateManifest} */
  const manifest = { astroAeo: `^${astroAeoVersion}`, templates: entries };
  await writeFile(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/**
 * The files of one packed template, by template-relative POSIX path.
 *
 * @param {string} directory
 * @returns {Promise<TemplateFile[]>}
 */
async function readTemplateTree(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const absolute = join(entry.parentPath, entry.name);
    const path = relative(directory, absolute).split(sep).join('/');
    if (!entry.isFile()) throw new Error(`template file ${path} is not a regular file`);
    files.push({ path, data: await readFile(absolute) });
  }
  return files.sort(byPath);
}

/**
 * The templates this copy of the package scaffolds from: the packed `templates/` when it has
 * a manifest, otherwise the repository's `recipes/`.
 *
 * @param {string} packageRoot The folder holding this package's `package.json`.
 * @returns {Promise<TemplateSource>}
 */
export async function openTemplates(packageRoot) {
  const packed = join(packageRoot, 'templates');
  if (existsSync(join(packed, 'manifest.json'))) {
    /** @type {TemplateManifest} */
    const manifest = JSON.parse(await readFile(join(packed, 'manifest.json'), 'utf8'));
    const entries = manifest.templates;
    if (!Array.isArray(entries) || entries.some((entry) => !/^[a-z0-9-]+$/.test(entry?.name))) {
      throw new Error(`${join(packed, 'manifest.json')} is not a template manifest`);
    }
    return {
      origin: 'packed',
      entries,
      files: async (name) => readTemplateTree(join(packed, known(entries, name))),
    };
  }
  const repository = await findRepository(packageRoot);
  if (!repository) {
    throw new Error(
      `no templates found: ${packageRoot} has no templates/ folder and is not inside the Astro-AEO repository`,
    );
  }
  const { recipesDir, astroAeoVersion } = repository;
  const entries = await readRecipeIndex(recipesDir);
  return {
    origin: 'repository',
    entries,
    files: async (name) => recipeTemplate(join(recipesDir, known(entries, name)), astroAeoVersion),
  };
}

/**
 * `name` itself when it is one of `entries`; a template is never a path.
 *
 * @param {TemplateEntry[]} entries
 * @param {string} name
 * @returns {string}
 */
export function known(entries, name) {
  if (!entries.some((entry) => entry.name === name)) throw new Error(`unknown template: ${name}`);
  return name;
}
