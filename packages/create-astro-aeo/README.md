# create-astro-aeo

Start a new Astro project with [Astro-AEO](https://github.com/ZAAI-com/Astro-AEO) already set up,
from one of its example recipes.

```bash
npm create astro-aeo@latest
```

The same with the other package managers:

```bash
pnpm create astro-aeo
yarn create astro-aeo
bun create astro-aeo
```

It asks three questions: the folder for the project, the template, and whether to install the
dependencies now. Each question has an option, so a script can answer all of them and never wait
for input:

```bash
npm create astro-aeo@latest my-site -- --template blog --install
pnpm create astro-aeo my-docs --template starlight --yes
```

npm passes options to the starter only after `--`; pnpm, yarn and bun pass them directly.

Scaffolding works offline: every template is bundled in the package. Only installing the
dependencies uses the network, and only when you ask for it.

## Templates

Every template is one of the projects in the repository's [`recipes/`](../../recipes/README.md)
folder: a small, complete Astro site that builds on its own and passes `astro-aeo audit` with no
errors. Print them with `--list`:

```bash
npm create astro-aeo@latest -- --list
```

| Template | Shows |
| --- | --- |
| `marketing` (the default) | companions, `llms.txt`, robots policy, organization graph |
| `blog` | dated posts, `ArticleJsonLd`, `llms.txt` sections |
| `starlight` | the Starlight plugin and authored Markdown |
| `saas`, `commerce`, `local-business`, `i18n`, `ssr` | an app area kept out, product graphs, a local business, two languages, on-demand rendering |
| `emdash`, `emdash-blog`, `emdash-marketing`, `emdash-portfolio`, `emdash-starter`, `emdash-cloudflare` | sites managed in [EmDash](https://emdashcms.com/), one per EmDash template, a mix of them, and the mix on Cloudflare |

The EmDash templates keep their content in a database. The next steps the starter prints include
creating it (`npm run db:setup` loads the sample content), and each project's `README.md` explains
the rest. Every project's `README.md` says what it shows and which files to look at.

## Options

| Option | Effect |
| --- | --- |
| `[folder]` | Where to create the project. The folder's name, made a valid package name, becomes the `name` in `package.json`. |
| `--template <name>` | The template; only names from `--list` are accepted. |
| `--install`, `--no-install` | Install the dependencies after scaffolding, or not. |
| `-y`, `--yes` | Never prompt. The template defaults to `marketing`, and nothing is installed unless `--install` is given. |
| `--list` | Print the templates, one per line, and exit. |
| `--dry-run` | Print the files it would write and the command it would run, and write nothing. |
| `--force` | Scaffold into a folder that is not empty, overwriting files of the same name. |
| `-h`, `--help` | Print the usage and exit. |
| `-v`, `--version` | Print the version and exit. |

Questions appear only for what no option settles, and only in an interactive terminal. Without a
terminal (in CI, for example) the folder is required, the template defaults to `marketing`, and
nothing is installed unless `--install` is given.

## What it does

1. Refuses a folder that is not empty, unless `--force` is given. A folder holding only `.git`
   counts as empty.
2. Copies the template into the folder, and never writes outside it.
3. Sets the `name` in `package.json`. The rest of the template stays as it is, including its
   `astro-aeo` dependency, which is pinned to the release the starter came with.
4. With `--install` (or a yes to the question), runs `npm install`, `pnpm install`, `yarn install`
   or `bun install`, whichever package manager started it.
5. Prints the next steps for that package manager: install, build, and audit the build.

## Requirements

Node 22.22.1 or newer runs the starter. The templates use Astro 7.4, which needs Node 22.23.4 or
newer to build them.

## License

MIT
