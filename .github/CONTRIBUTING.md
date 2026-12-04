# Contributing to Astro-AEO

Thank you for helping improve Astro-AEO. The package is published as plain ESM without a build
step, so changes must work directly from the source files as well as from the npm tarball.

The repository is a pnpm workspace: the package lives in `packages/astro-aeo/`, and the example
projects in `recipes/` are members that link it from the working tree. Paths such as `src/`,
`test/` or `kit/scripts/` in the contributor pages are relative to `packages/astro-aeo/`.

Start with the contributor pages: [architecture](../docs/docs/contributing/architecture.md) (how the
features fit together), [testing](../packages/astro-aeo/test/README.md) (running and placing tests) and
[releasing](../packages/astro-aeo/kit/scripts/release/README.md) (changesets and the release gates). The
[source map](../packages/astro-aeo/src/README.md) lists every feature folder; read a folder's README before you
change it.

## Development setup

The published package supports Node 22.22.1 or newer. Contributors need Node 22.23.4 or
newer, because the locked Astro 7.4 development dependency requires it (pnpm 11 alone needs
22.13); Node 24 is recommended and matches the primary CI environment.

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
  the Node zone; the [source map](../packages/astro-aeo/src/README.md#where-code-may-run) says which files those are,
  and `test/repo/architecture.test.js` enforces it.
- Update public declarations in the same change as their implementation.
- Keep configuration changes additive within a major. A rename keeps the old key working with
  a warning until the next major, which removes it with a named error.
- Cover generated-output changes with a test and a changeset. Never regenerate the frozen golden
  files (`test/fixtures/golden/**/expected*.json`) from the current implementation.
- Do not add a runtime dependency without explaining why the existing browser APIs and five
  dependencies cannot provide the capability.

When adding a configuration option, update its default and validation (`src/config/config.js` and
`CONFIG_SHAPE`), the schema definition, the public and resolved types, the configuration reference
in `src/config/README.md`, the changelog (through a changeset) and the consumer type fixture, then
regenerate the JSON schema with `pnpm run schema:generate` instead of editing it by hand.

## Changesets and pull requests

Run `pnpm changeset` for every user-visible package change. The summary should explain the outcome
for users rather than list files. Before requesting review, run the quick release gate:

```bash
pnpm run release:check -- --quick
```

It includes formatting and lint (fix with `pnpm run format`), schema freshness, changeset
coverage, the three type checks, the default test suite, the packed-tarball contents and
compatibility with the previous release. The full gate
(`pnpm run release:check` without `--quick`) is the maintainer's release step: it adds the
development-server, adapter, recipe, package-install and performance checks, where a performance
regression over 10 percent needs an explanatory changeset even below the absolute ceiling.

Please keep pull requests focused and document deliberate output changes. Security issues should
not be opened as public issues; follow [SECURITY.md](SECURITY.md) instead.
