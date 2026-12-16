# Contributing to Astro-AEO

Thank you for helping improve Astro-AEO. The package is published as plain ESM without a build
step, so changes must work directly from the source files as well as from the npm tarball.

The repository is a pnpm workspace: the package lives in `astro-aeo/` at the root, and the example
projects in `examples/` are members that link it from the working tree. Paths such as `src/`,
`fixtures/`, `release/`, `testing/` or `ops/` in the contributor pages are relative to `astro-aeo/`.

Start with the contributor pages: the [source map](../astro-aeo/src/README.md) (how the
features fit together; it lists every feature folder),
[testing](../astro-aeo/testing/README.md) (running and placing tests) and
[releasing](../astro-aeo/release/README.md) (changesets and the release
gates). Read a folder's README before you change it.

## Development setup

The published package supports Node 22.22.1 or newer. Contributors need Node 22.23.4 or
newer, because the locked Astro 7.5 development dependency requires it (pnpm 12 itself is a
native binary); Node 24 is recommended and matches the primary CI environment.

Run these from the repository root; each delegates to the package:

```bash
pnpm install
pnpm test
pnpm run typecheck
pnpm run test:types
```

Use `pnpm run test:dev` for the development-server contract and `pnpm run test:ssr` for the Node
adapter contract. Adapter matrix tests are split into `test:adapters:build` and
`test:adapters:runtime` so provider artifacts can be verified even when their local runtime is not
installed.

Tests are colocated with source files as `*.test.js`. Build tests must own separate fixture roots,
because Vitest runs files concurrently and two Astro builds cannot safely share an output folder.

## Code and compatibility

- Use plain ESM JavaScript with `// @ts-check` and JSDoc.
- Keep edge-safe code free of `node:` imports. Edge-safe code is every file under `src/` outside
  the Node zone; the [source map](../astro-aeo/src/README.md#where-code-may-run) says which files those are,
  and `testing/checks/architecture.test.js` enforces it.
- Update public declarations in the same change as their implementation.
- Keep configuration changes additive within a major. A rename keeps the old key working with
  a warning until the next major, which removes it with a named error.
- Cover generated-output changes with a test and a changeset. Never regenerate the frozen golden
  files (`fixtures/golden/**/expected*.json`) from the current implementation.
- Do not add a runtime dependency without explaining why the existing browser APIs and five
  dependencies cannot provide the capability.

When adding a configuration option, update its default and validation (`src/engine/config/config.js`
and `CONFIG_SHAPE`), the schema definition, the public and resolved types, the configuration
reference in `src/engine/config/README.md`, the changelog (through a changeset) and the consumer
type fixture, then regenerate the JSON schema with `pnpm run schema:generate` instead of editing it
by hand.

## Documentation

- **The root `README.md` holds no code, with two exceptions.** It says what Astro-AEO does, gives
  prompts for an AI coding assistant and links to the pages below. The exceptions are the action's
  workflow under "GitHub Action", because the Marketplace listing shows that page, and "Migrating
  to 2.0", which the error message of a 2.0 build links to.
- **Code lives on the page of its feature**: the `README.md` in the feature's folder under
  `astro-aeo/src/`, beside the code and its tests. Each opens the same way: what the feature does,
  the smallest example with its real output, how to check it works, the options, then task
  sections. Maintainer notes start at "Working on this code".
- **An example's README is a recipe**: what it shows, which files to read, what the build produces.
- **A guide** in `docs/guides/` follows one task across features (first build, check it works,
  deploy, troubleshooting) and links to the feature page that owns each topic.
- **README images** are in `docs/assets/`, each as an SVG source and the PNG the README
  shows, in a light and a dark version. After changing an SVG, run
  `docs/assets/export-png.sh` (it needs Chrome) and commit both files.
- After editing the root `README.md`, run `pnpm run readme:sync`: `astro-aeo/README.md` is its
  generated copy for npm.
- **Numbers in the READMEs are generated.** The "In numbers" lines of the front page, the
  "Numbers and proof" section of every other user-facing README and the action workflow sit
  between `<!-- generated:... -->` markers. Never edit them by hand and never type a count into
  the text around them: run `pnpm run readme:numbers`, which writes them from the code and syncs
  the npm copy. `pnpm test` fails while one is out of date. A new feature README, example or
  guide needs its row in `astro-aeo/ops/generators/readme-blocks.mjs` and the two markers.
- The [docs site](../bundles/docs-site/README.md) is built from these same files, so nothing is
  written twice. `pnpm run test:docs-site` fails when a feature README, an example README or a
  guide is not a page of it.

## Changesets and pull requests

Run `pnpm changeset` for every user-visible package change. The summary should explain the outcome
for users rather than list files. Before requesting review, run the quick release gate:

```bash
pnpm run release:check -- --quick
```

It runs formatting and lint (fix with `pnpm run format`), the freshness checks (schema, migration
docs, example links, package README and LICENSE), changeset coverage, release metadata, the
package's three type checks, the default test suite, the starter's types and tests, the
packed-tarball contents and compatibility with the previous release. The full gate
(`pnpm run release:check` without `--quick`) is the maintainer's release step: it adds the
development-server, adapter, example, package-install and performance checks, where a performance
regression over 10 percent needs an explanatory changeset even below the absolute ceiling.

Please keep pull requests focused and document deliberate output changes. Security issues should
not be opened as public issues; follow [SECURITY.md](SECURITY.md) instead.
