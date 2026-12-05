// @ts-check
import { parseArgs } from 'node:util';

/** The template `--yes` and a non-interactive run use when `--template` is not given. */
export const DEFAULT_TEMPLATE = 'marketing';

/** The folder the interactive prompt suggests. */
export const DEFAULT_FOLDER = 'astro-aeo-site';

export const USAGE = `Usage:
  pnpm run create -- [folder] [options]
  node bundles/create-astro-aeo/src/create-astro-aeo.js [folder] [options]

Creates a new Astro project with Astro-AEO from one of the examples in examples/.
Run it from the root of a clone of the Astro-AEO repository: a relative folder is
taken from there, so ../my-site puts the project next to the clone. A folder
inside the clone is refused. Scaffolding works offline; only installing
dependencies uses the network.

Options:
  --template <name>  The example to start from (see --list). Default: ${DEFAULT_TEMPLATE}
  --install          Install dependencies after scaffolding
  --no-install       Do not install dependencies
  -y, --yes          Never prompt: use ${DEFAULT_TEMPLATE} unless --template is given, and
                     install only with --install
  --list             Print the templates, one per line, and exit
  --dry-run          Print what would be written and run, and write nothing
  --force            Scaffold into a folder that is not empty, overwriting files
  -h, --help         Print this help and exit
  -v, --version      Print the astro-aeo version new projects pin (^<version>), and exit

Prompts appear only for what no option settles, and only in an interactive terminal.
Without one, the folder is required, the template defaults to ${DEFAULT_TEMPLATE} and
nothing is installed unless --install is given.
`;

/**
 * Parsed command-line options. `undefined` means the option was not given.
 *
 * @typedef {object} Options
 * @property {string | undefined} target
 * @property {string | undefined} template
 * @property {boolean | undefined} install
 * @property {boolean} yes
 * @property {boolean} list
 * @property {boolean} dryRun
 * @property {boolean} force
 * @property {boolean} help
 * @property {boolean} version
 */

/** A command line this CLI cannot act on. */
export class UsageError extends Error {}

/**
 * @param {string[]} argv The arguments after the script name. A leading `--` is skipped:
 *   `pnpm run create -- my-site` passes it on, and no folder is named `--`.
 * @returns {Options}
 */
export function parseOptions(argv) {
  /** @type {ReturnType<typeof parse>} */
  let parsed;
  try {
    parsed = parse(argv[0] === '--' ? argv.slice(1) : argv);
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) {
    throw new UsageError(`expected at most one folder, got ${positionals.length}`);
  }
  if (values.install && values['no-install']) {
    throw new UsageError('--install and --no-install contradict each other');
  }
  const target = positionals[0];
  if (target !== undefined && target.trim() === '') {
    throw new UsageError('the folder name is empty');
  }
  if (values.template !== undefined && values.template.trim() === '') {
    throw new UsageError('--template needs a template name (see --list)');
  }
  return {
    target,
    template: values.template,
    install: values.install ? true : values['no-install'] ? false : undefined,
    yes: values.yes ?? false,
    list: values.list ?? false,
    dryRun: values['dry-run'] ?? false,
    force: values.force ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  };
}

/** @param {string[]} argv */
function parse(argv) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      template: { type: 'string' },
      install: { type: 'boolean' },
      'no-install': { type: 'boolean' },
      yes: { type: 'boolean', short: 'y' },
      list: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
}
