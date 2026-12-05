# Ops: shared helpers and generators

`astro-aeo/ops/` holds what the package's other tool folders share: the generators that write
checked-in files, and the helpers every tool imports. Nothing here is shipped to users: the
package's `files` list ships only `src`, `schema`, `README.md` and `LICENSE`, and the tarball check
in [`release/package-smoke.mjs`](../release/package-smoke.mjs) fails if repository tooling reaches
the packed package. Paths below are relative to `astro-aeo/`.

| Folder | Holds |
| --- | --- |
| `generators/` | The scripts that write `schema/*.json` and `docs/rules.md`, and the check that they are fresh |
| `lib/` | The helpers the tools import: the roots, entry-point detection, import closures and process trees |

The rest of the maintainer tooling is sorted by job, one folder each at the package top:

| Folder | Holds |
| --- | --- |
| [`release/`](../release/README.md) | The release gate, the changeset, metadata and tarball checks, the compatibility report, the starter smoke test and the README sync, with the release guide; [`release/evidence/`](../release/evidence/README.md) holds one record per release decision, gate or sign-off, never rewritten |
| [`benchmarks/`](../benchmarks/README.md) | Performance harnesses, their thresholds and committed measurements, and the three scripts that build, run and update the release benchmark |
| `testing/` | `vitest.config.js`, the one Vitest config with its seven projects (see [`test/README.md`](../test/README.md)), the runtime-version check, the Node server compatibility runner, and under `testing/checks/` the example link and migration docs checks. Their rows are in [Testing scripts and commands](#testing-scripts-and-commands) below until the test guide moves into the folder |

The configs shared by every package, the TypeScript and Biome bases, stay at the repository
root in [`kit/config/`](../../kit/config/README.md).

## Finding the roots

Tools never locate the repository from their own position. They import the two roots from
[`lib/paths.mjs`](lib/paths.mjs), which walks up from its own folder to a
marker file:

| Export | Marker | Holds |
| --- | --- | --- |
| `PACKAGE_ROOT` | nearest `package.json` | The published package: `src`, `schema`, `package.json`, `CHANGELOG.md` |
| `REPO_ROOT` | nearest `pnpm-workspace.yaml` | The repository: `.changeset`, `.github`, `action.yml`, `docs`, `examples`, `kit/config` (with `.tool-versions`) |

`PACKAGE_ROOT` is `astro-aeo/` and `REPO_ROOT` the workspace root one level above it
(`test/repo/roots.test.js` pins that). Tests take the same roots through
[`test/setup/paths.js`](../test/setup/paths.js).

Only `paths.mjs` may find a root from its own location. No other file under `ops/`, `release/`,
`benchmarks/` or `testing/` may count `..` from `import.meta.url`; `test/repo/roots.test.js` fails
on any line that does. (Imports such as `'../src/engine/config/config.js'` are ordinary module
imports and are allowed.)

## Generators

Run them from any directory.

| Script | What it does | Called by |
| --- | --- | --- |
| `generate-schema.mjs` | Writes every JSON schema in `schema/` | `pnpm run schema:generate` |
| `check-schema.mjs` | Fails when a committed schema in `schema/` differs from what the generators produce | `pnpm run schema:check`; release:check, quick and full |
| `schema-definition.mjs` | Builds the configuration schema, `astro-aeo.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `audit-report-schema.mjs` | Builds `audit-report-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `src/commands/audit/report.test.js` |
| `analytics-schema.mjs` | Builds `analytics-event-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rag-schema.mjs` | Builds `rag-record-v1.schema.json` and `rag-index-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `report-schemas.mjs` |
| `report-schemas.mjs` | Builds the report, page snapshot and processing trace schemas | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rule-docs.mjs` | `renderRuleDocs`: renders `docs/rules.md` from the audit rule registry | Imported by `generate-rule-docs.mjs`, `src/commands/audit/rules.test.js` (which fails when `docs/rules.md` is stale) |
| `generate-rule-docs.mjs` | Writes `docs/rules.md` | By hand: `node ops/generators/generate-rule-docs.mjs` in `astro-aeo/` (the header of `docs/rules.md` spells the command from the repository root) |

| Command | Does |
| --- | --- |
| `pnpm run schema:generate` | Regenerates the JSON schemas in `schema/` |
| `pnpm run schema:check` | Fails if a committed schema is stale |

## Helpers

| Script | What it does | Called by |
| --- | --- | --- |
| `paths.mjs` | `PACKAGE_ROOT` and `REPO_ROOT`, found by walking up to a marker file | Imported by the scripts, the benchmarks and `test/setup/paths.js` |
| `entry.mjs` | `isEntryPoint`: whether a module is the script Node started, comparing real paths so a linked checkout still runs | Imported by `compatibility-report.mjs`, `package-smoke.mjs` |
| `import-closure.mjs` | Lists the files a set of entries reaches, read with the TypeScript parser | Imported by `package-smoke.mjs`, `test/repo/architecture.test.js` |
| `process-tree.mjs` | Starts a child in its own process group and stops the whole tree | Imported by `run-release-benchmark.mjs`, `test/adapters/helpers.js`, `test/examples/emdash.test.js` |

## Testing scripts and commands

| Script | What it does | Called by |
| --- | --- | --- |
| `check-migration-docs.mjs` | Fails unless the README's "Migrating to 2.0" section names every removed 1.0 key in `LEGACY_MOVES` and its canonical path | release:check, quick and full |
| `check-example-links.mjs` | Fails unless every folder under `examples/` is a workspace member whose plain `astro-aeo` range resolves to this working tree (`astro-aeo/`) in `pnpm-lock.yaml` and in its `node_modules`, not to a registry copy | release:check, quick and full; `test/examples/examples.test.js` |
| `check-runtime-version.mjs` | `checkRuntimeVersion`: the installed Deno or Bun must equal its exact pin in the repository's `kit/config/.tool-versions` | Imported by `test/adapters/runtime.test.js` |
| `test-node-server-compat.mjs` | Builds the Node adapter fixture and checks a real Node server under a base path, for one trailing-slash mode or all three (`--trailing-matrix`) | `pnpm run test:compat:node`; `pnpm run test:trailing` (release:check full); `X1-Node-Compat.yml` |

Run the commands from the repository root, where each script delegates to the package with
`pnpm --filter astro-aeo run <script>`, or inside `astro-aeo/`. The Biome and Changesets commands
exist only at the root, because they cover the whole repository.

| Command | Does |
| --- | --- |
| `pnpm test` | The `unit` Vitest project: colocated unit, CLI and build e2e tests, plus `test/repo/` and `test/e2e/` |
| `pnpm test path/to/file.test.js` | One file of the `unit` project |
| `pnpm run test:watch` | The `unit` project in watch mode |
| `pnpm run test:dev` | Dev-server e2e tests (`*.dev.test.js`, starts `astro dev`) |
| `pnpm run test:ssr` | Adapter e2e tests (`*.ssr.test.js`, builds and boots `@astrojs/node`) |
| `pnpm run test:adapters` | Builds the five adapter fixtures, then runs the request contract on Node, workerd, Deno and Bun |
| `pnpm run test:edge` | The Cloudflare edge handler in workerd |
| `pnpm run test:examples` | Builds and audits every project in `examples/` |
| `pnpm run test:trailing` | Trailing-slash matrix under a base path on the Node adapter |
| `pnpm run typecheck` | `tsc` over the source JSDoc (`src/tsconfig.json`) |
| `pnpm run test:types` | Public declarations on TypeScript 5.5 (`test/fixtures/consumers/types-consumer`) |
| `pnpm run test:types:js` | The same for a JavaScript consumer (`test/fixtures/consumers/js-consumer`) |
| `pnpm run test:starter` / `typecheck:starter` | The starter tool's `node:test` suite and its types (root only: they delegate to `create-astro-aeo`) |
| `pnpm run create` | Runs the starter tool, `bundles/create-astro-aeo/`, to scaffold a project from an example: `pnpm run create -- ../my-site --template blog` (root only) |
| `pnpm run format` / `lint` / `check` | Biome over the whole repository (root only): format in place, report lint violations, and the check CI enforces (formatting, lint errors and warnings) |

The Vitest projects are described in [`test/README.md`](../test/README.md).
