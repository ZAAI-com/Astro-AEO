// @ts-check
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { basename, relative, resolve, sep } from 'node:path';
import { DEFAULT_FOLDER, DEFAULT_TEMPLATE, USAGE, UsageError, parseOptions } from './args.js';
import { detectPackageManager, installCommand, runScript } from './package-manager.js';
import { insideFolder, inspectTarget, projectFiles, sanitizePackageName, writeProject } from './scaffold.js';
import { findRepository, openTemplates } from './templates.js';

/**
 * Everything the CLI touches outside its own modules, so a test can run it in-process.
 *
 * @typedef {object} Io
 * @property {string} cwd
 * @property {NodeJS.ProcessEnv} env
 * @property {NodeJS.ReadableStream & { isTTY?: boolean }} stdin
 * @property {NodeJS.WritableStream} stdout
 * @property {NodeJS.WritableStream} stderr
 * @property {string} packageRoot The folder holding this package's `package.json`.
 */

/**
 * Runs the CLI and returns its exit code: 0 on success, 1 on any error.
 *
 * @param {string[]} argv The arguments after the script name.
 * @param {Io} io
 * @returns {Promise<number>}
 */
export async function run(argv, io) {
  /** @param {string} text */
  const say = (text) => io.stdout.write(`${text}\n`);
  /** @type {Prompter | null} */
  let prompter = null;
  try {
    const options = parseOptions(argv);
    if (options.help) {
      io.stdout.write(USAGE);
      return 0;
    }
    if (options.version) {
      // The tool is never released on its own, so its version is the astro-aeo it pins.
      say((await findRepository(io.packageRoot)).astroAeoVersion);
      return 0;
    }

    const source = await openTemplates(io.packageRoot);
    const names = source.entries.map((entry) => entry.name);
    if (options.list) {
      const width = Math.max(...names.map((name) => name.length));
      for (const entry of source.entries) say(`${entry.name.padEnd(width)}  ${entry.description}`);
      return 0;
    }
    if (options.template !== undefined && !names.includes(options.template)) {
      throw new UsageError(`unknown template ${JSON.stringify(options.template)}; choose one of: ${names.join(', ')}`);
    }

    const interactive = !options.yes && io.stdin.isTTY === true;
    if (interactive) prompter = createPrompter(io);
    const manager = detectPackageManager(io.env.npm_config_user_agent);

    const folder = options.target ?? (prompter ? await prompter.text('Where should the new project go?', DEFAULT_FOLDER) : undefined);
    if (folder === undefined) {
      throw new UsageError('missing the project folder; pass it first, for example: pnpm run create -- ../my-site');
    }
    const target = resolve(io.cwd, folder);
    // Relative to where the user is, unless that climbs out of it: then the absolute path.
    const below = relative(io.cwd, target);
    const shown = below === '' ? '.' : below.split(sep)[0] === '..' ? target : below;
    // A project inside the clone would be an untracked folder there, and installing in it would
    // resolve the clone's workspace instead of the project.
    if (await insideFolder(source.repository.root, target)) {
      throw new Error(`${shown} is inside the Astro-AEO repository; choose a folder outside it, for example ../my-site`);
    }
    const found = await inspectTarget(target);
    if (found.state === 'not-a-folder') throw new Error(`${shown} exists and is not a folder`);
    if (found.state === 'not-empty' && !options.force) {
      throw new Error(`${shown} is not empty (${found.entries.slice(0, 3).join(', ')}${found.entries.length > 3 ? ', ...' : ''}); choose another folder or pass --force`);
    }

    const template = options.template ?? (prompter ? await prompter.choose('Which template?', source.entries) : DEFAULT_TEMPLATE);
    const install = options.install ?? (prompter ? await prompter.confirm(`Install dependencies with ${manager}?`, true) : false);
    prompter?.close();
    prompter = null;

    const entry = source.entries.find((candidate) => candidate.name === template);
    if (!entry) throw new UsageError(`unknown template ${JSON.stringify(template)}`);
    const name = sanitizePackageName(basename(target));
    const files = projectFiles(await source.files(template), { name });
    const command = installCommand(manager);

    if (options.dryRun) {
      say(`Dry run: would create ${shown} (package "${name}") from the ${template} template:`);
      for (const file of files) say(`  ${file.path}`);
      say(install ? `Then would run: ${command.command} ${command.args.join(' ')}` : 'Would not install dependencies.');
      say('Nothing was written.');
      return 0;
    }

    await writeProject(target, files);
    say(`Created ${shown} (package "${name}") from the ${template} template: ${files.length} files.`);

    let installed = false;
    if (install) {
      say(`\nInstalling dependencies with ${manager}...`);
      const status = await runInstall(command, target);
      if (status !== 0) {
        io.stderr.write(`create-astro-aeo: ${manager} install failed (${status}); the project is in ${shown}, run it again there\n`);
        return 1;
      }
      installed = true;
    }

    const manifest = JSON.parse(String(files.find((file) => file.path === 'package.json')?.data));
    say('');
    say(nextSteps({ shown, manager, installed, entry, scripts: manifest.scripts ?? {} }));
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr.write(`create-astro-aeo: ${message}\n`);
    if (error instanceof UsageError) io.stderr.write('Pass --help for usage.\n');
    return 1;
  } finally {
    prompter?.close();
  }
}

/**
 * The commands a user runs next, for the package manager that started this CLI.
 *
 * @param {{
 *   shown: string,
 *   manager: import('./package-manager.js').PackageManager,
 *   installed: boolean,
 *   entry: import('./templates.js').TemplateEntry,
 *   scripts: Record<string, string>,
 * }} input
 * @returns {string}
 */
export function nextSteps({ shown, manager, installed, entry, scripts }) {
  /** @type {Array<[string, string]>} */
  const steps = [];
  if (shown !== '.') steps.push([`cd ${shown.includes(' ') ? JSON.stringify(shown) : shown}`, '']);
  if (!installed) steps.push([`${manager} install`, '']);
  if (entry.database && scripts['db:setup']) {
    steps.push([runScript(manager, 'db:setup'), 'create the EmDash database from seed/seed.json (once)']);
  }
  if (scripts.dev) steps.push([runScript(manager, 'dev'), 'start the development server']);
  if (scripts.build) steps.push([runScript(manager, 'build'), 'build the site']);
  if (scripts.audit) steps.push([runScript(manager, 'audit'), 'audit the build with astro-aeo']);
  const width = Math.max(...steps.map(([command]) => command.length));
  const lines = steps.map(([command, why]) => (why ? `  ${command.padEnd(width)}  # ${why}` : `  ${command}`));
  if (entry.database && !scripts['db:setup']) {
    lines.push('', 'This project keeps its content in an EmDash database. README.md ("Run it locally")', 'shows how to create it and load the sample content.');
  }
  return ['Next steps:', ...lines, '', 'README.md in the project explains what it shows.'].join('\n');
}

/**
 * @param {{ command: string, args: string[], shell: boolean }} command
 * @param {string} cwd
 * @returns {Promise<number | string>} The exit code, or a description of why it did not run.
 */
function runInstall(command, cwd) {
  return new Promise((done) => {
    const child = spawn(command.command, command.args, {
      cwd,
      stdio: 'inherit',
      shell: command.shell,
    });
    child.once('error', (error) => done(error.message));
    child.once('close', (code, signal) => done(code ?? `signal ${signal}`));
  });
}

/**
 * @typedef {object} Prompter
 * @property {(question: string, fallback: string) => Promise<string>} text
 * @property {(question: string, entries: import('./templates.js').TemplateEntry[]) => Promise<string>} choose
 * @property {(question: string, fallback: boolean) => Promise<boolean>} confirm
 * @property {() => void} close
 */

/**
 * Questions on the terminal. Only created when stdin is a TTY and `--yes` is not given.
 *
 * @param {Io} io
 * @returns {Prompter}
 */
function createPrompter(io) {
  const lines = createInterface({ input: io.stdin, output: io.stdout });
  /** @type {Promise<never>} */
  const closed = new Promise((_resolve, reject) => {
    lines.once('close', () => reject(new Error('input ended before every question was answered')));
  });
  closed.catch(() => {});
  /** @param {string} question */
  const ask = async (question) => (await Promise.race([lines.question(question), closed])).trim();
  return {
    async text(question, fallback) {
      return (await ask(`${question} (${fallback}) `)) || fallback;
    },
    async choose(question, entries) {
      const width = Math.max(...entries.map((entry) => entry.name.length));
      io.stdout.write(`${question}\n`);
      entries.forEach((entry, index) => {
        const number = String(index + 1).padStart(String(entries.length).length);
        io.stdout.write(`  ${number}. ${entry.name.padEnd(width)}  ${entry.description}\n`);
      });
      for (;;) {
        const answer = (await ask(`Number or name (${DEFAULT_TEMPLATE}) `)) || DEFAULT_TEMPLATE;
        const byNumber = /^\d+$/.test(answer) ? entries[Number(answer) - 1] : undefined;
        const chosen = byNumber ?? entries.find((entry) => entry.name === answer);
        if (chosen) return chosen.name;
        io.stdout.write(`There is no template ${JSON.stringify(answer)}.\n`);
      }
    },
    async confirm(question, fallback) {
      for (;;) {
        const answer = (await ask(`${question} (${fallback ? 'Y/n' : 'y/N'}) `)).toLowerCase();
        if (answer === '') return fallback;
        if (answer === 'y' || answer === 'yes') return true;
        if (answer === 'n' || answer === 'no') return false;
      }
    },
    close() {
      lines.close();
    },
  };
}
