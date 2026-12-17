# Tests

How to run, write and place tests in this repository, and what continuous integration (CI) runs.
Every test sits beside the code it covers, as `*.test.js` under `src/`, `release/`,
`benchmarks/`, `testing/` and `ops/`, except the two tests of the example projects, which sit in
`examples/` at the repository root. This folder, `testing/`, holds the Vitest config, the pieces
tests share, the repository checks and this guide; the fixtures the tests use sit in `fixtures/` at
the package top.
The package is authored as plain ESM JavaScript with JSDoc types and hand-written declaration files
(`src/entries/index.d.ts` and the other public `.d.ts` files), so it needs no build step. Tests
therefore run against the working tree as it would ship. For the module layout see the
[source map](../src/README.md); for the release gate see the
[release guide](../release/README.md).

The package lives in `astro-aeo/` at the root of a pnpm workspace. Paths on this page that start
with `src/`, `schema/`, `fixtures/`, `release/`, `benchmarks/`, `testing/` or `ops/` are relative
to it; the shared `kit/config/` bases sit at the repository root like `examples/`. Run the commands
below from the repository root: each delegates to the package with `pnpm --filter astro-aeo run <script>`. They
also work inside `astro-aeo/`, except the Biome and Changesets commands, which exist
only at the root.

Working on this repo with an AI agent? See [`.claude/CLAUDE.md`](../../.claude/CLAUDE.md) for
the rules that span features. Notable changes are tracked in
[`astro-aeo/CHANGELOG.md`](../CHANGELOG.md).

## Quick start

Contributors need pnpm 12 (`packageManager` pins `pnpm@12.29.0`) and Node 22.23.4 or newer, the
floor of the locked Astro 7.5 development dependency. CI installs the Node version pinned in
`kit/config/.tool-versions` (`nodejs 24.24.0`). The published package itself runs on Node 22.22.1
or newer.

```bash
pnpm install
pnpm test              # colocated unit + CLI + build e2e tests (Vitest)
pnpm run test:watch    # Vitest in watch mode
pnpm run test:dev      # dev-server e2e (spawns astro dev)
pnpm run typecheck     # tsc --noEmit against JSDoc types
pnpm run test:types    # public declarations on the TypeScript 5.5 floor
pnpm run test:types:js # the same declarations from a checked JavaScript consumer
pnpm run demo:dev      # run the demo site in fixtures/sites/demo
pnpm run demo:build    # build the demo site
pnpm run demo:validate # run the validator CLI on the demo build
pnpm run test:ssr      # adapter e2e (builds and boots @astrojs/node)
pnpm run test:trailing # always/never/ignore under a base path on the Node adapter
pnpm run test:adapters # build six adapters; request-test Node, workerd, Deno, and Bun
pnpm run release:check # schema, compatibility, tarball, adapters, and benchmarks
pnpm run test:starter      # the starter tool's node:test suite (see below)
pnpm run typecheck:starter # the starter tool's JSDoc types
pnpm run test:docs-site      # the docs site's node:test suite (see below)
pnpm run typecheck:docs-site # the docs site's JSDoc types
```

To run one file, pass its path (or part of it) as a filter. To run one test, add `-t`:

```bash
pnpm test src/content/page/content.test.js
pnpm test src/content/page/content.test.js -t "some test name"
pnpm run test:dev src/request/serving/middleware.dev.test.js
```

Before handing off a change, run checks proportional to it, then `pnpm run release:check -- --quick`
as a broad local gate (see [the release check](../release/README.md#the-release-check)).

## Naming and placement

| Name | Meaning |
| --- | --- |
| `*.test.js` | Runs in the project that collects its folder |
| `*.e2e.test.js` | A `unit` test that runs `astro build`, so the slow build suites stay recognizable |
| `*.dev.test.js` | Starts `astro dev`; collected only under `src/`, by the `dev` project |
| `*.ssr.test.js` | Builds and boots an adapter server; collected only under `src/`, by the `ssr` project |
| `*.adapters.test.js` | Builds the adapter fixtures or runs their request contract; collected only under `src/`, by the `adapters-build` and `adapters-runtime` projects, which list their files |
| `*.edge.test.js` | Runs the edge handler in workerd through Wrangler; collected only under `src/`, by the `edge` project |

- Tests are colocated next to the code they cover as `*.test.js`, under `src/`, `release/`,
  `benchmarks/`, `testing/` or `ops/`. The `src/` root and `src/entries/` hold no tests (the
  architecture guard's R9). Only the two tests of the examples sit elsewhere: in `examples/`.
- A default-configuration test that shells out to `astro build` is named `*.e2e.test.js`. It runs
  in `unit`, so CI's Node compatibility legs run it too.
- `*.dev.test.js`, `*.ssr.test.js`, `*.adapters.test.js` and `*.edge.test.js` must sit under `src/`:
  those projects include only `src/**`, and `unit` excludes all four suffixes everywhere. The two
  adapter projects name their files in `vitest.config.js`, so a new `*.adapters.test.js` is added
  there too.
- A test that builds a whole site to check the package as a whole sits in `src/engine/integration/`,
  the feature that runs the build. A check of the repository itself (layout, links, paths,
  workflows) goes in `testing/checks/`.
- Any test that spawns a build must own its fixture root. Vitest runs `unit` files in parallel,
  and two Astro builds cannot safely share an output folder. See
  [fixtures/README.md](../fixtures/README.md).
- Add or update tests with every behavior change.

## Folders

There is no `test/` folder: a test sits beside the code it covers. Where the code is not a feature
of `src/`, the test sits in the tool's folder.

| Folder | Holds |
| --- | --- |
| `src/<area>/<feature>/` | The tests of that feature, beside its code. A test that builds a whole site sits in the feature that runs the build, `src/engine/integration/`: `demo-site.e2e.test.js` (the demo site) and the 1.0 and 1.2 golden outputs, the 1.0 to 2.0 config compatibility and the 1.2 representations (see [Golden and compatibility suites](#golden-and-compatibility-suites)). The adapter suites sit in `src/request/serving/` (`adapter-build.adapters.test.js`, `adapter-runtime.adapters.test.js`, `static-cloudflare.adapters.test.js`) and the workerd suite in `src/request/edge/` (`cloudflare-workerd.edge.test.js`: the Cloudflare handler in front of a real static build) |
| `release/`, `benchmarks/`, `ops/` | The tests of the scripts beside them |
| `testing/` (this folder) | `vitest.config.js`, `paths.js`, the global setup `clear-processing-caches.js`, `adapter-helpers.js` (build an adapter fixture, start and stop its server, fetch with a host header), the two runners `check-runtime-version.mjs` and `test-node-server-compat.mjs`, and this guide |
| `testing/contracts/` | Expectation tables several suites share, so they cannot disagree: `hreflang-url.js`, `schema-components.js`, `tab-panels.js`. They are not tests. The Accept table is not here: it ships as `src/base/shared/http/accept-contract.js`, which the middleware, the edge handlers and the workerd suite all import and test against directly |
| `testing/checks/` | Repository checks: the architecture guard (`architecture.config.js`, `architecture.rules.js`, `architecture.test.js`), Markdown links, the path tripwire, the sort locale guard, the roots, the cache setup, the workflows and `action.yml`; and the example link and migration docs scripts |
| `examples/` (repository root) | Not in the package: the two tests of the examples sit beside the projects they build. `examples.test.js` builds and audits each example and compares each static build with its committed measurement (`benchmarks/results/examples-markdown.json`, which the READMEs quote); `emdash.test.js` builds the EmDash examples, seeds their databases and checks them on a running server |
| [`fixtures/`](../fixtures/README.md) | Not in this folder: it sits at the package top. Sites, frozen expected output, prebuilt build output, HTML samples, consumers, adapter projects |

## Paths

[`paths.js`](paths.js) exports what a test needs to find files:

| Export | Value |
| --- | --- |
| `PACKAGE_ROOT`, `REPO_ROOT` | The two roots, from [`ops/lib/paths.mjs`](../ops/lib/paths.mjs) |
| `FIXTURES` | `fixtures` |
| `fixture(...segments)` | A path inside it, for example `fixture('sites', 'demo')` |
| `ASTRO_BIN` | The Astro CLI entry, to spawn with `process.execPath` |
| `installedBin(root, name, command?)` | A package's CLI entry as installed for the project at `root`, for example an example's own Astro (from [`ops/lib/commands.mjs`](../ops/lib/commands.mjs), which the release scripts share) |
| `CLI_BIN` | The `astro-aeo` CLI entry, read from `package.json` `bin` |

Tests do not compute the repository root or a fixture path themselves (no per-file `REPO`
constant, no counting `..` from `import.meta.url`), so a file move changes one line here.

## Scripts and commands

Each script takes its roots from [`ops/lib/paths.mjs`](../ops/README.md#finding-the-roots). "release:check"
below means a step of [`release/release-check.mjs`](../release/release-check.mjs).

| Script | What it does | Called by |
| --- | --- | --- |
| `check-migration-docs.mjs` | Fails unless the README's "Migrating to 2.0" section names every removed 1.0 key in `LEGACY_MOVES` and its canonical path | release:check, quick and full |
| `check-example-links.mjs` | Fails unless every example (a folder under `examples/` whose `package.json` git tracks and the checkout has, the starter's rule) is a workspace member whose plain `astro-aeo` range resolves to this working tree (`astro-aeo/`) in `pnpm-lock.yaml` and in its `node_modules`, not to a registry copy | release:check, quick and full; `examples/examples.test.js` |
| `check-runtime-version.mjs` | `checkRuntimeVersion`: the installed Deno or Bun must equal its exact pin in the repository's `kit/config/.tool-versions` | Imported by `src/request/serving/adapter-runtime.adapters.test.js` |
| `test-node-server-compat.mjs` | Builds the Node adapter fixture and checks a real Node server under a base path, for one trailing-slash mode or all three (`--trailing-matrix`) | `pnpm run test:compat:node`; `pnpm run test:trailing` (release:check full); `X1-Node-Compat.yml` |

Run the commands from the repository root, where each script delegates to the package with
`pnpm --filter astro-aeo run <script>`, or inside `astro-aeo/`. The Biome and Changesets commands
exist only at the root, because they cover the whole repository.

| Command | Does |
| --- | --- |
| `pnpm test` | The `unit` Vitest project: colocated unit, CLI and build e2e tests, plus `testing/checks/` |
| `pnpm test path/to/file.test.js` | One file of the `unit` project |
| `pnpm run test:watch` | The `unit` project in watch mode |
| `pnpm run test:dev` | Dev-server e2e tests (`*.dev.test.js`, starts `astro dev`) |
| `pnpm run test:ssr` | Adapter e2e tests (`*.ssr.test.js`, builds and boots `@astrojs/node`) |
| `pnpm run test:adapters` | Builds the six adapter fixtures, then runs the request contract on Node, workerd, Deno and Bun |
| `pnpm run test:edge` | The Cloudflare edge handler in workerd |
| `pnpm run test:examples` | Builds and audits every project in `examples/` |
| `pnpm run test:trailing` | Trailing-slash matrix under a base path on the Node adapter |
| `pnpm run typecheck` | `tsc` over the source JSDoc (`src/tsconfig.json`) |
| `pnpm run test:types` | Public declarations on TypeScript 5.5 (`fixtures/consumers/types-consumer`) |
| `pnpm run test:types:js` | The same for a JavaScript consumer (`fixtures/consumers/js-consumer`) |
| `pnpm run test:starter` / `typecheck:starter` | The starter tool's `node:test` suite and its types (root only: they delegate to `create-astro-aeo`) |
| `pnpm run test:docs-site` / `typecheck:docs-site` | The docs site's `node:test` suite and its types (root only: they delegate to `astro-aeo-docs-site`) |
| `pnpm run docs:dev` / `docs:build` | Syncs the pages of the docs site, `bundles/docs-site/`, from the READMEs, then starts its dev server or builds it (root only) |
| `pnpm run create` | Runs the starter tool, `bundles/create-astro-aeo/`, to scaffold a project from an example: `pnpm run create -- ../my-site --template blog` (root only) |
| `pnpm run format` / `lint` / `check` | Biome over the whole repository (root only): format in place, report lint violations, and the check CI enforces (formatting, lint errors and warnings) |

## Vitest projects

One config, [`testing/vitest.config.js`](./vitest.config.js), defines seven
projects. Its global setup runs once per run, whichever projects are selected (see
[global setup](#global-setup)). The defaults are a 120-second test and hook timeout and an
exclusion of `fixtures/**`.

| Project | Script | Files | Needs |
| --- | --- | --- | --- |
| `unit` | `pnpm test` (or `pnpm test <file>` for one file), `test:watch` | `src/**/*.test.{js,ts}`, `ops/**`, `release/**`, `benchmarks/**` and `testing/**` (the same `*.test.{js,ts}`, which takes in `testing/checks/`), minus `*.dev.test.js`, `*.ssr.test.js`, `*.adapters.test.js` and `*.edge.test.js` | Node only: unit, CLI and build e2e tests and the repository checks. The `*.e2e.test.js` files spawn `astro build`. Files run in parallel. |
| `ssr` | `test:ssr` | `src/**/*.ssr.test.js` | Builds and boots an `@astrojs/node` server |
| `dev` | `test:dev` | `src/**/*.dev.test.js` | Spawns `astro dev`; one file at a time |
| `adapters-build` | `test:adapters:build` | `src/request/serving/adapter-build.adapters.test.js` | Builds the Node, Cloudflare, Deno, Vercel, Netlify and static Cloudflare fixtures; one file at a time, 180-second timeout |
| `adapters-runtime` | `test:adapters:runtime` | `src/request/serving/adapter-runtime.adapters.test.js`, plus `src/request/serving/static-cloudflare.adapters.test.js` when `cloudflare` is selected | The request contract on Node, workerd (through `astro preview`), Deno and Bun; one file at a time, 180-second timeout |
| `edge` | `test:edge` | `src/**/*.edge.test.js` | The Cloudflare edge handler in real workerd, through Wrangler; one file at a time, 180-second timeout |
| `examples` | `test:examples` | `../examples/*.test.js` (the repository's `examples/`, beside the package) | Builds and audits every project under `examples/`; the EmDash examples also seed a database and run a server; 300-second timeout |

Only `unit` runs in `pnpm test`; the others are opt-in because they build or boot real servers.
`pnpm run release:check` runs all of them (see
[the release guide](../release/README.md#the-release-check)). The examples are workspace
members: each is built with the Astro it installs, after `examples.test.js` checks that its
`astro-aeo` links this working tree (`testing/checks/check-example-links.mjs`).

Always run the projects through the package scripts, which pass `--config` and `--project` (from
the repository root or from `astro-aeo/`). With `projects` set, a bare `vitest run`
would run every project, the slow ones included, and Vitest does not discover a config outside its
working directory, so a caller that bypasses the scripts must pass both. Run it in the package
folder:

```bash
cd astro-aeo
pnpm exec vitest run --config testing/vitest.config.js --project unit src/page
```

`pnpm run test:adapters` runs `test:adapters:build` and then `test:adapters:runtime`. The build
half verifies provider artifacts even where a provider's local runtime is not installed. Vercel
and Netlify are build and artifact checks only. Bun serves the Node fixture's build, because Astro
has no official Bun adapter.

**Runtimes.** `ASTRO_AEO_ADAPTER_RUNTIMES` selects the runtimes `adapters-runtime` exercises, as
a comma-separated subset of `node,cloudflare,deno,bun` (the default when unset); any other name
is an error. When the variable is unset, a missing Deno or Bun skips that runtime's suite. When it
is set, a selected runtime that is missing fails. Deno and Bun are pinned exactly in
`kit/config/.tool-versions` (`deno 2.9.9`, `bun 1.4.5`), and
`testing/check-runtime-version.mjs` checks the installed version before their suites
run. workerd is not in that file: it comes from the npm dependencies (Wrangler and the Cloudflare
adapter) at the version the lockfile resolves.

Two Node scripts outside Vitest exercise real servers: `test:trailing` (the trailing-slash matrix
under a base path on the Node adapter) and `test:compat:node`, which CI runs once per pinned Astro
and Node adapter pair. Both run `testing/test-node-server-compat.mjs`.

## Global setup

Every run starts with [`clear-processing-caches.js`](clear-processing-caches.js),
whichever projects are selected. Fixture and example builds import the working tree's `src/`,
but the processing cache keys on the package version, which does not change between source
edits, so a warm cache could serve Markdown extracted by older code. The setup walks
`fixtures` three levels deep and `examples/` one level deep and deletes only
`.astro/aeo-cache/processing-v1`, keeping the ownership and IndexNow ledgers beside it. It does
not descend into `node_modules`, `dist`, `src`, `public`, `seed`, dot-folders or symbolic
links, and removes nothing when a start folder is missing, a file or a symbolic link.
`testing/checks/clear-caches.test.js` covers it.

## Fixtures and frozen files

Fixtures live in `fixtures/`, grouped by kind: `sites/`, `adapters/`, `golden/`,
`consumers/`, `prebuilt/`, `corpus/`, `html/` and `shared/`.
[`fixtures/README.md`](../fixtures/README.md) describes each one.

Some files record what a published release produced and must never be regenerated from the
current implementation:

- `fixtures/golden/golden-1.0/expected.json`: output of the actual 1.0 release.
- `fixtures/golden/config-compat/expected-1.6.json`: output of the published 1.6.1 release.
- `fixtures/golden/golden-1.2/expected.json`: the 1.2 managed graph and component payloads.

The package's [`.gitattributes`](../.gitattributes) marks these files and the prebuilt and
real-page HTML fixtures `-text`, so Git never converts their line endings. Git attributes sit
beside the files they rule: `astro-aeo/`, `bundles/create-astro-aeo/`, `docs/` and
`examples/` each have a `.gitattributes` (LF line endings, plus which files GitHub treats as
generated, vendored or documentation). Files at the root and in `kit/`, `.github/` and
`.changeset/` have no attributes.

Release history is frozen too: `benchmarks/baselines/` (changed only through the baseline
updater, see [benchmarks](../release/README.md#benchmarks)) and
`release/evidence/`.

## Golden and compatibility suites

| Suite | Fixture | What it proves |
| --- | --- | --- |
| `src/engine/integration/golden-output.e2e.test.js` | `golden/golden-1.0` | Static byte compatibility with the actual 1.0 implementation. Its configuration is translated into canonical keys. The emitted file set is compared on every Astro major; the bytes only on Astro 7, the major they were frozen against. |
| `src/engine/integration/config-compat.e2e.test.js` | `golden/config-compat` | A 1.0-spelled configuration is rejected and names every removed key, and a canonical build is byte-identical to the bytes 1.6.1 produced (Astro 7 rendering). |
| `src/engine/integration/golden-1.2.e2e.test.js` | `golden/golden-1.2` | The default managed graph keeps stable canonical IDs, and the six pre-1.2 JSON-LD component payloads stay byte-identical. |
| `src/engine/integration/representations-1.2.e2e.test.js` | `sites/representations-1.2` | Authored content-collection and standalone Markdown are preserved. |

These files are evidence about past releases. Regenerating one from the current code would turn
it into a snapshot of the current code, and the test could no longer detect a change. When a test
fails, fix the code, or treat the difference as a deliberate output change and record it in a
changeset. Keep `config-compat`'s two configurations (`astro.legacy.config.mjs` and
`astro.canonical.config.mjs`) aligned. The release compatibility report runs
`golden-output.e2e.test.js` and `config-compat.e2e.test.js` as its byte-parity tests.

## The starter tool

`bundles/create-astro-aeo/` (the private repository tool behind `pnpm run create`) has no Vitest.
Its tests sit beside its code in `src/` as `*.test.js` and use `node:test`, so the tool needs no
dependency to test itself:

```bash
pnpm run test:starter      # node --test "src/**/*.test.js" in bundles/create-astro-aeo
pnpm run typecheck:starter # tsc --noEmit -p src in bundles/create-astro-aeo
```

The suite covers argument parsing, the non-interactive paths (a missing folder fails instead of
waiting for input), refusing a target inside the clone (also through a symbolic link), a folder
that is not empty and an unknown template, `--dry-run`, `--list`, `--version`, package-name
sanitizing, writes that would leave the folder, and the install step with a stand-in package
manager on `PATH`. It also scaffolds every example into a temporary folder and compares the result
with the files git tracks in that example: byte for byte, except `package.json`, whose `name` and
`astro-aeo` range are the only differences, and Markdown whose links leave the example. It also
checks that every example tracks a `.gitignore` listing `node_modules/`, `dist/`, `.astro/`, `.env`
and `.env.*`, since a scaffolded project has no other. The starter reads `examples/` directly
through `git ls-files`, so the tests need git and a clone of the repository; a folder of
`examples/` that git does not track is not an example.

`release/starter-smoke.mjs`, a step of the full release gate, runs the starter from
the working tree to scaffold `blog` and `starlight` outside the repository, installs them with the
`astro-aeo` tarball and requires `astro build` and an `astro-aeo audit` with no errors (see
[the starter end to end](../release/README.md#the-starter-end-to-end)).

## The docs site

`bundles/docs-site/` (a private Starlight site built from the READMEs, not deployed) tests the
same way as the starter: `node:test` files beside the code in `src/sync/`, no Vitest.

```bash
pnpm run test:docs-site      # node --test "src/**/*.test.js" in bundles/docs-site
pnpm run typecheck:docs-site # tsc --noEmit -p src in bundles/docs-site
```

The suite covers the text transforms (anchors, cutting a part of a file, titles, descriptions,
link rewriting, theme images) and the planner on a repository in memory. `repository.test.js`
plans the real site: it fails when a feature or an example has a README that is no page of the
site, and when a README links to a file or an anchor that does not exist. It builds nothing, so
it is fast; `pnpm run docs:build` is the build, which no gate runs while the site is not
deployed. [Its README](../../bundles/docs-site/README.md) says how the pages are made.

## Type checks

| Script | Compiler | What it checks |
| --- | --- | --- |
| `typecheck` | Current TypeScript (`tsc --noEmit -p src`) | JSDoc types in every `src/**/*.js` and the `.d.ts` files, tests excluded. Options come from the shared base at the repository root, `kit/config/tsconfig.base.json` (`checkJs`, `strict`). |
| `test:types` | TypeScript 5.5.4 (the `typescript-floor` dependency) | The published declarations as a TypeScript project sees them, through `fixtures/consumers/types-consumer/consumer.ts` |
| `test:types:js` | TypeScript 5.5.4 | The same declarations from a checked JavaScript consumer, `fixtures/consumers/js-consumer/consumer.js` |

When a `.js` file has a hand-written `.d.ts` beside it with the same name, `tsc` takes the
declaration and leaves the `.js` file out of the program. `typecheck` therefore never checks the
JSDoc of entry files such as `src/entries/index.js` or `src/entries/page.js`; their declarations are
checked only through the two consumers, and their behavior through tests.

Both consumer projects use `skipLibCheck`, as a downstream Astro project does, so an assertion
placed only inside a declaration file is not a drift guard. Exercise a public type in
`consumer.ts` or `consumer.js` instead. Update the declarations and the consumer files in the
same change as the code.

## Lint and format

Biome 2.6.11 formats and lints the whole repository from its root with the configuration in
`kit/config/biome.base.jsonc` (2-space indent, 300-column lines, single quotes, the
`recommended` lint preset), which the root scripts pass as `--config-path`. The root holds no
Biome configuration, so an editor's Biome extension has to be pointed at that file (in VS Code,
the `biome.configurationPath` setting). The package's fixtures and `schema/`, example seed data,
Markdown, `.astro` and YAML files are not touched.

The width is deliberately wide: a statement stays on one line and the editor's soft wrap does the
rest. Two things keep 100 columns: the examples, which users copy and the starter scaffolds
projects from, and JSON configuration files, whose lists read better one entry per line. Markdown
is not formatted by Biome; wrap prose at 100 by hand.

```bash
pnpm run format  # biome format --write: rewrite files in place
pnpm run lint    # biome lint: report rule violations
pnpm run check   # biome ci --error-on-warnings: what CI and the release check run
```

`pnpm run check` fails on a formatting difference, a lint error or a lint warning. It runs as the
`lint` job of `W1-Test.yml` on every pull request and as the first step of `release:check`, quick
gate included. The usual fix is `pnpm run format`.

When a rule flags code that is right as written, add
`// biome-ignore lint/<group>/<rule>: <reason>` on the line above; the reason is required. A rule
that does not fit the codebase at all is switched off in `biome.base.jsonc` with its reason.
[`kit/config/README.md`](../../kit/config/README.md) lists the conventions, including how to
write a JSDoc type so that Biome does not report its import as unused.

## What CI runs

[`W1-Test.yml`](../../.github/workflows/W1-Test.yml) runs on every pull request to `main` and
every push to `main`:

| Job | What it runs |
| --- | --- |
| `lint` | `pnpm run check`: Biome formatting and lint, warnings included |
| `starter` | `typecheck:starter` and `test:starter`: the starter tool's types and its `node:test` suite |
| `docs-site` | `typecheck:docs-site` and `test:docs-site`: the docs site's types and its `node:test` suite, which plans the site from the READMEs without building it |
| `test` (Astro 6 and Astro 7 legs) | On pull requests, Astro 7 leg only: `release/check-changesets.mjs`. Both legs: `typecheck`, `test:types`, `test:types:js`, `pnpm test`, `test:dev`. Astro 7 leg only: `test:ssr`, `test:adapters:build`. The Astro 6 leg pins `astro@6` with `vite@7` in the package (`pnpm --filter astro-aeo add -D`). |
| `adapter-runtime` | `test:adapters:runtime` with all four runtimes selected |
| `edge-runtime` | `test:edge` |
| `action-smoke` | The repository's audit action (`uses: ./`) on a valid and a broken prebuilt build, without SARIF upload, with `working-directory: astro-aeo` so it runs the package's own CLI |
| `astro-node-runtime` | [`X1-Node-Compat.yml`](../../.github/workflows/X1-Node-Compat.yml): the real Node-server contract on pinned pairs, Astro 6.2.2, 6.3.0, 7.2.0, 7.3.1 and 7.4.13 with their Node adapters |
| `node-compat` (Node 22.22.1, 24, 26) | Runs in `astro-aeo/`. Installs with the `kit/config/.tool-versions` Node, then switches Node and runs import smoke tests, the `unit` project, the current-TypeScript check of `src`, both TypeScript 5.5 consumer checks, the CLI, and the starter's `node:test` suite (in `bundles/create-astro-aeo/`). The 22.22.1 leg pins Astro 6 and Vite 7, because Astro 7.4 requires Node 22.23.4. |

Every job sets itself up the same way: after its own `actions/checkout`, it runs the local
composite action [`.github/actions/setup-ci`](../../.github/actions/setup-ci/action.yml), which
installs pnpm, the Node pinned in `kit/config/.tool-versions` and the locked dependencies. Jobs
that run the adapter runtime contract pass `runtimes: 'true'` to get the pinned Deno and Bun too,
and the publish job passes `registry-url`. A matrix leg that tests one Node, and the Astro pin
steps, stay in the job. `workflows.test.js` guards this: no workflow sets up pnpm, Deno or Bun
itself, and Node only for a matrix leg.

Every third-party action, in the workflows, the helper and the root `action.yml`, is pinned to a
full commit with its version in a comment (`uses: owner/repo@<40 hex> # v1.2.3`), so a moved tag
cannot change what CI runs. Renovate reads the comment and proposes updates to both; the same test
file fails on a tag or a pin without a version comment.

A manual dispatch of W1-Test runs all of the above plus two jobs that pull requests never run:
`release-readiness` (the full `release:check -- --require-clean`) and `action-upload` (a real
SARIF upload).

Pull requests and tagged publication therefore both run real pinned Node servers on Astro 6.2,
6.3 and 7. The following run only in the full release gate, which a W1-Test dispatch, the tag
workflow, or a local `pnpm run release:check` runs: the complete schema freshness check
(`pnpm test` covers only `schema/astro-aeo.schema.json`), the migration-docs check, the release
metadata check, the example link check, the package README sync check, the compatibility report,
`test:trailing`, `test:examples`, `benchmark:audit`, the Adapter bundle baselines step, the
packed-tarball and git-dependency installs, the starter's scaffold, build and audit outside the
repository, the IndexNow network smoke test and both performance benchmarks. See
[the release check](../release/README.md#the-release-check).

Tag publication ([`W2-Release.yml`](../../.github/workflows/W2-Release.yml)) adds
`--require-clean`, checks that the numeric tag equals the package and changelog version, and
refuses a dirty checkout before the packed-tarball and provider gates run.
