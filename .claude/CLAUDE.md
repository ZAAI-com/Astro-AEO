# Rules for coding agents

Rules for coding agents in this repository. This file holds only what spans features; each
feature's own rules live in its folder README. User documentation starts at the root `README.md`.

## What this is

`astro-aeo` is an Astro integration, a CLI (`astro-aeo validate`, `audit`, `report`, `doctor`,
`fix`, `indexnow`) and a set of JSON-LD components, shipped as plain ESM with no build step. At
build time it turns rendered pages into `.md` companions and emits `llms.txt`, `llms-full.txt`,
`robots.txt`, a domain profile, a URL map and a sitemap alias. At request time a pre-middleware
(one that runs before the project's own) serves companions, content negotiation and those text
artifacts, and owns the corpus paths when a project page renders on demand.

## Where things are

The repository is a pnpm workspace. Its root is a private manifest that holds the shared tooling
(Biome, Changesets) and delegates every other script to a package. The members are the one
published package, `astro-aeo/` (the only package folder at the root), the two private packages in
`bundles/` (every other package lives there): the starter tool `bundles/create-astro-aeo/` and the
docs site `bundles/docs-site/`, and the 14 private example projects in `examples/`, which link
`astro-aeo` from the working tree.

**Paths in this file and in the feature, tool and test READMEs that start with `src/`, `schema/`,
`release/`, `benchmarks/`, `testing/`, `fixtures/` or `ops/` are relative to `astro-aeo/`.**
Everything else (`README.md`, `docs/`, `examples/`, `.github/`, `.changeset/`, `action.yml`, the
shared `kit/config/` bases) is at the repository root, and paths in the starter and the docs site
are written in full (`bundles/create-astro-aeo/...`, `bundles/docs-site/...`).

In the package: `src/` is the shipped code, one folder per area (each holding the folders of its
features), and `schema/` holds generated JSON schemas (also shipped). The maintainer tooling is
sorted by job: `release/` is the release gate and its checks (with `release/evidence/`, one record
per release decision, gate or sign-off), `benchmarks/` the performance harnesses, `testing/` the
Vitest config, the helpers tests share and the repository checks (`testing/checks/`, with the
architecture guard), `fixtures/` the test sites and frozen expected output as plain data, and `ops/`
the generators and shared helpers. There is no `test/` folder: a test sits beside the code it covers
(see "Tests"). `astro-aeo/docs/` (always written in full) holds the pages about the whole package
that no feature owns: the upgrade notes for 1.2 to 2.0, the AI setup prompt and the standards and
compatibility page. Only `src`, `schema`, `README.md` and `LICENSE` ship; the package's `README.md`
and `LICENSE` are generated copies of the root `README.md` and `LICENSE`
(`pnpm run readme:sync`). At the root: `README.md` (GitHub shows it on the repository's front
page), `docs/`, which holds `rules.md`, the generated audit rule reference (both frozen, see
below), `guides/`, the task guides that cross features, and `assets/`, the images of the root
README (see "Documentation"), `examples/` complete
example projects (and the two tests that build them), `kit/config/` the TypeScript and Biome bases
shared by packages, and `action.yml` the GitHub Action.

The starter, `bundles/create-astro-aeo/`, is a private repository tool, never published: from a
clone, `pnpm run create -- ../my-site --template blog` scaffolds a new project from one of the
examples. `src/` holds the CLI and its colocated tests. It reads `examples/` of the clone it runs in
(the files git tracks, `astro-aeo` pinned to the current version, Markdown links that leave the
example turned into GitHub URLs), fails outside a clone and refuses a target folder inside it.
[Its README](../bundles/create-astro-aeo/README.md) is the user documentation.

The docs site, `bundles/docs-site/`, is a private Starlight site built with `starlightAeo()`,
not deployed and never published. It has no text of its own: `pnpm run docs:build` first writes its
pages from the READMEs (the root README, every shipped feature README up to "Working on this code",
the example READMEs, the guides in `docs/guides/`, `docs/rules.md` and `astro-aeo/docs/`), into
folders git ignores.
`bundles/docs-site/src/sync/pages.js` is the page list, and the sidebar and the site's `llms.txt`
sections come from it. [Its README](../bundles/docs-site/README.md) says how the pages are made.

| To learn | Read |
| --- | --- |
| The feature list, entry files, zones, build and request flows, the architecture guard | [`src/README.md`](../astro-aeo/src/README.md) |
| Running and placing tests, what CI runs | [`testing/README.md`](../astro-aeo/testing/README.md) |
| Changesets, release gates, the tag | [`release/README.md`](../astro-aeo/release/README.md) |
| Tooling and every script | [`ops/README.md`](../astro-aeo/ops/README.md) (generators, helpers and the pointers to `release/`, `benchmarks/` and `testing/`), shared configs in [`kit/config/README.md`](../kit/config/README.md) |

## The working rule

1. Before editing a feature folder, read its `README.md`, especially "Working on this code" (file
   map, allowed imports, invariants, tests).
2. The tests are the authority. Where a README and a test disagree, the test is right and the
   README gets fixed in the same change.
3. When behavior changes, update the feature README in the same change as the code and tests.

## Documentation

Owner rules for every documentation change:

- **The root `README.md` holds no code, with two exceptions.** It says what Astro-AEO does, in the
  shape of a landing page: header image, pitch, quick start, what the build contains, why, features
  by job, examples, the action, a documentation table, a FAQ. To install or set up a feature it
  gives a prompt for an AI coding assistant (a fenced `text` block) and points to the setup prompt,
  `astro-aeo/docs/SETUP_PROMPT.md`. The two code blocks that stay are the action's workflow under
  "GitHub Action" (the Marketplace listing shows this page, and its visitor came for that YAML)
  and "Migrating to 2.0" (frozen, see below). Any other front page holds no code at all.
- **Code snippets live on subpages**: the feature's `README.md` beside its code, the example
  READMEs, the guides in `docs/guides/`, the pages in `astro-aeo/docs/`. The prompts on the front
  page tell the assistant to read
  those pages in the installed package (`node_modules/astro-aeo/src/<area>/<feature>/README.md`).
- **The claim.** Astro-AEO makes an Astro website ready for AI search. As with SEO, that on-site
  work is the first step, not the whole job: never promise citations, rankings or traffic.
- **Every feature README opens the same way** for a user: a title in the user's words, one or two
  sentences on what it does and when to read on, `## Example` (the smallest setup with its real
  output), `## Check it works`, `## Options` (a table), task sections named as questions
  (`## How do I ...?`), `## Good to know`. Then `## Working on this code`, the maintainer half; the
  docs site stops before that heading, so its text must not change. Output shown in a README comes
  from a real build, never from memory. When a heading is renamed, keep its old anchor alive with
  `<a id="old-anchor"></a>` above the new heading.
- **An example README is a recipe**: what it shows, which files to read, what the build produces,
  how to make it yours.
- **A guide is a path across features** for one task (first build, check it works, deploy,
  troubleshooting, the glossary): numbered steps or symptoms, real output, and a link to the
  feature page that owns each topic instead of repeating it.
- **README images** are in `docs/assets/`: for each image an SVG source and the PNG the README
  shows, light and dark, placed with `<picture>`. After editing an SVG run
  `docs/assets/export-png.sh`. The README sync turns their paths into absolute
  `raw.githubusercontent.com` URLs on `main` in the npm copy, because that copy is read outside
  the repository.
- **A new feature README, example, guide or docs page needs a row** in
  `bundles/docs-site/src/sync/pages.js`; `pnpm run test:docs-site` fails without it.
- **Numbers are generated, never typed.** Each section of the front page ends with an "In numbers"
  line, and every other user-facing README (feature pages, examples, guides, the examples index,
  the starter, the docs site, the upgrade notes, the standards page) ends its user half with
  `## Numbers and proof`. Both sit between `<!-- generated:<id> -->` and `<!-- /generated:<id> -->`
  markers, and so does the action workflow on the front page and the audit page. `pnpm run
  readme:numbers` writes them from the code (`ops/generators/readme-facts.mjs`, the rows in
  `ops/generators/readme-blocks.mjs`), then syncs the npm copy; `ops/generators/readme-blocks.test.js`
  fails while one is stale or a user-facing README has none. Do not type a count of rules,
  options, components, commands, examples or the like into prose: link to the page that lists them.
  A new feature README, example or guide needs its row in `readme-blocks.mjs` and the two markers.
  Measured figures (the sizes of the example builds as HTML and as Markdown) come from
  `benchmarks/results/examples-markdown.json`, which `pnpm run measure:examples` writes and
  `examples/examples.test.js` compares with every fresh build; no README states a saving that
  is not measured there.

## Invariants that span features

The architecture guard, `testing/checks/architecture.test.js`, enforces most of these from the data in
`testing/checks/architecture.config.js`; each failure names its rule (`R1` to `R15`).

- **Zones.** The Node zone is `NODE_FEATURES` (`audit`, `cache`, `cli`, `config`, `doctor`,
  `integration`, `reports`), any `build/`, `cli/` or `node/` folder of a feature, and
  `NODE_ENTRIES` (`src/entries/index.js`, `src/entries/starlight.js`,
  `src/entries/emdash.js`). Every other `src/` file is edge-safe: it enters consumer server and
  edge builds, so it never imports `node:` or a Node builtin, never reaches a Node-zone file,
  takes bare imports only from `BARE_ALLOW`, and never uses `eval`, `Function` or a computed
  `import()` (R1, R2, R3, R14). Logic the build and the request-time server share lives there,
  so both produce the same bytes. Keep its imports light.
- **Feature imports.** `ALLOW` lists what each feature may import at run time (types are exempt).
  It is in dependency order, acyclic and exact: an allowance no import uses also fails (R6).
- **Area order.** `AREA_ALLOW` lists what each area may import at run time (types are exempt), so
  `base` imports nothing and `platforms` sits on top. It is in dependency order, acyclic and exact
  like `ALLOW`, and an entry file counts as the area of its owner feature (R15).
- **`src/` root** holds only `README.md` and `tsconfig.json`. The entry files (the `exports`
  targets that belong in no feature folder) sit in `src/entries/`, which holds nothing else (R9).
  Every other file sits in a feature folder (R10).
- **Runtime configuration stays serializable.** It crosses into server builds as source text
  through `astro-aeo:runtime-config`. Function options apply during builds only; keep warnings and
  fallbacks explicit (`src/request/serving/build/serialize.test.js`).
- **Development-only code never reaches a production or adapter build.** The loopback
  (`src/request/serving/dev-loopback.js`) and the dynamic-route loaders are reached only through
  virtual modules emitted in `astro dev`: R5 forbids a static importer of the loopback, R4 keeps it
  out of edge closures, and `src/request/serving/adapter-build.adapters.test.js` checks every
  adapter build for their sentinels. `src/request/serving/rewrite-diagnostics.js` does ship; R5 pins its four importers.
- **Middleware entry.** The bare specifier `astro-aeo/middleware`, registered with
  `order: 'pre'`. Vite resolves it, and registering it must not require an adapter
  (`src/request/analytics/build/analytics-plugin.test.js`).
- **One output writer.** Every artifact the build emits goes through
  `src/base/output/build/artifacts.js`, which arbitrates ownership and commits in one transaction.
  Keep its policies and messages stable (`src/base/output/build/artifacts-messages.test.js`).
- **The source marker is private transport.** `AeoPage` and the Starlight route data emit it only
  under the collection flag; the build always strips it, and request-time responses are redacted,
  errors and opted-out pages included (`src/engine/integration/strip-markers.test.js`,
  `src/content/page/marker-paths.e2e.test.js`).
- **Five hooks.** `src/entries/index.js` wires exactly `astro:config:setup`, `astro:server:start`,
  `astro:config:done`, `astro:routes:resolved` and `astro:build:done`; `astro:server:start` only
  records the development server's address for the loopback
  (`src/engine/integration/integration-lifecycle.test.js`).

## Frozen surface

Change none of these without an explicit owner decision; a removal also needs a major release.

- Every `package.json` `exports` subpath and the bin name, with their declarations, CLI commands,
  audit rule IDs and artifact owners. `release/compatibility-report.mjs` fails on any
  difference its `EXPECTED_REMOVALS` or `EXPECTED_CHANGES` does not list.
- `validate` and `ValidateResult`, output included. New checks go to `audit`.
- Generated output bytes: change them only on purpose, with a changeset. The golden files
  `fixtures/golden/**/expected*.json` are never regenerated from the current implementation.
- `docs/rules.md` path and anchors. Every audit finding's `helpUrl` is
  `https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#<rule-id>`, with dots removed from
  the ID (`HELP_BASE_URL` in `src/commands/audit/rules.js`), so its path and its heading anchors are
  part of published output. It is generated by `node ops/generators/generate-rule-docs.mjs` (in
  `astro-aeo/`), never edited by hand, and `src/commands/audit/rules.test.js` fails when its bytes
  differ from the generator's.
- `README.md` at the repository root: the README GitHub shows on the front page and the one the
  GitHub Marketplace listing of the action requires. The removed-key error links to
  `https://github.com/ZAAI-com/Astro-AEO#migrating-to-20`, the front page's anchor of its heading
  `### Migrating to 2.0`. GitHub shows a README in `.github/` before the one at the root, so no
  README may be added to `.github/`, the root README must not move, and the heading's text must
  not change.
- `LEGACY_MOVES`, which does not grow: a future rename needs its own deprecation cycle.
- `action.yml` at the repository root: inputs reach the shell only as environment variables, and
  the exit status comes after the SARIF upload (`testing/checks/action.test.js`).
- `.github/workflows/W2-Release.yml`: npm Trusted Publishing is bound to that file name.

## Package conventions

One package is published: `astro-aeo`, from a numeric tag (`release/README.md`).
The starter `create-astro-aeo`, the docs site `astro-aeo-docs-site` and the examples are private
workspace members (version `0.0.0`), never versioned, tagged or published.

- Plain ESM JavaScript with `// @ts-check` and JSDoc. Every shipped file runs as published, with
  no build step. Users install from the npm registry; because the package sits in a workspace
  folder, a git install works only with pnpm's subdirectory selector
  (`pnpm add "github:ZAAI-com/Astro-AEO#path:/astro-aeo"`), which the full release
  gate exercises (`package-smoke.mjs --git`).
- Public declarations are hand-written in 15 files: twelve `src/entries/*.d.ts` and
  `src/request/edge/{cloudflare,netlify,vercel}.d.ts`. A provider subpath declares only the runtime
  exports it provides. Update declarations and consumer type tests with their code.
- Five runtime dependencies: `@astrojs/sitemap`, `turndown`, `linkedom` (as `linkedom/worker`), the
  type-only `schema-dts`, and `yaml`, which exists only so `astro-aeo fix` can edit `render.yaml`
  keeping comments and key order; only `src/commands/doctor/fix/render-yaml.js` loads it, by dynamic
  `import()` (R3). Do not add another without a comparably strong reason.
- `create-astro-aeo` has zero runtime dependencies: only Node built-ins (`parseArgs`,
  `readline/promises`, `fs/promises`, `child_process`), plus git to list an example's files. It
  never needs the network except to install a scaffolded project's dependencies when asked, and
  starts the package manager with an argument array. Keep it that way.
- `astro-aeo` and the starter run on Node 22.22.1+ (the floor of `sitemap` 10, which
  `@astrojs/sitemap` uses); `astro-aeo` also needs Astro 6+. Contributors use pnpm 12 and Node 22.23.4+ (Astro 7.5's floor).
- No em dashes anywhere, code comments and commit messages included: use a colon, comma or
  parentheses.

## Tests

- Put a test beside its code as `<name>.test.js`; add or update tests with every behavior change.
  Tests of a feature sit in its folder under `src/` (a test that builds a whole site sits in
  `src/engine/integration/`, the feature that runs the build); tests of a tool sit beside it in
  `release/`, `benchmarks/`, `testing/` and `ops/`; repository-wide checks are in `testing/checks/`.
  Name it `*.e2e.test.js` if it runs `astro build`, `*.dev.test.js` if it starts `astro dev`,
  `*.ssr.test.js` if it builds and boots an adapter server, `*.adapters.test.js` if it builds or
  runs the adapter fixtures, and `*.edge.test.js` if it runs the edge handler in workerd (the last
  four only under `src/`).
- One Vitest config, `testing/vitest.config.js`, defines seven projects. Every caller passes
  `--config` and `--project`; the package scripts do it for you.
- Tests take the roots and fixture paths from `testing/paths.js` (`fixture('sites', 'demo')`),
  never from counting `..`; the expectation tables several suites share are in `testing/contracts/`.
- The two tests of the examples, `examples/examples.test.js` and `examples/emdash.test.js`, sit in
  the repository's `examples/` folder, outside the package; the `examples` project collects them
  with the include `../examples/*.test.js`. They are the only tests outside the package.
- A test that spawns a build owns its fixture root, because `unit` files run in parallel.
  Details: [`testing/README.md`](../astro-aeo/testing/README.md).
- The starter has no Vitest: its colocated `*.test.js` files use `node:test` and run with
  `pnpm run test:starter`. They scaffold every example, so they run only inside the repository.
- The docs site tests the same way (`pnpm run test:docs-site`): `node:test` files in
  `bundles/docs-site/src/sync/` that plan the site from the READMEs without building it.

## Commands

The ones an agent needs, run from the repository root (each delegates to a package with
`pnpm --filter <package> run <script>`, and the `astro-aeo` ones work the same inside
`astro-aeo/`); [`ops/README.md`](../astro-aeo/ops/README.md) points to every script.

```bash
pnpm install
pnpm test                                # the unit project
pnpm test src/content/page/content.test.js       # one file; add -t "name" for one test
pnpm run typecheck                       # JSDoc types across src/
pnpm run test:types                      # declarations on TypeScript 5.5 (also test:types:js)
pnpm run test:starter                    # the starter's node:test suite (types: typecheck:starter)
pnpm run test:docs-site                  # the docs site's node:test suite (types: typecheck:docs-site)
pnpm run docs:build                      # write the docs site's pages from the READMEs and build it
pnpm run create -- ../my-site            # scaffold a project from an example with the starter
pnpm run format                          # Biome over the whole repository; `pnpm run check` is what CI runs
pnpm run readme:sync                     # after editing the root README.md or LICENSE
pnpm run readme:numbers                  # after a change that moves a README number (syncs too)
pnpm run schema:generate                 # after a configuration or report contract change
pnpm run release:check -- --quick        # the broad gate before handoff
```

## Configuration, schema and releases

- A configuration change keeps these aligned: `src/engine/config/config.js` and `CONFIG_SHAPE`,
  `ops/generators/schema-definition.mjs`, the declarations (`ResolvedAstroAeoConfig`
  included), the reference in `src/engine/config/README.md`, a changeset, tests, and
  `fixtures/consumers/types-consumer/consumer.ts`. Then run `pnpm run schema:generate`;
  never hand-edit `schema/astro-aeo.schema.json` or anything else in `schema/`.
- Published behavior, configuration, types, generated output or runtime compatibility changes
  need `pnpm changeset`. Docs, tests and maintenance use an empty one only when CI requires it. A
  feature README under `src/` ships, so editing it counts, and so does the root `README.md`,
  whose synced copy ships. `src/README.md`, `src/base/output/README.md` and `src/base/shared/README.md`
  are maintainer notes that `files` excludes. Changesets lives at the root; the root manifest,
  the starter, the docs site and the examples are private members that are never versioned or
  tagged, so a change to them alone needs no changeset.
- Before handoff, run checks proportional to the change, then `pnpm run release:check -- --quick`.
  Never run two full release gates on one machine at once: they bind fixed loopback ports and
  build into the same fixture folders. Versioning, the full gate and publication are in
  [`release/README.md`](../astro-aeo/release/README.md).
