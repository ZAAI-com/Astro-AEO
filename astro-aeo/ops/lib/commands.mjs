// @ts-check
// Start an installed command through Node instead of its `node_modules/.bin` shim or a name
// looked up on PATH. Without a shell, Windows cannot run the `.cmd` shims a package manager
// writes there; the JavaScript entry behind them runs the same everywhere with
// `process.execPath`.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';

/**
 * Absolute path of a command's entry file in the package `name` as installed for the
 * project at `root`, for spawning it with `process.execPath`. A workspace member such as
 * an example has its own `node_modules`, so it runs the copies it declares.
 *
 * @param {string} root Project directory whose `node_modules` holds the package.
 * @param {string} name Package name.
 * @param {string} [command] Bin name, when the package has several. Defaults to `name`.
 * @returns {string}
 */
export function installedBin(root, name, command = name) {
  const directory = join(root, 'node_modules', name);
  const { bin } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  const target = typeof bin === 'string' ? bin : bin?.[command];
  if (typeof target !== 'string') throw new Error(`${name} in ${root} has no "${command}" bin.`);
  return join(directory, target);
}

/**
 * The command and arguments that run pnpm: the pnpm that started this script (its
 * JavaScript entry in `npm_execpath`, run with `process.execPath`) when there is one, else
 * `pnpm` from PATH as before. A standalone pnpm binary, or a script started without pnpm
 * or by npm, keeps the PATH lookup.
 *
 * @param {string[]} args Arguments for pnpm.
 * @param {NodeJS.ProcessEnv} [env] Defaults to `process.env`.
 * @returns {[string, string[]]}
 */
export function pnpmCommand(args, env = process.env) {
  const entry = env.npm_execpath;
  // win32.basename splits on both separators, so the check reads the same on every platform.
  if (entry && /^pnpm(?:\.[cm]?js)?$/.test(win32.basename(entry)) && /\.[cm]?js$/.test(entry)) return [process.execPath, [entry, ...args]];
  return ['pnpm', args];
}

/**
 * The command and arguments that run npm: the npm bundled with the running Node (its
 * JavaScript entry `npm-cli.js`, run with `process.execPath`) when the `npm` that PATH finds
 * first is that same npm, else `npm` from PATH as before. The bundled entry is looked for in
 * `<node dir>/node_modules/npm` (Windows) and `<node dir>/../lib/node_modules/npm` (macOS and
 * Linux). On Windows each PATH folder is searched for `npm.com`, `npm.exe`, `npm.bat` and `npm.cmd`
 * in that order, as a shell would. PATH's first `npm` counts as the same when it is `npm.cmd` beside
 * `node.exe` on Windows, or a link to that entry on macOS and Linux, so a version manager or
 * Homebrew's layout keeps the PATH lookup. Windows has no link case: `npm.cmd` is a batch script,
 * so a link from it to `npm-cli.js` would not run as npm.
 *
 * @param {string[]} args Arguments for npm.
 * @param {{ env?: NodeJS.ProcessEnv, execPath?: string, platform?: NodeJS.Platform }} [context] Defaults to the running process.
 * @returns {[string, string[]]}
 */
export function npmCommand(args, { env = process.env, execPath = process.execPath, platform = process.platform } = {}) {
  const windows = platform === 'win32';
  const nodeDirectory = dirname(execPath);
  const entry = [join(nodeDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(nodeDirectory, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((candidate) => existsSync(candidate));
  if (!entry) return ['npm', args];
  const names = windows ? ['npm.com', 'npm.exe', 'npm.bat', 'npm.cmd'] : ['npm'];
  const onPath = (env.PATH ?? env.Path ?? '')
    .split(windows ? ';' : ':')
    .filter(Boolean)
    .flatMap((directory) => names.map((name) => join(directory, name)))
    .find((candidate) => existsSync(candidate));
  if (!onPath) return ['npm', args];
  const real = /** @param {string} path */ (path) => {
    const resolved = realpathSync(path);
    return windows ? resolved.toLowerCase() : resolved;
  };
  // An npm.exe or another shim that PATH finds first is not the bundled npm, even beside node.exe.
  const same = windows ? win32.basename(onPath).toLowerCase() === 'npm.cmd' && real(dirname(onPath)) === real(nodeDirectory) : real(onPath) === real(entry);
  return same ? [execPath, [entry, ...args]] : ['npm', args];
}
