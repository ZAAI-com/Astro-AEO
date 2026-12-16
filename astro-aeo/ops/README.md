# Ops: shared helpers and generators

`astro-aeo/ops/` holds what the package's other tool folders share: the generators that write
checked-in files, and the helpers every tool imports. Nothing here is shipped to users: the
package's `files` list ships only `src`, `schema`, `README.md` and `LICENSE`, and the tarball check
in [`release/package-smoke.mjs`](../release/package-smoke.mjs) fails if repository tooling reaches
the packed package. Paths below are relative to `astro-aeo/`.

| Folder | Holds |
| --- | --- |
| `generators/` | The scripts that write `schema/*.json`, `docs/rules.md` and the audit's `src/commands/audit/schema-vocabulary.js`, and the checks that they are fresh |
| `lib/` | The helpers the tools import: the roots, entry-point detection, import closures and process trees |

The rest of the maintainer tooling is sorted by job, one folder each at the package top:

| Folder | Holds |
| --- | --- |
| [`release/`](../release/README.md) | The release gate, the changeset, metadata and tarball checks, the compatibility report, the starter smoke test and the README sync, with the release guide; [`release/evidence/`](../release/evidence/README.md) holds one record per release decision, gate or sign-off, never rewritten |
| [`benchmarks/`](../benchmarks/README.md) | Performance harnesses, their thresholds and committed measurements, and the three scripts that build, run and update the release benchmark |
| [`testing/`](../testing/README.md) | The Vitest config with its seven projects, the helpers tests share, the repository checks (the architecture guard, links, paths, roots, workflows), the runtime version check and the Node server compatibility runner, and the test guide |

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
(`testing/checks/roots.test.js` pins that). Tests take the same roots through
[`testing/paths.js`](../testing/paths.js).

Only `paths.mjs` may find a root from its own location. No other file under `ops/`, `release/`,
`benchmarks/` or `testing/` may count `..` from `import.meta.url`; `testing/checks/roots.test.js` fails
on any line that does. (Imports such as `'../src/engine/config/config.js'` are ordinary module
imports and are allowed.)

## Generators

Run them from any directory.

| Script | What it does | Called by |
| --- | --- | --- |
| `generate-schema.mjs` | Writes every JSON schema in `schema/` | `pnpm run schema:generate` |
| `check-schema.mjs` | Fails when a committed schema in `schema/` differs from what the generators produce, or when the configuration schema does not cover what `resolveConfig()` returns | `pnpm run schema:check`; release:check, quick and full |
| `schema-coverage.mjs` | `assertResolvedSurface` and `assertDefaults`: walk the resolved configuration against the schema (nested objects, the `oneOf` branch the value selects by its `const` properties, array `items`, an object `additionalProperties`) and report undeclared fields (`additionalProperties: true` declares any extra key) and differing defaults | Imported by `check-schema.mjs` |
| `schema-definition.mjs` | Builds the configuration schema, `astro-aeo.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `audit-report-schema.mjs` | Builds `audit-report-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `src/commands/audit/report.test.js` |
| `analytics-schema.mjs` | Builds `analytics-event-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rag-schema.mjs` | Builds `rag-record-v1.schema.json` and `rag-index-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `report-schemas.mjs` |
| `report-schemas.mjs` | Builds the report, page snapshot and processing trace schemas | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rule-docs.mjs` | `renderRuleDocs`: renders `docs/rules.md` from the audit rule registry | Imported by `generate-rule-docs.mjs`, `src/commands/audit/rules.test.js` (which fails when `docs/rules.md` is stale) |
| `generate-rule-docs.mjs` | Writes `docs/rules.md` | By hand: `node ops/generators/generate-rule-docs.mjs` in `astro-aeo/` (the header of `docs/rules.md` spells the command from the repository root) |
| `schema-vocabulary.mjs` | `renderSchemaVocabulary`: reads the installed `schema-dts` declarations with the TypeScript 5.5 compiler API (`typescript-floor`) and renders the schema.org type table of the audit rule `schema.property-outside-domain`, laid out exactly as Biome formats it | Imported by `generate-schema-vocabulary.mjs` and its colocated `schema-vocabulary.test.js` (which fails when the table is stale) |
| `generate-schema-vocabulary.mjs` | Writes `src/commands/audit/schema-vocabulary.js` | By hand after a `schema-dts` upgrade: `node ops/generators/generate-schema-vocabulary.mjs` in `astro-aeo/` |
| `readme-facts.mjs` | `readFacts`: the numbers the READMEs show, each read from the code or the committed file that owns it (audit rules, options of `CONFIG_SHAPE`, JSON-LD components, CLI commands, report formats, the action's inputs, adapters with a fixture, benchmark ceilings, examples, the measured example builds of `benchmarks/results/examples-markdown.json`) | Imported by `generate-readme-blocks.mjs`, `readme-blocks.test.js` |
| `readme-blocks.mjs` | `blocksOf` and `applyBlocks`: which generated blocks each README has (the "In numbers" lines of the front page, the "Numbers and proof" section of every other user-facing README, the action workflow of the front page and the audit page) and how a block is written between its markers, `<!-- generated:<id> -->` and `<!-- /generated:<id> -->` | Imported by `generate-readme-blocks.mjs`, `readme-blocks.test.js` (which fails when a README is stale or lacks a block it owes) |
| `generate-readme-blocks.mjs` | Writes the generated blocks into the READMEs | `pnpm run readme:numbers`, which then runs the README sync |

| Command | Does |
| --- | --- |
| `pnpm run schema:generate` | Regenerates the JSON schemas in `schema/` |
| `pnpm run schema:check` | Fails if a committed schema is stale |
| `pnpm run readme:numbers` | Rewrites the generated numbers and the action workflow in the READMEs, then syncs the package's README copy. Run it after a change to anything a README counts, after `pnpm run measure:examples` and after a version bump |

## Helpers

| Script | What it does | Called by |
| --- | --- | --- |
| `paths.mjs` | `PACKAGE_ROOT` and `REPO_ROOT`, found by walking up to a marker file | Imported by the scripts, the benchmarks and `testing/paths.js` |
| `entry.mjs` | `isEntryPoint`: whether a module is the script Node started, comparing real paths so a linked checkout still runs | Imported by `check-changesets.mjs`, `check-release-metadata.mjs`, `compatibility-report.mjs`, `package-smoke.mjs`, `starter-smoke.mjs`, `sync-package-readme.mjs`, `testing/checks/check-example-links.mjs` |
| `import-closure.mjs` | Lists the files a set of entries reaches, read with the TypeScript parser | Imported by `package-smoke.mjs`, `testing/checks/architecture.test.js` |
| `commands.mjs` | `installedBin`: a package's CLI entry as installed for a project, to spawn with `process.execPath` instead of the `node_modules/.bin` shim (a `.cmd` file on Windows, which needs a shell); `pnpmCommand`: runs the pnpm that started the script by its JavaScript entry (`npm_execpath`) with `process.execPath`, else `pnpm` from PATH; `npmCommand`: runs the npm bundled with the running Node by its JavaScript entry (`npm-cli.js`) with `process.execPath` when the `npm` PATH finds first (on Windows `npm.com`, `npm.exe`, `npm.bat`, then `npm.cmd` per folder) is that same npm, else `npm` from PATH | Imported by `benchmarks/run.mjs`, `benchmarks/projects.mjs`, `build-benchmark-baselines.mjs`, `check-changesets.mjs`, `compatibility-report.mjs`, `package-smoke.mjs`, `release-check.mjs`, `starter-smoke.mjs`, `testing/paths.js` (which re-exports `installedBin`) |
| `process-tree.mjs` | Starts a child in its own process group and stops the whole tree | Imported by `run-release-benchmark.mjs`, `testing/adapter-helpers.js`, `examples/emdash.test.js` |
