# Releasing

How a change becomes an npm release today: changesets, the release check, the compatibility report,
the tarball check, the benchmarks, the release evidence record, and the tag that publishes. Only
`astro-aeo` is published; the starter `create-astro-aeo` is a private repository tool. This folder
holds the scripts of that flow and their tests (a one-line summary of each is in
[Scripts](#scripts)), and [`evidence/`](evidence/README.md) holds one record per release. For the
test suites themselves see the [test README](../testing/README.md). Paths that start with `src/`,
`schema/`, `fixtures/`, `release/`, `benchmarks/`, `testing/` or `ops/` are relative to `astro-aeo/`;
the shared `kit/config/` bases are at the repository root.

## Roles

- **Contributors** add a changeset with every change to the published package and run
  `pnpm run release:check -- --quick` before handing off.
- **The maintainer** versions the release, writes its evidence record, merges to `main` and pushes
  the version tag. The tag starts the npm publication; nothing else publishes to npm. Afterwards
  the maintainer creates the GitHub Release that moves the action's
  [Marketplace listing](#the-github-marketplace-listing) to the new version.

Never run two full release gates on one machine at the same time. Their servers bind fixed
loopback ports (the release benchmark uses 4581 and 4582, the adapter runtime suites 4513 and 4571
to 4574, the workerd edge suite 4584, the `ssr` suites 4462 and 4463, and the Node compatibility
script 4590 upward), and their builds write into the same fixture output folders.

## Changesets

The repository uses [Changesets](https://github.com/changesets/changesets) to collect release notes
and decide the next version. Create one with `pnpm changeset`. Its summary should explain the
outcome for users rather than list files.

A change needs a changeset when it touches a file that ships. `changedFilePatterns` in
[`.changeset/config.json`](../../.changeset/config.json) defines that set:

| Counts | Does not count |
| --- | --- |
| `src/**`, `schema/**`, `package.json`, `README.md`, `LICENSE` | `**/*.test.js`, `**/*.test.ts`, `src/tsconfig.json`, the three maintainer notes (`src/README.md`, `src/base/output/README.md`, `src/base/shared/README.md`), and everything outside those paths (`release/`, `benchmarks/`, `testing/`, `fixtures/`, `ops/`, `docs/`, `CHANGELOG.md` in the package; the root `docs/`, `examples/`, `.github/` and every other file outside the package) |

Changesets matches the patterns against paths relative to each workspace member, so `src/**`
covers `astro-aeo/src/**`. The root manifest, the starter and the examples are private
members: `privatePackages` keeps Changesets from versioning or tagging them, and their changes
never need a changeset, even where a path such as `bundles/create-astro-aeo/src/cli.js` matches a
pattern (`release/check-changesets.test.js` proves it with the Changesets tooling). A
feature README under `src/` ships in the tarball, so editing one counts. So does an edit of
the root `README.md` (the README GitHub shows on the repository's front page) or the root
`LICENSE`: the package ships their synced copies, `pnpm run readme:sync` must copy the change into
the package, and the release gate fails until it does. The patterns name the package's
`README.md`, the copy, so the edit needs a changeset even though the root files themselves are
outside them. The three maintainer notes do not ship and do not count.
Documentation, tests and internal maintenance may use an empty changeset (`pnpm changeset --empty`)
only when CI explicitly requires one.

The patterns mirror `files` in `astro-aeo/package.json`, and
`release/check-changesets.test.js` fails when the two lists disagree.

`release/check-changesets.mjs --since <ref>` (also `pnpm run changeset:check`, against
`origin/main`) passes when `changeset status` finds every counted change covered and, when a
file that ships changed since the ref, a changeset added since then releases `astro-aeo`.
`changeset status` alone accepts any new changeset, an empty one included, so the script reads
its release plan (`--output`, written to a temporary folder) and fails when shipped files changed
but every new changeset is empty; the message names the files. "Ships" here is what the `files`
list in `astro-aeo/package.json` packs (its negations included) plus the root `README.md` and
`LICENSE`, the sources of the synced copies. `files` does not pack `astro-aeo/package.json`, so
the script compares it with the base's manifest in the same folder: it ships when any top-level key
other than `version`, `devDependencies` and `scripts` (`name` included) was added, removed or
changed. A change to only those
three keys, a test, a maintainer note or tooling still passes with an empty changeset. An already-versioned release
passes too: no pending changeset files (or only empty ones, for shipped changes), a
`package.json` version above the base's, and a `## <version>` heading in `CHANGELOG.md` that the
base does not have. CI runs it on pull requests against the pull request's base branch; the
release check runs it against `origin/main`.

## The release check

`pnpm run release:check` runs [`release/release-check.mjs`](release-check.mjs).
It runs its steps one after another from the package folder (`astro-aeo/`; the Biome step
from the repository root, so it covers everything) and stops at the first failure. Options
(pass them after `--`):

| Option | Effect |
| --- | --- |
| `--quick` | The short gate below |
| `--skip-performance` | Full gate without the two performance steps |
| `--require-clean` | Refuse to start unless `git status --porcelain --untracked-files=all` is empty |
| `--tag <tag>` | Release metadata must agree with this tag |
| `--require-tag` | A tag is required, the changeset coverage step is skipped, and the release metadata check becomes strict (see [release evidence](#release-evidence)) |
| `--compat-report` | The last step writes the compatibility report instead of only checking it |

Both modes start with these steps:

| Step | Command | What it protects |
| --- | --- | --- |
| Formatting and lint rules | `pnpm run check` | Biome finds no formatting difference, lint error or lint warning. Fix with `pnpm run format`; see [lint and format](../testing/README.md#lint-and-format). |
| Configuration schema freshness | `ops/generators/check-schema.mjs` | Every committed `schema/*.json` equals its generator's output, the configuration schema covers every resolved option, and its defaults match `resolveConfig()`. Fix with `pnpm run schema:generate`; never hand-edit the schema files. |
| Migration documentation freshness | `testing/checks/check-migration-docs.mjs` | The "Migrating to 2.0" section of the root `README.md` names both sides of every removed 1.0 key. |
| Examples link the working tree | `testing/checks/check-example-links.mjs` | Every folder under `examples/` is a workspace member whose plain `astro-aeo` range resolves to `astro-aeo/` in the lockfile and in its `node_modules`, so `test:examples` never tests a registry copy. |
| Package README and LICENSE match their sources | `release/sync-package-readme.mjs --check` | `astro-aeo/README.md` is the root `README.md` with its relative links re-based for the package folder and its images addressed absolutely, and `LICENSE` a byte copy of the root's. Fix with `pnpm run readme:sync`. |
| Changeset coverage | `check-changesets.mjs --since origin/main` | See [changesets](#changesets). Skipped with `--require-tag`. |
| Release metadata | `release/check-release-metadata.mjs` | `package.json` holds a publishable SemVer version (SemVer 2.0.0: no leading zeros in numeric identifiers, no `+build` metadata), `CHANGELOG.md` has an exact `## <version>` heading, and a given tag equals the version. |
| Current TypeScript declarations | `pnpm run typecheck` | JSDoc types across `src/` |
| Oldest supported TypeScript consumer | `pnpm run test:types` | The declarations on TypeScript 5.5 |
| JavaScript/JSDoc consumer | `pnpm run test:types:js` | The declarations from checked JavaScript |
| Unit, CLI, and static build tests | `pnpm test` | The default suite, golden builds included |
| Starter types | `pnpm run typecheck:starter` (repository root) | JSDoc types across `bundles/create-astro-aeo/src/` |
| Starter CLI and scaffolding tests | `pnpm run test:starter` (repository root) | The starter's `node:test` suite, which scaffolds every example (see [the starter tool](../testing/README.md#the-starter-tool)) |

The quick gate then runs:

| Step | Command | What it protects |
| --- | --- | --- |
| Packed tarball contents | `package-smoke.mjs --inspect-only` | [The tarball check](#the-tarball-check) without the install |
| Compatibility report against the previous release | `compatibility-report.mjs --check` | [The compatibility report](#the-compatibility-report) |

The full gate first requires `package.json` to define every script it calls, then runs:

| Step | Command | What it protects |
| --- | --- | --- |
| Development-server contract | `pnpm run test:dev` | `astro dev` behavior |
| Node adapter contract | `pnpm run test:ssr` | On-demand serving on a real Node server |
| Base-path trailing-slash matrix | `pnpm run test:trailing` | `always`, `never` and `ignore` under a base path |
| Adapter build matrix | `pnpm run test:adapters:build` | Five provider builds and their artifacts |
| Adapter local-runtime matrix | `pnpm run test:adapters:runtime` | The request contract on Node, workerd, Deno and Bun |
| Static edge handler in workerd | `pnpm run test:edge` | The Cloudflare edge handler in a real runtime |
| Examples build and audit clean | `pnpm run test:examples` | Every example builds and audits with no errors |
| Offline audit of 10,000 pages | `pnpm run benchmark:audit` | Audit time and heap ceilings, and identical bytes across two runs |
| Adapter bundle baselines | `benchmarks/build-benchmark-baselines.mjs` | Builds the Node and Cloudflare fixtures without Astro-AEO, for build output deltas |
| Packed tarball install and Astro build | `package-smoke.mjs` | [The tarball check](#the-tarball-check), installed from the tarball |
| Git dependency install and Astro build | `package-smoke.mjs --git` | The same, installed from the committed `HEAD` as a git dependency with pnpm's subdirectory selector (`#<commit>&path:/astro-aeo`), the only form that installs a workspace member from git |
| Starter scaffolds, builds and audits | `starter-smoke.mjs` | [The starter end to end](#the-starter-end-to-end): `blog` and `starlight` scaffolded by the starter from the working tree, installed outside the repository with the packed `astro-aeo`, built and audited with no errors |
| IndexNow live transport smoke | `release/indexnow-network-smoke.mjs` | The IndexNow transport against real DNS and TLS |
| Paired project and warm-cache evidence | `pnpm run benchmark:projects` | See [benchmarks](#benchmarks). Skipped with `--skip-performance`. |
| Performance safety ceilings | `benchmarks/run-release-benchmark.mjs` | See [benchmarks](#benchmarks). Skipped with `--skip-performance`. |
| Compatibility report against the previous release | `compatibility-report.mjs --check` | [The compatibility report](#the-compatibility-report) |

With `--compat-report`, the last step of either mode runs `compatibility-report.mjs --sizes`
instead of `--check`.

The adapter local-runtime step needs exactly the Deno and Bun versions that
`kit/config/.tool-versions` pins (`testing/check-runtime-version.mjs` checks them before their
suites run), so a local full gate fails when the machine's Deno or Bun is another version, for
example after Homebrew moves past the pin. Download that version's official release binary, check
its SHA-256 against the checksum published with it, and put its folder first on `PATH` for the run.

## The compatibility report

[`release/compatibility-report.mjs`](compatibility-report.mjs)
compares what a consumer sees in the working tree with a release tag (default `DEFAULT_BASE`,
currently `2.3.0`; override with `--base <tag>`). It reads each tree through its own
`package.json` and compares these surfaces: `exports`, `bin`, dependency names, peer dependencies,
`engines`, exported declaration names per subpath, configuration schema paths, CLI commands, audit
rule IDs and artifact owners. Every surface is keyed by public name, not by file, so moving a file
shows up only as a retargeted `exports` or `bin` entry.

Additions always pass. A removal must match `EXPECTED_REMOVALS` and a changed value must match
`EXPECTED_CHANGES`, both in the script; anything else is an unexpected difference and fails.
`MEMBER_LEVEL_NOTES` records member-level declaration changes by hand, because the diff sees only
exported names.

| Invocation | Effect |
| --- | --- |
| `--check` | Compare and exit non-zero on an unexpected difference. Writes nothing. Used by both gates. |
| `--print-changes` | Print every removal and change from the base in the shape of the two tables, to review and paste. Writes nothing. |
| (neither) | Write `release/evidence/<version>-compatibility-report.md` and `.json`, including the steps the current `release:check` run passed and the byte-parity results, then fail on an unexpected difference or a failed parity test |
| `--run-parity` | Run the byte-parity tests (`golden-output.e2e.test.js` and `config-compat.e2e.test.js` in `src/engine/integration/`) itself instead of reading the gate's result |
| `--sizes` | Pack the working tree and read the base release's size from npm |

`pnpm run compat:report` runs it with `--run-parity --sizes`.

The tables describe differences from `DEFAULT_BASE`, which is the latest release tag. Once a
release that made the listed changes becomes the base, those entries no longer differ and the
tables go back to empty; earlier lists stay in git history and in that release's report.
`release/compatibility-report.test.js` pins `DEFAULT_BASE` and the current tables, so
update it in the same change.

## The tarball check

[`release/package-smoke.mjs`](package-smoke.mjs) packs the
package with `npm pack` and checks its size and contents. The required contents are derived from
code, not from a hand-written list:

- every `exports` and `bin` target, plus `package.json`, `README.md` and `LICENSE`;
- every file those reach through relative imports, `import()`, and
  `new URL('<literal>', import.meta.url)`;
- for a computed `new URL('<dir>/' + name + '<suffix>', import.meta.url)`, every tracked file
  matching that pattern.

Forbidden in the tarball: test files, any `tsconfig.json`, the three maintainer notes
(`src/README.md`, `src/base/output/README.md`, `src/base/shared/README.md`), anything under `ops/`,
`release/`, `benchmarks/`, `testing/`, `fixtures/`, `docs/`, `examples/`, `.github/` or `.changeset/` (and a `test/` folder, should one ever return), and any file git does not track.

`files` in `package.json` spells its two root files `./README.md` and `./LICENSE`. The leading
`./` matters: npm turns a plain `README.md` entry into a rule that matches that file name at any
depth, and that rule wins over an exclusion such as `!src/README.md`. Anchored at the package
root, the entry leaves the exclusions alone. `release/package-smoke.test.js` pins the
spelling.

The size ceilings, 1,000,000 bytes packed and 3,000,000 bytes unpacked, live in
[`benchmarks/thresholds.mjs`](../benchmarks/thresholds.mjs) (`packagePackedBytes`,
`packageUnpackedBytes`), with the history of each raise. `--allow-size-overage` turns a size
failure into a warning for diagnosis; the release check never passes it.

`--inspect-only` stops after these checks. Otherwise the script installs the tarball (or, with
`--git`, the committed `HEAD` as a `git+file:` dependency) into a throwaway Astro project, builds
it, checks that authored Markdown survives and that the configuration schema is installed, imports
the published subpaths, and type-checks a TypeScript and a JSDoc consumer on TypeScript 5.5. Set
`AEO_KEEP_PACKAGE_SMOKE=1` to keep the temporary folder.

## The starter end to end

The starter, `bundles/create-astro-aeo/`, is never packed or published: it reads `examples/` in the
clone it runs in. Its `node:test` suite compares every scaffolded example with the files git tracks
(see [the starter tool](../testing/README.md#the-starter-tool)); this step proves that such a
project also works outside the repository, against the package as npm would install it.
[`release/starter-smoke.mjs`](starter-smoke.mjs) packs `astro-aeo`, runs the starter
from the working tree to scaffold `blog` and `starlight` into scratch folders outside the
repository, checks that each pins `astro-aeo` to `^<version in astro-aeo/package.json>`, installs each
with the `astro-aeo` tarball in place of the registry version, and requires `astro build` and
`astro-aeo audit dist` to pass. Set `AEO_KEEP_PACKAGE_SMOKE=1` to keep the scratch folder.

## Benchmarks

The two performance steps measure the current tree against published releases: the project
benchmark against `1.6.0`, the release benchmark against sizes measured from `2.3.0`. Their
ceilings and the comparison rules are documented in
[`benchmarks/README.md`](../benchmarks/README.md); this section is the summary.

- **`pnpm run benchmark:projects`** (`benchmarks/projects.mjs --prepare-baseline --enforce`)
  builds generated Astro projects with the current tree and with a clean, detached checkout of
  the `1.6.0` tag. It creates that checkout as an ignored worktree when it is missing and removes
  only a worktree it created. Warm builds must hit the processing cache for every page, and a
  one-page edit must miss exactly once.
- **`run-release-benchmark.mjs`** rebuilds the Node and Cloudflare adapter fixtures, serves them on
  `127.0.0.1:4581` (Node) and `127.0.0.1:4582` (workerd through `astro preview`), profiles Worker
  startup, then runs `benchmarks/run.mjs --enforce --require-complete`. That run compares with
  `benchmarks/baselines/baseline-2.3.0.json`, a size-only reference measured from a checkout
  whose package bytes equal the published `2.3.0` tarball.

The absolute safety ceilings in `benchmarks/thresholds.mjs` always fail the gate. A relative
regression is a compared metric more than 10 percent above the baseline. Package and build output
byte counts are compared on every runner. Timing, memory, corpus, request and startup metrics are
compared only when the Node version, platform, architecture, CI mode and declared runner class
(`ASTRO_AEO_BENCHMARK_RUNNER`) match the baseline.

A comparable regression fails unless an explanation exists in a pending changeset
(`.changeset/*.md` other than `README.md`) or in the current version's section of `CHANGELOG.md`.
The explanation is the marker below (matched without regard to case) followed by at least 20
characters, counted after collapsing whitespace, up to the next line that starts a list item or a
level 1 to 3 heading:

```text
Benchmark regression explanation: <what grew slower or larger, why, and the accepted tradeoff>
```

Because `changeset version` copies the changeset text into the changelog, an explanation written
in a changeset still counts after versioning. To refresh a baseline after an intentional change of
method, follow the steps in `benchmarks/README.md`; the updater writes only the file its
`--output` names.

## Release evidence

Each release has records under [`release/evidence/`](./evidence/README.md). With
`--require-tag`, the release metadata check also requires:

- no pending changeset files (every changeset consumed by `changeset version`);
- `release/evidence/<version>-semantic-validation.md`, containing:
  - the line `# Astro-AEO <version> semantic validation evidence`;
  - the table row ``| Release | `<version>` |``;
  - the table row `| Overall status | **Passed** |`;
  - no occurrence of the word `Pending`, in any case;
  - a sign-off checklist of `- [x]` items, at least one, all checked.

The check validates the human sign-off record; it does not run the external validators the record
describes. The compatibility report files for the version are written by the report (see
[above](#the-compatibility-report)) and are not required by this check.

## Versioning and the tag

1. Run `pnpm changeset version` at the repository root. It consumes the pending changesets, bumps
   the version in `astro-aeo/package.json` and writes the `## <version>` section of
   `astro-aeo/CHANGELOG.md`, the repository's only changelog. The private
   root, starter, docs site and examples are never versioned. Then run `pnpm run readme:numbers`:
   it writes the new version into the action example (`uses: ZAAI-com/Astro-AEO@<version>`) in
   both places that show it, the "GitHub Action" section of the root `README.md`, which the
   Marketplace listing shows, and the
   ["GitHub Action" section of the audit page](../src/commands/audit/README.md#github-action),
   and syncs the package's README copy. The unit suite fails until it has run
   (`ops/generators/readme-blocks.test.js`).
2. Write `release/evidence/<version>-semantic-validation.md` and complete its sign-off.
   Optionally write the compatibility report with `pnpm run compat:report` or
   `pnpm run release:check -- --compat-report`.
3. Run the full gate: locally with `pnpm run release:check` on an otherwise idle machine, or on a
   fresh GitHub runner by dispatching `W1-Test` manually, whose `release-readiness` job runs
   `release:check -- --require-clean` without publishing.
4. The maintainer merges to `main` and pushes a numeric tag equal to the version, such as
   `2.0.1`, with no leading `v`.
5. Once `W2-Release` (below) has published the version to npm, the maintainer creates the
   GitHub Release for the [Marketplace listing](#the-github-marketplace-listing).

The tag triggers [`W2-Release.yml`](../../.github/workflows/W2-Release.yml) (tags
matching `[0-9]*.[0-9]*.[0-9]*`):

1. `astro-node-runtime` runs
   [`X1-Node-Compat.yml`](../../.github/workflows/X1-Node-Compat.yml), the real
   Node-server contract on the pinned Astro and Node adapter pairs.
2. `publish`, which needs that job, checks out the full history (the project benchmark builds the
   `1.6.0` tag), installs Node, Deno and Bun from `kit/config/.tool-versions`, verifies that npm
   is 11.5.1 or newer, installs with `--frozen-lockfile`, and runs
   `pnpm run release:check -- --tag "$GITHUB_REF_NAME" --require-tag --require-clean` with all four
   adapter runtimes selected.
3. It then runs `npm publish --provenance --access public` in `astro-aeo/`, so only the
   package is published, never a private member (the workspace root, the starter or an example).

The workflow holds no npm token. It has `id-token: write` and publishes through npm Trusted
Publishing over OIDC, with provenance. The trusted publisher configured on npm is bound to this
workflow's file name, so renaming `W2-Release.yml` stops publication until npm is updated.

## The GitHub Marketplace listing

The GitHub Action, `action.yml` at the repository root, is listed on the GitHub Marketplace as
"Astro-AEO" (`https://github.com/marketplace/actions/astro-aeo`). The listing takes its name,
description and icon from `action.yml`, which `testing/checks/action.test.js` pins, and the
release form refuses to publish without a `README.md` at the repository root. The listing shows
the version of the latest GitHub Release published to the Marketplace, so every release repeats
the steps below; without them the listing stays on the previous version. Only the browser can do
this: `gh release create` cannot publish to the Marketplace.

After the tag is pushed and `W2-Release` has published the version to npm:

1. Open `action.yml` on GitHub and click "Draft a release" (the form is also at
   `https://github.com/ZAAI-com/Astro-AEO/releases/new?marketplace=true`).
2. Tick "Publish this Action to the GitHub Marketplace". Both checks, `action.yml` and README,
   must be green. The categories are "Code quality" (primary) and "Continuous integration".
3. Pick the version's tag from the list of existing tags; the form then says "Existing tag".
   Never click "Create new tag" and never type a tag name: `W2-Release.yml` runs the npm release
   on every new version tag, so a tag made in this form would start one.
4. Title `Astro-AEO <version>`. Notes: one sentence, the action example from the
   "GitHub Action" section of the root `README.md`, and a link to the version's changelog at the tag,
   `https://github.com/ZAAI-com/Astro-AEO/blob/<version>/astro-aeo/CHANGELOG.md#<version without dots>`.
   Leave it a full release (not a pre-release), set as the latest release.
5. Publish. The listing updates at once, and the repository's watchers get an email.

To take the action off the Marketplace, edit every release published there and untick its
Marketplace box: GitHub lists the action while any of them is still published. Deleting a release
does not delete its tag; never delete a tag.

## Scripts

Run them from any directory: each takes its roots from [`ops/lib/paths.mjs`](../ops/README.md#finding-the-roots).
Tests sit beside the script they cover as `*.test.js` and run in the `unit` project. "release:check"
below means a step of [`release-check.mjs`](release-check.mjs); "quick" and "full" name its two
modes, described in [the release check](#the-release-check). The scripts that measure performance
are in [`benchmarks/`](../benchmarks/README.md#scripts).

| Script | What it does | Called by |
| --- | --- | --- |
| `release-check.mjs` | Runs the release gate: each step in order, stopping at the first failure | `pnpm run release:check`; `W1-Test.yml` manual run (`--require-clean`); `W2-Release.yml` (`--tag`, `--require-tag`, `--require-clean`) |
| `check-changesets.mjs` | Passes when `changeset status` finds coverage since a Git ref, or when the changesets were already consumed into a new version and its changelog heading | `pnpm run changeset:check`; release:check, quick and full, unless `--require-tag`; `W1-Test.yml` pull request job |
| `sync-package-readme.mjs` | Writes `astro-aeo/README.md` from the repository's root `README.md` with its relative links re-based for the package folder, and `LICENSE` as a byte copy of the root's. An image outside the package folder (the README images in `docs/assets/`) gets its absolute `raw.githubusercontent.com` address on `main`, because npm shows the copy away from the repository; such an image shows on npm once it is on `main`. `--check` fails when a committed copy differs | `pnpm run readme:sync`; release:check, quick and full (`--check`) |
| `check-release-metadata.mjs` | Checks the version is SemVer with an exact `CHANGELOG.md` heading and matches the tag; with `--require-tag`, also no pending changesets and a passed semantic validation record | release:check, quick and full |
| `release-evidence.mjs` | `releaseEvidenceErrors`: validates a `<version>-semantic-validation.md` record (heading, release row, `Passed`, no `Pending`); `EVIDENCE_DIR`: the records folder, `release/evidence/` | Imported by `check-release-metadata.mjs`, `compatibility-report.mjs` |
| `compatibility-report.mjs` | Diffs the published surface of the working tree against a release tag; fails on an unexpected removal or change, or writes the report | release:check, last step (`--check`, or `--sizes` with `--compat-report`); `pnpm run compat:report` |
| `package-smoke.mjs` | Packs the package, checks size and contents against the import closure of every export, then installs the tarball (or a git dependency with `--git`) into a scratch Astro project and builds it | `pnpm run package:smoke`; release:check quick (`--inspect-only`), full (plain and `--git`) |
| `starter-smoke.mjs` | Packs `astro-aeo`, runs the starter (`bundles/create-astro-aeo`, a private repository tool) from the working tree to scaffold `blog` and `starlight` outside the repository, installs them with the packed `astro-aeo`, builds and audits them | release:check full |
| `indexnow-network-smoke.mjs` | Drives the unmodified IndexNow transport against a real origin, the only check with real DNS and TLS | `pnpm run indexnow:smoke`; release:check full |

The commands that run them, from the repository root (each delegates to the package) or inside
`astro-aeo/`:

| Command | Does |
| --- | --- |
| `pnpm run readme:sync` | Writes the package's `README.md` and `LICENSE` from the repository's root `README.md` and `LICENSE`; the release gate checks them |
| `pnpm run changeset:check` | Changeset coverage since `origin/main` |
| `pnpm run package:smoke` | Packs the package, installs it into a scratch Astro project and builds it |
| `pnpm run compat:report` | Writes the compatibility report under `release/evidence/` |
| `pnpm run release:check -- --quick` | The quick release gate; drop `--quick` for the full gate |
