# Scripts

Maintainer scripts, grouped by job. Run them from any directory: each takes its roots from
[`lib/paths.mjs`](lib/paths.mjs) (see [`ops/README.md`](../README.md#finding-the-roots)). Tests sit
beside the script they cover as `*.test.js` and run in the `unit` project.

"release:check" below means a step of `ops/scripts/release/release-check.mjs`; "quick" and
"full" name its two modes. The release guide, [`release/README.md`](release/README.md), describes
how a change becomes an npm release: changesets, every step of both gates, the compatibility
report, the tarball check, the benchmarks, the release evidence and the tag.

| Script | What it does | Called by |
| --- | --- | --- |
| **`release/`** | | |
| `release-check.mjs` | Runs the release gate: each step in order, stopping at the first failure | `pnpm run release:check`; `W1-Test.yml` manual run (`--require-clean`); `W2-Release.yml` (`--tag`, `--require-tag`, `--require-clean`) |
| `check-changesets.mjs` | Passes when `changeset status` finds coverage since a Git ref, or when the changesets were already consumed into a new version and its changelog heading | `pnpm run changeset:check`; release:check, quick and full, unless `--require-tag`; `W1-Test.yml` pull request job |
| `sync-package-readme.mjs` | Writes `astro-aeo/README.md` from the repository's `docs/README.md` with its relative links re-based for the package folder, and `LICENSE` as a byte copy of the root's; `--check` fails when a committed copy differs | `pnpm run readme:sync`; release:check, quick and full (`--check`) |
| `check-release-metadata.mjs` | Checks the version is SemVer with an exact `CHANGELOG.md` heading and matches the tag; with `--require-tag`, also no pending changesets and a passed semantic validation record | release:check, quick and full |
| `release-evidence.mjs` | `releaseEvidenceErrors`: validates a `<version>-semantic-validation.md` record (heading, release row, `Passed`, no `Pending`); `EVIDENCE_DIR`: the records folder, `ops/release-evidence/` | Imported by `check-release-metadata.mjs`, `compatibility-report.mjs` |
| `compatibility-report.mjs` | Diffs the published surface of the working tree against a release tag; fails on an unexpected removal or change, or writes the report | release:check, last step (`--check`, or `--sizes` with `--compat-report`); `pnpm run compat:report` |
| `package-smoke.mjs` | Packs the package, checks size and contents against the import closure of every export, then installs the tarball (or a git dependency with `--git`) into a scratch Astro project and builds it | `pnpm run package:smoke`; release:check quick (`--inspect-only`), full (plain and `--git`) |
| `starter-smoke.mjs` | Packs `astro-aeo`, runs the starter (`bundles/create-astro-aeo`, a private repository tool) from the working tree to scaffold `blog` and `starlight` outside the repository, installs them with the packed `astro-aeo`, builds and audits them | release:check full |
| `build-benchmark-baselines.mjs` | Builds the `node-baseline` and `cloudflare-baseline` fixtures, the adapter apps without Astro-AEO | release:check full |
| `run-release-benchmark.mjs` | Rebuilds the Node and Cloudflare adapter fixtures, serves them, and runs the microbenchmark with requests, build output sizes and Worker startup, enforced and complete | release:check full, unless `--skip-performance` |
| `update-benchmark-baseline.mjs` | Writes a committed baseline from a passing benchmark report; needs the report and `--output`, never defaults | `pnpm run benchmark:baseline` |
| **`schema/`** | | |
| `generate-schema.mjs` | Writes every JSON schema in `schema/` | `pnpm run schema:generate` |
| `check-schema.mjs` | Fails when a committed schema in `schema/` differs from what the generators produce | `pnpm run schema:check`; release:check, quick and full |
| `schema-definition.mjs` | Builds the configuration schema, `astro-aeo.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `audit-report-schema.mjs` | Builds `audit-report-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `src/commands/audit/report.test.js` |
| `analytics-schema.mjs` | Builds `analytics-event-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rag-schema.mjs` | Builds `rag-record-v1.schema.json` and `rag-index-v1.schema.json` | Imported by `generate-schema.mjs`, `check-schema.mjs`, `report-schemas.mjs` |
| `report-schemas.mjs` | Builds the report, page snapshot and processing trace schemas | Imported by `generate-schema.mjs`, `check-schema.mjs` |
| `rule-docs.mjs` | `renderRuleDocs`: renders `docs/rules.md` from the audit rule registry | Imported by `generate-rule-docs.mjs`, `src/commands/audit/rules.test.js` (which fails when `docs/rules.md` is stale) |
| `generate-rule-docs.mjs` | Writes `docs/rules.md` | By hand: `node ops/scripts/schema/generate-rule-docs.mjs` in `astro-aeo/` (the header of `docs/rules.md` spells the command from the repository root) |
| **`checks/`** | | |
| `check-migration-docs.mjs` | Fails unless the README's "Migrating to 2.0" section names every removed 1.0 key in `LEGACY_MOVES` and its canonical path | release:check, quick and full |
| `check-example-links.mjs` | Fails unless every folder under `examples/` is a workspace member whose plain `astro-aeo` range resolves to this working tree (`astro-aeo/`) in `pnpm-lock.yaml` and in its `node_modules`, not to a registry copy | release:check, quick and full; `test/examples/examples.test.js` |
| `check-runtime-version.mjs` | `checkRuntimeVersion`: the installed Deno or Bun must equal its exact pin in the repository's `kit/config/.tool-versions` | Imported by `test/adapters/runtime.test.js` |
| `test-node-server-compat.mjs` | Builds the Node adapter fixture and checks a real Node server under a base path, for one trailing-slash mode or all three (`--trailing-matrix`) | `pnpm run test:compat:node`; `pnpm run test:trailing` (release:check full); `X1-Node-Compat.yml` |
| `indexnow-network-smoke.mjs` | Drives the unmodified IndexNow transport against a real origin, the only check with real DNS and TLS | `pnpm run indexnow:smoke`; release:check full |
| **`lib/`** | | |
| `paths.mjs` | `PACKAGE_ROOT` and `REPO_ROOT`, found by walking up to a marker file | Imported by the scripts, the benchmarks and `test/setup/paths.js` |
| `entry.mjs` | `isEntryPoint`: whether a module is the script Node started, comparing real paths so a linked checkout still runs | Imported by `compatibility-report.mjs`, `package-smoke.mjs` |
| `import-closure.mjs` | Lists the files a set of entries reaches, read with the TypeScript parser | Imported by `package-smoke.mjs`, `test/repo/architecture.test.js` |
| `process-tree.mjs` | Starts a child in its own process group and stops the whole tree | Imported by `run-release-benchmark.mjs`, `test/adapters/helpers.js`, `test/examples/emdash.test.js` |

## The release gate

`pnpm run release:check -- --quick` runs, in order: Biome formatting and lint over the whole
repository (`pnpm run check` at the repository root), schema freshness, migration docs freshness,
the example link check, the package README and LICENSE sync check, Changeset coverage, release
metadata, `typecheck`, `test:types`, `test:types:js`, `pnpm test`, the starter's
`typecheck:starter` and `test:starter` (from the repository root), the packed tarball contents
check (`package-smoke.mjs --inspect-only`), and the compatibility check. The full gate (no
`--quick`) replaces the contents check with `test:dev`, `test:ssr`, `test:trailing`, both adapter
projects, `test:edge`, `test:examples`, `benchmark:audit`, the Adapter bundle baselines step, the
tarball and git-dependency installs, the starter's scaffold, build and audit outside the
repository, and the IndexNow smoke, then
`benchmark:projects` and `run-release-benchmark.mjs` (both skipped with `--skip-performance`),
and ends with the same compatibility check. `--require-clean` refuses a dirty worktree first,
and `--tag <tag>` with `--require-tag` makes the metadata step strict and drops the Changeset
step. [The release check](release/README.md#the-release-check) lists every step with what it
protects.

## The compatibility report

`compatibility-report.mjs` compares what a consumer sees (export subpaths, bin, dependencies, peer
dependencies, engines, declarations, configuration schema paths, CLI commands, audit rule IDs and
artifact owners) between the working tree and a release tag (`--base`, default the latest release in
`DEFAULT_BASE`). Every intended difference is listed in the script: `EXPECTED_REMOVALS` for removals
and `EXPECTED_CHANGES` for changed values such as a retargeted export. `--check` fails on anything
unlisted and writes nothing; the release gate runs it this way. `--print-changes` prints every
difference in the shape of those two tables, ready to review and paste. Without either flag it
writes `ops/release-evidence/<version>-compatibility-report.md` and `.json`, with `--run-parity` to
run the byte-parity e2e tests and `--sizes` to compare package sizes with the base release;
`pnpm run compat:report` uses both. See
[the compatibility report](release/README.md#the-compatibility-report) in the release guide.
