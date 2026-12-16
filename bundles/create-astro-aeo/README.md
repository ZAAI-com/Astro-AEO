# create-astro-aeo

A repository tool that starts a new Astro project with [Astro-AEO](../../README.md) already set
up, from one of the example projects in [`examples/`](../../examples/README.md). It is private and
never published: it runs from a clone of the repository, where it reads the examples. Without a
clone, copy an example folder instead (the repository [README](../../README.md#examples)
explains how).

From the root of a clone, after `pnpm install`:

```bash
pnpm run create -- ../my-site --template blog
```

or, without pnpm's script runner:

```bash
node bundles/create-astro-aeo/src/create-astro-aeo.js ../my-site --template blog
```

A relative folder is taken from the repository root, so `../my-site` puts the project next to the
clone. A folder inside the clone is refused. Without options it asks three questions: the folder for the project, the template, and
whether to install the dependencies now. Each question has an option, so a script can answer all
of them and never wait for input:

```bash
pnpm run create -- ../my-docs --template starlight --yes
```

Scaffolding works offline. Only installing the dependencies uses the network, and only when you
ask for it.

## Templates

Every template is one of the projects in [`examples/`](../../examples/README.md): a small, complete
Astro site that builds on its own, and that every release builds and audits. Print them with
`--list`:

```bash
pnpm run create -- --list
```

An example is a folder of `examples/` whose `package.json` git tracks and the checkout has: a new
example shows up once it is added to git, and a folder git does not track (the `node_modules` and
`dist` that an example removed on another branch leaves behind, say) is ignored.

| Template | Shows |
| --- | --- |
| `marketing` (the default) | companions, `llms.txt`, robots policy, organization graph |
| `blog` | dated posts, `ArticleJsonLd`, `llms.txt` sections |
| `starlight` | the Starlight plugin and authored Markdown |
| `saas`, `commerce`, `local-business`, `i18n`, `ssr` | an app area kept out, product graphs, a local business, two languages, on-demand rendering |
| `emdash`, `emdash-blog`, `emdash-marketing`, `emdash-portfolio`, `emdash-starter`, `emdash-cloudflare` | sites managed in [EmDash](https://emdashcms.com/), one per EmDash template, a mix of them, and the mix on Cloudflare |

The EmDash templates keep their content in a database. The next steps the tool prints include
creating it (`npm run db:setup` loads the sample content), and each project's `README.md` explains
the rest. Every project's `README.md` says what it shows and which files to look at.

## Options

| Option | Effect |
| --- | --- |
| `[folder]` | Where to create the project, outside the clone. The folder's name, made a valid package name, becomes the `name` in `package.json`. |
| `--template <name>` | The template; only names from `--list` are accepted. |
| `--install`, `--no-install` | Install the dependencies after scaffolding, or not. |
| `-y`, `--yes` | Never prompt. The template defaults to `marketing`, and nothing is installed unless `--install` is given. |
| `--list` | Print the templates, one per line, and exit. |
| `--dry-run` | Print the files it would write and the command it would run, and write nothing. |
| `--force` | Scaffold into a folder that is not empty, overwriting files of the same name. |
| `-h`, `--help` | Print the usage and exit. |
| `-v`, `--version` | Print the `astro-aeo` version that new projects pin (as `^<version>`), the one in `astro-aeo/package.json`, and exit. The tool has no version of its own. |

Questions appear only for what no option settles, and only in an interactive terminal. Without a
terminal (in CI, for example) the folder is required, the template defaults to `marketing`, and
nothing is installed unless `--install` is given.

## What it does

1. Refuses a folder inside the clone (the repository root or anywhere below it, also through a
   symbolic link), even with `--force` or `--dry-run`: the project would be an untracked folder
   there, and installing in it would resolve the clone's workspace instead of the project. It
   also refuses a folder that is not empty, unless `--force` is given. A folder holding only
   `.git` counts as empty.
2. Copies the files git tracks in the example into the folder, its `.gitignore` included (never
   `node_modules`, `dist` or other build output), and never writes outside it: every file is
   checked before the first is written, so a refusal (a symbolic link in the folder that leads
   outside it, say) leaves the folder as it was. Each file is opened without following a link at
   its own name (except on Windows, which lacks that open flag) and must be a file no other name
   links to. After the open, the starter writes only when that name still holds the opened file,
   which on Windows refuses a link planted there before anything is written through it. The
   containment is checked, not atomic against a concurrent writer: Node cannot open a file relative
   to a checked folder, so another process that swaps a folder for a link while the starter runs
   could still redirect a write (and, on Windows, a link to a missing file planted at a file's name
   could still leave an empty file where it leads).
3. Sets the `name` in `package.json` and pins its `astro-aeo` dependency to
   `^<version in astro-aeo/package.json>`. Relative Markdown links that leave the example (to a sibling
   example, say) become GitHub URLs, because the copy has no siblings. The rest of the example stays
   as it is.
4. With `--install` (or a yes to the question), runs `npm install`, `pnpm install`, `yarn install`
   or `bun install`, whichever package manager started it: `pnpm run create` installs with pnpm,
   and `node` on its own with npm.
5. Prints the next steps for that package manager: install, build, and audit the build.

## Working on it

It has zero runtime dependencies (only Node built-ins) and no build step. Its tests sit beside its
code in `src/` and use `node:test`; from the repository root:

```bash
pnpm run test:starter      # node --test "src/**/*.test.js"
pnpm run typecheck:starter # tsc --noEmit -p src
```

[The starter tool](../../astro-aeo/testing/README.md#the-starter-tool) says what the suite covers, and the
full release gate scaffolds `blog` and `starlight` with it, installs them with the packed
`astro-aeo`, builds and audits them.

## Requirements

Node 22.22.1 or newer runs the tool. The templates use Astro 7.4, which needs Node 22.23.4 or newer
to build them.

<!-- generated:numbers -->

## Numbers and proof

- **Templates:** 14, one per example project.
- **Runtime dependencies:** 0.
- **Needs:** Node 22.22.1 or newer.

<!-- /generated:numbers -->
