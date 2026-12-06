// @ts-check
// Start an installed command through Node instead of its `node_modules/.bin` shim or a name
// looked up on PATH. Without a shell, Windows cannot run the `.cmd` shims a package manager
// writes there; the JavaScript entry behind them runs the same everywhere with
// `process.execPath`.
import { readFileSync } from 'node:fs';
import { join, win32 } from 'node:path';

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
