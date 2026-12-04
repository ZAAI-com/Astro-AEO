# Tests

Most tests sit beside the code they cover, as `*.test.js` under `src/` and `kit/`. This folder
holds the suites that cover the whole package or the repository, the pieces tests share, and
the fixtures. Development commands are also listed in
[docs/contributing/testing.md](../../../docs/contributing/testing.md).

## Vitest projects

One config, [`kit/config/vitest.config.js`](../kit/config/vitest.config.js), defines seven
projects. Always run them through the package scripts, which pass `--config` and `--project`.

| Project | Contains | Files | Run |
| --- | --- | --- | --- |
| `unit` | Unit, CLI and build e2e tests, repository checks | `src/**` and `kit/**` `*.test.js` (not `*.dev.test.js` or `*.ssr.test.js`), `test/repo/`, `test/e2e/` | `pnpm test`, or `pnpm test <file>` for one file |
| `ssr` | Builds and boots an adapter server | `src/**/*.ssr.test.js` | `pnpm run test:ssr` |
| `dev` | Starts `astro dev`, one file at a time | `src/**/*.dev.test.js` | `pnpm run test:dev` |
| `adapters-build` | Builds the Node, Cloudflare, Deno, Vercel, Netlify and static Cloudflare fixtures | `test/adapters/build.test.js` | `pnpm run test:adapters:build` |
| `adapters-runtime` | The request contract on Node, workerd, Deno and Bun | `test/adapters/runtime.test.js`, `test/adapters/static-cloudflare.test.js` | `pnpm run test:adapters:runtime` |
| `edge` | The Cloudflare edge handler in real workerd | `test/edge/` | `pnpm run test:edge` |
| `recipes` | Builds and audits every project in `recipes/` | `test/recipes/` | `pnpm run test:recipes` |

`pnpm run test:adapters` runs both adapter projects. Only `unit` runs in `pnpm test`; the others
are opt-in because they build or boot real servers. `pnpm run release:check` runs all of them
(see [kit/scripts/README.md](../kit/scripts/README.md#the-release-gate)).

## Naming and placement

| Name | Meaning |
| --- | --- |
| `*.test.js` | Runs in the project that collects its folder |
| `*.e2e.test.js` | A `unit` test that runs `astro build`, so the slow build suites stay recognizable |
| `*.dev.test.js` | Starts `astro dev`; collected only under `src/`, by the `dev` project |
| `*.ssr.test.js` | Builds and boots an adapter server; collected only under `src/`, by the `ssr` project |

A new test goes beside the code it tests. A suite that builds a whole site to check the package
as a whole goes in `test/e2e/`. A check of the repository itself (layout, links, paths,
workflows) goes in `test/repo/`. A test that spawns a build must own its fixture root: see
[fixtures/README.md](fixtures/README.md).

## Folders

| Folder | Holds |
| --- | --- |
| `adapters/` | The adapter build and runtime suites, and `helpers.js` (build an adapter fixture, start and stop its server, fetch with a host header) |
| `edge/` | `cloudflare-workerd.test.js`: the Cloudflare handler in workerd in front of a real static build |
| `recipes/` | `recipes.test.js` builds and audits each recipe; `emdash.test.js` builds the EmDash recipes, seeds their databases and checks them on a running server |
| `contracts/` | Expectation tables several suites share, so they cannot disagree: `accept.js` (re-exports the shipped Accept table), `hreflang-url.js`, `schema-components.js`, `tab-panels.js`. They are not tests |
| `setup/` | `paths.js` and the global setup `clear-processing-caches.js` |
| `repo/` | Repository checks: the architecture guard (`architecture.config.js`, `architecture.rules.js`, `architecture.test.js`), Markdown links, the path tripwire, the roots, the cache setup, the workflows, `action.yml` and the blame-ignore list |
| `e2e/` | Whole-package builds: the demo site, the 1.0 and 1.2 golden outputs, the 1.0 to 2.0 config compatibility, the 1.2 representations |
| [`fixtures/`](fixtures/README.md) | Sites, frozen expected output, prebuilt build output, HTML samples, consumers, adapter projects |

## Paths

[`setup/paths.js`](setup/paths.js) exports what a test needs to find files:

| Export | Value |
| --- | --- |
| `PACKAGE_ROOT`, `REPO_ROOT` | The two roots, from [`kit/scripts/lib/paths.mjs`](../kit/scripts/lib/paths.mjs) |
| `FIXTURES` | `test/fixtures` |
| `fixture(...segments)` | A path inside it, for example `fixture('sites', 'demo')` |
| `ASTRO_BIN` | The Astro CLI entry, to spawn with `process.execPath` |
| `CLI_BIN` | The `astro-aeo` CLI entry, read from `package.json` `bin` |

Tests do not compute the repository root or a fixture path themselves (no per-file `REPO`
constant, no counting `..` from `import.meta.url`), so a file move changes one line here.

## Global setup

Every run starts with [`setup/clear-processing-caches.js`](setup/clear-processing-caches.js),
whichever projects are selected. Fixture and recipe builds import the working tree's `src/`,
but the processing cache keys on the package version, which does not change between source
edits, so a warm cache could serve Markdown extracted by older code. The setup walks
`test/fixtures` three levels deep and `recipes/` one level deep and deletes only
`.astro/aeo-cache/processing-v1`, keeping the ownership and IndexNow ledgers beside it. It does
not descend into `node_modules`, `dist`, `src`, `public`, `seed`, dot-folders or symbolic
links. `test/repo/clear-caches.test.js` covers it.
