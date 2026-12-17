// @ts-check
// Templates are the example projects in the `examples/` folder of the repository clone this tool
// runs in; there is no other source. An example is a folder there whose `package.json` git tracks
// and the checkout has; a folder git does not track is not one, such as the ignored
// `node_modules`, `dist` and `.astro` that switching to a branch without that example leaves
// behind. `exampleTemplate` turns an example folder into a template: the
// files git tracks there (so never `node_modules`, `dist`, `.astro` or other build output), with
// the `astro-aeo` dependency pinned to `^<version in astro-aeo/package.json>`. In the template's
// Markdown files, a relative link that leaves the example folder (to a sibling example, say)
// becomes an absolute URL on GitHub, because a scaffolded copy has no siblings.
//
// A template's one-line description is its row in the table of `examples/README.md`
// (`| [name](name/) | description |`), the index a reader of the repository already sees.
// An example folder without a row there is an error, not a template without a description.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';

/**
 * One file of a template, by its template-relative POSIX path.
 *
 * @typedef {object} TemplateFile
 * @property {string} path For example `src/pages/index.astro` or `.gitignore`.
 * @property {Buffer} data
 */

/**
 * One template as `--list` shows it.
 *
 * @typedef {object} TemplateEntry
 * @property {string} name The example folder name, for example `blog`.
 * @property {string} description One line, plain text.
 * @property {boolean} database Whether the project keeps its content in an EmDash database
 *   that has to be created before the site shows anything.
 */

/**
 * The clone of the Astro-AEO repository this tool runs in.
 *
 * @typedef {object} Repository
 * @property {string} root Absolute path of the clone.
 * @property {string} examplesDir Absolute path of `examples/`.
 * @property {string} astroAeoVersion The version in `astro-aeo/package.json`, which every template
 *   pins as `^<version>`.
 * @property {string} webUrl The repository's web address, from `repository.url` in
 *   `astro-aeo/package.json`, for example `https://github.com/ZAAI-com/Astro-AEO`.
 */

/**
 * The templates of one repository clone.
 *
 * @typedef {object} TemplateSource
 * @property {Repository} repository The clone the templates come from.
 * @property {TemplateEntry[]} entries In the order `--list` prints them.
 * @property {(name: string) => Promise<TemplateFile[]>} files The files of one entry.
 */

/**
 * Path segments that only build output, installs or local state produce. Git never tracks
 * them in an example; a template that would contain one is refused instead of scaffolded.
 */
const GENERATED = new Set(['node_modules', 'dist', '.astro', '.cloudflare', '.wrangler', '.vercel', '.netlify', '.emdash']);

/**
 * An example's `package.json` with its `astro-aeo` dependency set to `^<version>`. Everything
 * else keeps its order and formatting (examples are written as `JSON.stringify(_, null, 2)`).
 *
 * @param {Buffer | string} source
 * @param {string} version
 * @returns {Buffer}
 */
export function pinAstroAeo(source, version) {
  const manifest = JSON.parse(String(source));
  const field = ['dependencies', 'devDependencies'].find((key) => typeof manifest[key]?.['astro-aeo'] === 'string');
  if (!field) throw new Error('the example package.json does not depend on astro-aeo');
  manifest[field]['astro-aeo'] = `^${version}`;
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * The repository's web address from a `package.json` `repository.url`, such as
 * `git+https://github.com/ZAAI-com/Astro-AEO.git`.
 *
 * @param {string} url
 * @returns {string} For example `https://github.com/ZAAI-com/Astro-AEO`.
 */
export function repositoryWebUrl(url) {
  return url
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');
}

/**
 * Applies `change` to every link destination in prose: inline links and images, reference
 * definitions, and `href`/`src` attributes of inline HTML. Fenced code and inline code spans
 * stay as written. (The same scan as the astro-aeo package's README sync, which this
 * dependency-free package cannot import.)
 *
 * @param {string} markdown
 * @param {(target: string) => string} change
 * @returns {string}
 */
export function rewriteMarkdownLinks(markdown, change) {
  /** @type {string | null} */
  let fence = null;
  return markdown
    .split('\n')
    .map((line) => {
      if (fence) {
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
        return line;
      }
      const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        fence = open[1];
        return line;
      }
      const definition = /^(\s{0,3}\[[^\]]+\]:\s+)(<[^>]*>|\S+)(.*)$/.exec(line);
      if (definition) {
        const [, head, raw, tail] = definition;
        return `${head}${rewrap(raw, change)}${tail}`;
      }
      return line
        .split(/((`+)(?:(?!\2)[\s\S])*?\2)/)
        .map((part, index) => {
          // split() with two groups yields text, span, inner backticks, text, ...
          if (index % 3 !== 0) return index % 3 === 1 ? part : '';
          return part.replace(/(\]\(\s*)(<[^>]*>|[^)\s]+)/g, (_match, head, raw) => `${head}${rewrap(raw, change)}`).replace(/(\b(?:href|src)=")([^"]*)(")/g, (_match, head, target, tail) => `${head}${change(target)}${tail}`);
        })
        .join('');
    })
    .join('\n');
}

/**
 * @param {string} raw
 * @param {(target: string) => string} change
 */
function rewrap(raw, change) {
  return raw.startsWith('<') && raw.endsWith('>') ? `<${change(raw.slice(1, -1))}>` : change(raw);
}

/**
 * A link target as a scaffolded copy needs it: unchanged when it stays inside the example (or
 * is an absolute URL, a root-absolute path or a pure `#anchor`), otherwise the repository path
 * it names as a GitHub URL, `tree/main` for a folder and `blob/main` for a file, keeping the
 * query string and fragment.
 *
 * @param {string} target The destination as written.
 * @param {{
 *   from: string,
 *   example: string,
 *   repository: string,
 *   isDirectory: (path: string) => boolean,
 * }} context `from` is the repository-relative folder of the Markdown file, `example` the
 *   repository-relative example folder (`examples/emdash-blog`), `repository` the web address.
 * @returns {string}
 */
export function outsideLinkTarget(target, { from, example, repository, isDirectory }) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/') || target.startsWith('#')) {
    return target;
  }
  const split = target.search(/[?#]/);
  const path = split < 0 ? target : target.slice(0, split);
  const rest = split < 0 ? '' : target.slice(split);
  if (path === '') return target;
  const resolved = posix.normalize(posix.join(from, path)).replace(/\/$/, '');
  if (resolved === example || resolved.startsWith(`${example}/`)) return target;
  if (resolved === '..' || resolved.startsWith('../')) {
    throw new Error(`the link ${target} in ${from} leaves the repository`);
  }
  const kind = path.endsWith('/') || resolved === '.' || isDirectory(resolved) ? 'tree' : 'blob';
  return `${repository}/${kind}/main${resolved === '.' ? '' : `/${resolved}`}${rest}`;
}

/**
 * The files git tracks below an example folder, example-relative and sorted.
 *
 * @param {string} exampleDir
 * @returns {string[]}
 */
export function trackedExampleFiles(exampleDir) {
  const result = spawnSync('git', ['ls-files', '-z', '--', '.'], {
    cwd: exampleDir,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    throw new Error(`could not list the files git tracks in ${exampleDir}: ${result.error?.message ?? result.stderr.trim()}`);
  }
  const files = result.stdout.split('\0').filter(Boolean).sort();
  for (const file of files) {
    const generated = file.split('/').find((segment) => GENERATED.has(segment));
    if (generated) throw new Error(`${exampleDir} tracks ${file}, which is ${generated} output`);
  }
  return files;
}

/**
 * The examples: the folders of `examples/` whose `package.json` git tracks and the checkout has,
 * sorted by name. Like a template's files they come from git, so a folder git does not track is
 * not an example (such as the ignored `node_modules`, `dist` and `.astro` that a branch without
 * that example leaves behind), and neither is one deleted from disk but not yet from git.
 *
 * @param {string} examplesDir Absolute path of `examples/`.
 * @returns {string[]}
 */
export function trackedExampleFolders(examplesDir) {
  // Not trackedExampleFiles: its check for build output refuses one template, not the whole list.
  const names = git(examplesDir, ['ls-files', '-z', '--', '.'])
    .split('\0')
    .filter((path) => /^[^/]+\/package\.json$/.test(path))
    .map((path) => path.split('/')[0])
    .filter((name) => existsSync(join(examplesDir, name, 'package.json')));
  // A file in conflict is listed once per merge stage; and 'emdash-blog/' sorts before 'emdash/'.
  return [...new Set(names)].sort();
}

/**
 * A Markdown text without its generated blocks: what sits between `<!-- generated:<id> -->` and
 * `<!-- /generated:<id> -->`, markers included. An example's README ends with "Numbers and
 * proof", which is about this repository (its release gate, its measured builds) and says
 * nothing true about the project made from the example.
 *
 * @param {string} text
 * @returns {string}
 */
export function withoutGeneratedBlocks(text) {
  // A block takes the blank lines around it along: one blank line stays between what was before
  // and after it, and a text that ended with the block ends with one line break.
  return text.replace(/\n*<!-- generated:([a-z0-9-]+) -->[\s\S]*?<!-- \/generated:\1 -->\n*/g, (block, _id, offset) => (offset + block.length >= text.length ? '\n' : '\n\n'));
}

/**
 * Turns an example folder into a template, its files in path order.
 *
 * @param {string} exampleDir Absolute path of `examples/<name>`.
 * @param {Repository} repository
 * @returns {Promise<TemplateFile[]>}
 */
export async function exampleTemplate(exampleDir, repository) {
  const files = trackedExampleFiles(exampleDir);
  if (!files.includes('package.json')) throw new Error(`${exampleDir} has no package.json`);
  const example = git(exampleDir, ['rev-parse', '--show-prefix']).trim().replace(/\/$/, '');
  /** @param {string} path Repository-relative. */
  const isDirectory = (path) => git(exampleDir, ['ls-files', '-z', '--', `:/${path}/`]) !== '';
  return Promise.all(
    files.map(async (path) => {
      /** @type {Buffer} */
      let data = await readFile(join(exampleDir, path));
      if (path === 'package.json') data = pinAstroAeo(data, repository.astroAeoVersion);
      else if (/\.mdx?$/.test(path)) {
        const context = {
          from: posix.join(example, posix.dirname(path)),
          example,
          repository: repository.webUrl,
          isDirectory,
        };
        const text = String(data);
        const rewritten = rewriteMarkdownLinks(withoutGeneratedBlocks(text), (target) => outsideLinkTarget(target, context));
        if (rewritten !== text) data = Buffer.from(rewritten);
      }
      return { path, data };
    }),
  );
}

/**
 * Runs git in `cwd` and returns its output.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @returns {string}
 */
function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.error?.message ?? result.stderr.trim()}`);
  }
  return result.stdout;
}

/**
 * The description column of `examples/README.md`, by example name, in table order.
 *
 * @param {string} readme
 * @returns {Map<string, string>}
 */
export function exampleDescriptions(readme) {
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
 * Every example as a template entry, in the order of the `examples/README.md` table. The examples
 * come from git (`trackedExampleFolders`); an example without a row, or a row without an example,
 * is an error.
 *
 * @param {string} examplesDir Absolute path of `examples/`.
 * @returns {Promise<TemplateEntry[]>}
 */
export async function readExampleIndex(examplesDir) {
  const folders = trackedExampleFolders(examplesDir);
  const descriptions = exampleDescriptions(await readFile(join(examplesDir, 'README.md'), 'utf8'));
  const problems = [];
  for (const name of folders) {
    if (!descriptions.get(name)) {
      problems.push(`example ${name} has no description: add "| [${name}](${name}/) | ... |"`);
    }
  }
  for (const name of descriptions.keys()) {
    if (!folders.includes(name)) {
      problems.push(`the table names ${name}, which is not an example: examples/${name}/package.json is missing or git does not track it`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`examples/README.md does not describe the examples:\n${problems.join('\n')}`);
  }
  return Promise.all(
    [...descriptions].map(async ([name, description]) => {
      const manifest = JSON.parse(await readFile(join(examplesDir, name, 'package.json'), 'utf8'));
      return { name, description, database: typeof manifest.dependencies?.emdash === 'string' };
    }),
  );
}

/**
 * The repository this copy of the tool sits in: the nearest ancestor of `packageRoot` with a
 * `pnpm-workspace.yaml`, `examples/README.md` and `astro-aeo/package.json`.
 *
 * @param {string} packageRoot
 * @returns {Promise<Repository>}
 */
export async function findRepository(packageRoot) {
  let directory = packageRoot;
  for (;;) {
    const astroAeo = join(directory, 'astro-aeo', 'package.json');
    if (existsSync(join(directory, 'pnpm-workspace.yaml')) && existsSync(join(directory, 'examples', 'README.md')) && existsSync(astroAeo)) {
      const pkg = JSON.parse(await readFile(astroAeo, 'utf8'));
      const webUrl = repositoryWebUrl(String(pkg.repository?.url ?? pkg.repository ?? ''));
      if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(webUrl)) {
        throw new Error(`the repository.url of astro-aeo/package.json is not a GitHub repository: ${webUrl}`);
      }
      return { root: directory, examplesDir: join(directory, 'examples'), astroAeoVersion: pkg.version, webUrl };
    }
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`this tool runs only inside a clone of the Astro-AEO repository, where it reads the templates from examples/, and ${packageRoot} is not in one`);
    }
    directory = parent;
  }
}

/**
 * The templates this tool scaffolds from: the examples of the repository clone it sits in.
 *
 * @param {string} packageRoot The folder holding this tool's `package.json`.
 * @returns {Promise<TemplateSource>}
 */
export async function openTemplates(packageRoot) {
  const repository = await findRepository(packageRoot);
  const entries = await readExampleIndex(repository.examplesDir);
  return {
    repository,
    entries,
    files: async (name) => exampleTemplate(join(repository.examplesDir, known(entries, name)), repository),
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
