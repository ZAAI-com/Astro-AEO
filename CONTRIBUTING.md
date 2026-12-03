# Contributing to Astro-AEO

Thank you for helping improve Astro-AEO. The package is published as plain ESM without a build
step, so changes must work directly from a git dependency as well as from the npm tarball.

## Development setup

The published package supports Node 22.22.1 or newer. Contributors need Node 22.23.4 or
newer, because the locked Astro 7.4 development dependency requires it (pnpm 11 alone needs
22.13); Node 24 is recommended and matches the primary CI environment.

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
- Keep runtime and core modules free of `node:` imports.
- Update public declarations in the same change as their implementation.
- Keep configuration changes additive within a major. A rename keeps the old key working with
  a warning until the next major, which removes it with a named error.
- Add or update a golden fixture for generated-output changes.
- Do not add a runtime dependency without explaining why the existing browser APIs and three
  dependencies cannot provide the capability.

When adding a configuration option, update its default and validation, public and resolved types,
README example, changelog, consumer type fixture, and the committed JSON schema.

## Changesets and pull requests

Run `pnpm changeset` for every user-visible package change. The summary should explain the outcome
for users rather than list files. Before requesting review, run:

```bash
pnpm run release:check
```

The complete release check includes type tests, core and integration tests, adapter checks, schema
freshness, packed-tarball installation, and performance safety ceilings. A performance regression
over 10 percent needs an explanatory changeset even when it remains below the absolute ceiling.

Please keep pull requests focused and document deliberate output changes. Security issues should
not be opened as public issues; follow [SECURITY.md](SECURITY.md) instead.
