// @ts-check
// The package manager that started this CLI, for the install step and the next steps.
// A package manager running a script sets `npm_config_user_agent`, which starts with the
// manager's name, for example `pnpm/11.17.0 npm/? node/v24.15.0 darwin arm64` for
// `pnpm run create`. Started with `node` directly, the CLI has no agent and assumes npm.

/** @typedef {'npm' | 'pnpm' | 'yarn' | 'bun'} PackageManager */

/** @type {ReadonlyArray<PackageManager>} */
export const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];

/**
 * @param {string | undefined} userAgent The value of `npm_config_user_agent`.
 * @returns {PackageManager} `npm` when the agent is missing or unknown.
 */
export function detectPackageManager(userAgent) {
  const name = /^([a-z]+)\//.exec(userAgent ?? '')?.[1];
  return PACKAGE_MANAGERS.find((manager) => manager === name) ?? 'npm';
}

/**
 * The install command as a program and an argument array, never a shell string.
 *
 * Windows starts `npm`, `pnpm` and `yarn` through `.cmd` shims, which Node can only run
 * through a shell. The command there is still these fixed words: no user input (the folder
 * is the working directory, not an argument) ever reaches the shell.
 *
 * @param {PackageManager} manager
 * @param {NodeJS.Platform} [platform]
 * @returns {{ command: string, args: string[], shell: boolean }}
 */
export function installCommand(manager, platform = process.platform) {
  return { command: manager, args: ['install'], shell: platform === 'win32' && manager !== 'bun' };
}

/**
 * How a user runs a package script with this manager.
 *
 * @param {PackageManager} manager
 * @param {string} script
 * @returns {string}
 */
export function runScript(manager, script) {
  return manager === 'yarn' ? `yarn ${script}` : `${manager} run ${script}`;
}
