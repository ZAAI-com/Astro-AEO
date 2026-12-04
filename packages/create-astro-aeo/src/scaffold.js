// @ts-check
import { lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** The name a project gets when its folder name has nothing usable in it. */
export const FALLBACK_NAME = 'astro-aeo-site';

/** Entries a folder may hold and still count as empty: a fresh `git init` leaves `.git`. */
const IGNORED_ENTRIES = new Set(['.git', '.DS_Store']);

/**
 * A valid npm package name made from a folder name: lower case, only `a-z`, `0-9`, `-`,
 * `.`, `_` and `~`, not starting with `.` or `_`, at most 214 characters.
 *
 * @param {string} folderName
 * @returns {string}
 */
export function sanitizePackageName(folderName) {
  const name = folderName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 214)
    .replace(/[._-]+$/, '');
  return name === '' || name === 'node_modules' || name === 'favicon.ico' ? FALLBACK_NAME : name;
}

/**
 * What is at the target folder now.
 *
 * @param {string} target Absolute path.
 * @returns {Promise<{ state: 'missing' | 'empty' | 'not-empty' | 'not-a-folder', entries: string[] }>}
 */
export async function inspectTarget(target) {
  try {
    const entries = (await readdir(target)).filter((name) => !IGNORED_ENTRIES.has(name)).sort();
    return { state: entries.length === 0 ? 'empty' : 'not-empty', entries };
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code === 'ENOENT') return { state: 'missing', entries: [] };
    if (code === 'ENOTDIR') return { state: 'not-a-folder', entries: [] };
    throw error;
  }
}

/**
 * The project files a template produces: the `package.json` name set to `name`. Every other
 * byte stays as the template has it.
 *
 * @param {import('./templates.js').TemplateFile[]} files
 * @param {{ name: string }} options
 * @returns {import('./templates.js').TemplateFile[]}
 */
export function projectFiles(files, { name }) {
  return files.map(({ path, data }) => {
    assertSafePath(path);
    if (path === 'package.json') {
      const manifest = JSON.parse(String(data));
      manifest.name = name;
      return { path, data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) };
    }
    return { path, data };
  });
}

/**
 * Refuses a template path that could leave the folder it is written into.
 *
 * @param {string} path
 */
export function assertSafePath(path) {
  const segments = path.split('/');
  if (path === '' || path.includes('\\') || path.includes('\0') || isAbsolute(path) || /^[a-z]:/i.test(path) || segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`refusing a template path outside the project: ${JSON.stringify(path)}`);
  }
}

/**
 * Writes the files below `target`, creating it when missing. Every file must resolve inside
 * `target` after symbolic links, and an existing symbolic link is never written through, so
 * nothing outside the folder changes even with `--force`.
 *
 * @param {string} target Absolute path.
 * @param {import('./templates.js').TemplateFile[]} files
 */
export async function writeProject(target, files) {
  await mkdir(target, { recursive: true });
  const root = await realpath(target);
  for (const { path, data } of files) {
    assertSafePath(path);
    const destination = resolve(target, ...path.split('/'));
    const parent = dirname(destination);
    await mkdir(parent, { recursive: true });
    if (!inside(root, await realpath(parent))) {
      throw new Error(`refusing to write ${path}: its folder leads outside ${target}`);
    }
    const existing = await lstat(destination).catch(() => null);
    if (existing && !existing.isFile()) {
      throw new Error(`refusing to write ${path}: something other than a file is there`);
    }
    await writeFile(destination, data);
  }
}

/**
 * Whether `path` really lies in `folder` (or is it), after symbolic links. A path that does not
 * exist yet is placed through its nearest existing parent.
 *
 * @param {string} folder An existing folder.
 * @param {string} path Absolute.
 * @returns {Promise<boolean>}
 */
export async function insideFolder(folder, path) {
  return inside(await realpath(folder), await realLocation(path));
}

/**
 * The real path of `path`, or of its nearest existing parent with the missing rest appended.
 *
 * @param {string} path Absolute.
 * @returns {Promise<string>}
 */
async function realLocation(path) {
  /** @type {string[]} */
  const missing = [];
  let current = resolve(path);
  for (;;) {
    try {
      return join(await realpath(current), ...missing);
    } catch (error) {
      const parent = dirname(current);
      const code = /** @type {NodeJS.ErrnoException} */ (error).code;
      if ((code !== 'ENOENT' && code !== 'ENOTDIR') || parent === current) throw error;
      missing.unshift(basename(current));
      current = parent;
    }
  }
}

/**
 * @param {string} root
 * @param {string} path
 */
function inside(root, path) {
  const rest = relative(root, path);
  return rest === '' || (!rest.startsWith(`..${sep}`) && rest !== '..' && !isAbsolute(rest));
}
