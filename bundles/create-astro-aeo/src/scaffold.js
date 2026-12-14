// @ts-check
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, stat } from 'node:fs/promises';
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
 * Writes the files below `target`, creating it when missing. Every file is checked against the
 * folder as it is before the first is written (the list comes from git, so no file is another
 * file's folder): the nearest folder on its way that exists must be a folder inside `target`
 * after symbolic links, and anything but a file at its place (a symbolic link included), or a
 * file that is also linked from elsewhere (a hard link), is never written through. So a refusal
 * leaves the folder as it was, and nothing outside it changes even with `--force`. Each file is
 * then written through `writeFileAt`, whose open does not follow a link at the file's own name
 * where the platform has `O_NOFOLLOW`, and which writes only when that name still holds the file
 * it opened (the guard on Windows, which lacks the flag).
 *
 * The containment is checked, not atomic against a concurrent writer: Node has no `openat`, so a
 * process that replaces a folder on the way with a symbolic link between the last check and the
 * open can still redirect a write, and on Windows one that plants a link to a missing file at the
 * file's own name there can still leave an empty file where the link leads. Such a process can
 * already write in the target folder.
 *
 * @param {string} target Absolute path.
 * @param {import('./templates.js').TemplateFile[]} files
 */
export async function writeProject(target, files) {
  for (const { path } of files) assertSafePath(path);
  await mkdir(target, { recursive: true });
  const root = await realpath(target);
  /** @type {{ path: string, destination: string, data: Buffer }[]} */
  const checked = [];
  for (const { path, data } of files) {
    const destination = resolve(target, ...path.split('/'));
    const existing = await nearestEntry(dirname(destination));
    const folder = await realpath(existing).catch(() => null);
    if (folder !== null && !inside(root, folder)) {
      throw new Error(`refusing to write ${path}: its folder leads outside ${target}`);
    }
    if (folder === null || !(await stat(folder)).isDirectory()) {
      throw new Error(`refusing to write ${path}: ${relative(target, existing).split(sep).join('/')} is not a folder`);
    }
    await assertFileOrMissing(path, destination);
    checked.push({ path, destination, data });
  }
  for (const { path, destination, data } of checked) {
    const parent = dirname(destination);
    await mkdir(parent, { recursive: true });
    // Checked again here and below, in case the folder changed since the check above.
    if (!inside(root, await realpath(parent))) {
      throw new Error(`refusing to write ${path}: its folder leads outside ${target}`);
    }
    await assertFileOrMissing(path, destination);
    await writeFileAt(path, destination, data);
  }
}

/**
 * Writes `data` to `destination` through one handle. The open creates a missing file and does
 * not follow a symbolic link at `destination` itself (`O_NOFOLLOW`), and the handle must be a
 * regular file that no other name links to before it is truncated and written, so a link planted
 * after `assertFileOrMissing` is refused and the file it leads to is untouched. Windows lacks
 * `O_NOFOLLOW` and Node offers no other open that refuses a link there, so on Windows the open
 * follows such a link; `assertSameFile` then refuses it before anything is written, because the
 * name holds the link and not the opened file. A link there to a missing file still makes the open
 * create that file, empty.
 * The truncation waits for that check, unlike `O_TRUNC`, so a refused hard link keeps its content.
 * The open never blocks (`O_NONBLOCK`, where the platform has it): a named pipe with no
 * reader fails it at once (`ENXIO`) instead of blocking until one appears, and one with a reader is
 * refused by the check. A regular file ignores the flag.
 *
 * @param {string} path Template-relative, for the message.
 * @param {string} destination Absolute.
 * @param {Buffer} data
 */
export async function writeFileAt(path, destination, data) {
  const flags = constants.O_WRONLY | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(destination, flags, 0o666).catch((error) => {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code === 'ELOOP' || code === 'EISDIR' || code === 'ENXIO') throw new Error(`refusing to write ${path}: something other than a file is there`);
    throw error;
  });
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile()) throw new Error(`refusing to write ${path}: something other than a file is there`);
    if (opened.nlink !== 1n) throw new Error(`refusing to write ${path}: the file there is also linked from elsewhere`);
    await assertSameFile(path, destination, opened);
    await handle.truncate(0);
    await handle.writeFile(data);
  } finally {
    await handle.close();
  }
}

/**
 * Refuses to write `path` unless `destination` still names the file that `opened` describes: a
 * regular file there (not a link to it) with the same device and file ID. Read as bigints, because
 * Windows file IDs can exceed what a number holds exactly. It catches a link planted at the name
 * between `assertFileOrMissing` and an open that follows links (Windows), and a file swapped in
 * after the open.
 *
 * @param {string} path Template-relative, for the message.
 * @param {string} destination Absolute.
 * @param {import('node:fs').BigIntStats} opened The open handle's `stat({ bigint: true })`.
 */
export async function assertSameFile(path, destination, opened) {
  const named = await lstat(destination, { bigint: true }).catch(() => null);
  if (!named || !named.isFile()) throw new Error(`refusing to write ${path}: something other than a file is there`);
  if (named.dev !== opened.dev || named.ino !== opened.ino) throw new Error(`refusing to write ${path}: the file there changed while it was opened`);
}

/**
 * Refuses to write `path` when something other than a file is at `destination`, or a file that
 * another name also links to (writing it would change that file too).
 *
 * @param {string} path Template-relative, for the message.
 * @param {string} destination Absolute.
 */
async function assertFileOrMissing(path, destination) {
  const existing = await lstat(destination).catch((error) => {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  });
  if (existing && !existing.isFile()) {
    throw new Error(`refusing to write ${path}: something other than a file is there`);
  }
  if (existing && existing.nlink > 1) {
    throw new Error(`refusing to write ${path}: the file there is also linked from elsewhere`);
  }
}

/**
 * `path` itself when something is there (a symbolic link counts, even one that leads nowhere),
 * otherwise its nearest parent that is.
 *
 * @param {string} path Absolute.
 * @returns {Promise<string>}
 */
async function nearestEntry(path) {
  let current = path;
  for (;;) {
    try {
      await lstat(current);
      return current;
    } catch (error) {
      const parent = dirname(current);
      const code = /** @type {NodeJS.ErrnoException} */ (error).code;
      if ((code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'ELOOP') || parent === current) throw error;
      current = parent;
    }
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
