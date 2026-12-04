# Releasing

How a change becomes an npm release today: changesets, the release check, the compatibility
report, the tarball check, the benchmarks, the release evidence record, and the tag that
publishes. Two packages are released from one tag: `astro-aeo` and the starter
`create-astro-aeo`. For the test suites themselves see [testing](testing.md).

## Roles

- **Contributors** add a changeset with every change to the published package and run
  `pnpm run release:check -- --quick` before handing off.
- **The maintainer** versions the release, writes its evidence record, merges to `main` and pushes
  the version tag. The tag starts publication; nothing else publishes.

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
| `src/**`, `schema/**`, `package.json`, `README.md`, `LICENSE` | `**/*.test.js`, `**/*.test.ts`, `src/tsconfig.json`, the three maintainer notes (`src/README.md`, `src/output/README.md`, `src/shared/README.md`), and everything outside those paths (`test/`, `kit/`, `CHANGELOG.md` in the package; `docs/`, `recipes/`, `.github/` and every other file outside the package) |

Changesets matches the patterns against paths relative to each workspace member, so `src/**`
covers `packages/astro-aeo/src/**` and `packages/create-astro-aeo/src/**` alike: a change to the
starter's code, `package.json`, `README.md` or `LICENSE` needs a changeset too, and its tests do
not. `kit/scripts/release/check-changesets.test.js` proves both with the Changesets tooling. The
root manifest and the recipes are private members:
`privatePackages` keeps Changesets from versioning or tagging them, and their changes never need
a changeset. A feature README under `src/` ships in the tarball, so editing one counts. So does
an edit of the root `README.md` or `LICENSE`, because `pnpm run readme:sync` must copy it into the
package and the release gate fails until it does. The three maintainer notes do not ship and do
not count. Documentation, tests and internal maintenance may use an empty
changeset (`pnpm changeset --empty`) only when CI explicitly requires one.

The patterns mirror `files` in `packages/astro-aeo/package.json`, and
`kit/scripts/release/check-changesets.test.js` fails when the two lists disagree.

**Recipes and the starter.** The starter ships every recipe as a template, but the templates are
generated at pack time and never committed, so no pattern sees a recipe change. When a recipe
change should reach people who scaffold with `npm create astro-aeo@latest`, add a changeset by hand
(`pnpm changeset`, choose `create-astro-aeo`) that says what changed in the template.

**One version for both packages.** `fixed: [["astro-aeo", "create-astro-aeo"]]` in
`.changeset/config.json` makes the two packages one fixed group: a changeset for either bumps both
to the same version, and `changeset version` writes both changelogs. The release metadata check
fails when the two `package.json` versions differ.

`kit/scripts/release/check-changesets.mjs --since <ref>` (also `pnpm run changeset:check`, against
`origin/main`) passes when `changeset status` finds every counted change covered. When it does
not, it still passes for an already-versioned release: no pending changeset files, a
`package.json` version above the base's, and a `## <version>` heading in `CHANGELOG.md` that the
base does not have. CI runs it on pull requests against the pull request's base branch; the
release check runs it against `origin/main`.

## The release check

`pnpm run release:check` runs [`kit/scripts/release/release-check.mjs`](../../packages/astro-aeo/kit/scripts/release/release-check.mjs).
It runs its steps one after another from the package folder (`packages/astro-aeo/`; the Biome step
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
| Formatting and lint rules | `pnpm run check` | Biome finds no formatting difference, lint error or lint warning. Fix with `pnpm run format`; see [testing](testing.md#lint-and-format). |
| Configuration schema freshness | `kit/scripts/schema/check-schema.mjs` | Every committed `schema/*.json` equals its generator's output, the configuration schema covers every resolved option, and its defaults match `resolveConfig()`. Fix with `pnpm run schema:generate`; never hand-edit the schema files. |
| Migration documentation freshness | `kit/scripts/checks/check-migration-docs.mjs` | The README's "Migrating to 2.0" section names both sides of every removed 1.0 key. |
| Recipes link the working tree | `kit/scripts/checks/check-recipe-links.mjs` | Every folder under `recipes/` is a workspace member whose plain `astro-aeo` range resolves to `packages/astro-aeo` in the lockfile and in its `node_modules`, so `test:recipes` never tests a registry copy. |
| Package README and LICENSE match the root | `kit/scripts/release/sync-package-readme.mjs --check` | `packages/astro-aeo/README.md` is the root README with its relative links re-based, and `LICENSE` a byte copy. `packages/create-astro-aeo/LICENSE` is a byte copy too (the starter's README is its own text). Fix with `pnpm run readme:sync`. |
| Changeset coverage | `check-changesets.mjs --since origin/main` | See [changesets](#changesets). Skipped with `--require-tag`. |
| Release metadata | `kit/scripts/release/check-release-metadata.mjs` | `package.json` holds a publishable SemVer version, `CHANGELOG.md` has an exact `## <version>` heading, a given tag equals the version, and `packages/create-astro-aeo/package.json` has the same version. |
| Current TypeScript declarations | `pnpm run typecheck` | JSDoc types across `src/` |
| Oldest supported TypeScript consumer | `pnpm run test:types` | The declarations on TypeScript 5.5 |
| JavaScript/JSDoc consumer | `pnpm run test:types:js` | The declarations from checked JavaScript |
| Unit, CLI, and static build tests | `pnpm test` | The default suite, golden builds included |
| Starter types | `pnpm run typecheck:starter` (repository root) | JSDoc types across `packages/create-astro-aeo/src/` |
| Starter CLI and scaffolding tests | `pnpm run test:starter` (repository root) | The starter's `node:test` suite, which scaffolds every recipe (see [testing](testing.md#the-starter-package)) |

The quick gate then runs:

| Step | Command | What it protects |
| --- | --- | --- |
| Packed tarball contents | `package-smoke.mjs --inspect-only` | [The tarball check](#the-tarball-check) without the install |
| Starter tarball contents | `starter-smoke.mjs --inspect-only` | [The starter tarball](#the-starter-tarball) without the scaffold, install and build |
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
| Recipes build and audit clean | `pnpm run test:recipes` | Every recipe builds and audits with no errors |
| Offline audit of 10,000 pages | `pnpm run benchmark:audit` | Audit time and heap ceilings, and identical bytes across two runs |
| Adapter bundle baselines | `build-benchmark-baselines.mjs` | Builds the Node and Cloudflare fixtures without Astro-AEO, for bundle deltas |
| Packed tarball install and Astro build | `package-smoke.mjs` | [The tarball check](#the-tarball-check), installed from the tarball |
| Starter tarball scaffolds, builds and audits | `starter-smoke.mjs` | [The starter tarball](#the-starter-tarball): `blog` and `starlight` scaffolded from the packed starter, installed with the packed `astro-aeo`, built and audited with no errors |
| Git dependency install and Astro build | `package-smoke.mjs --git` | The same, installed from the committed `HEAD` as a git dependency with pnpm's subdirectory selector (`#<commit>&path:/packages/astro-aeo`), the only form that installs a workspace member from git |
| IndexNow live transport smoke | `kit/scripts/checks/indexnow-network-smoke.mjs` | The IndexNow transport against real DNS and TLS |
| Paired project and warm-cache evidence | `pnpm run benchmark:projects` | See [benchmarks](#benchmarks). Skipped with `--skip-performance`. |
| Performance safety ceilings | `run-release-benchmark.mjs` | See [benchmarks](#benchmarks). Skipped with `--skip-performance`. |
| Compatibility report against the previous release | `compatibility-report.mjs --check` | [The compatibility report](#the-compatibility-report) |

With `--compat-report`, the last step of either mode runs `compatibility-report.mjs --sizes`
instead of `--check`.

## The compatibility report

[`kit/scripts/release/compatibility-report.mjs`](../../packages/astro-aeo/kit/scripts/release/compatibility-report.mjs)
compares what a consumer sees in the working tree with a release tag (default `DEFAULT_BASE`,
currently `2.0.1`; override with `--base <tag>`). It reads each tree through its own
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
| (neither) | Write `docs/release-evidence/<version>-compatibility-report.md` and `.json`, including the steps the current `release:check` run passed and the byte-parity results, then fail on an unexpected difference or a failed parity test |
| `--run-parity` | Run the byte-parity tests (`golden-output.e2e.test.js`, `config-compat.e2e.test.js`) itself instead of reading the gate's result |
| `--sizes` | Pack the working tree and read the base release's size from npm |

`pnpm run compat:report` runs it with `--run-parity --sizes`.

The tables describe differences from `DEFAULT_BASE`, which is the latest release tag. Once a
release that made the listed changes becomes the base, those entries no longer differ and the
tables go back to empty; earlier lists stay in git history and in that release's report.
`kit/scripts/release/compatibility-report.test.js` pins `DEFAULT_BASE` and the current tables, so
update it in the same change.

## The tarball check

[`kit/scripts/release/package-smoke.mjs`](../../packages/astro-aeo/kit/scripts/release/package-smoke.mjs) packs the
package with `npm pack` and checks its size and contents. The required contents are derived from
code, not from a hand-written list:

- every `exports` and `bin` target, plus `package.json`, `README.md` and `LICENSE`;
- every file those reach through relative imports, `import()`, and
  `new URL('<literal>', import.meta.url)`;
- for a computed `new URL('<dir>/' + name + '<suffix>', import.meta.url)`, every tracked file
  matching that pattern.

Forbidden in the tarball: test files, any `tsconfig.json`, the three maintainer notes
(`src/README.md`, `src/output/README.md`, `src/shared/README.md`), anything under `kit/`, `test/`,
`docs/`, `recipes/`, `.github/` or `.changeset/`, and any file git does not track.

`files` in `package.json` spells its two root files `./README.md` and `./LICENSE`. The leading
`./` matters: npm turns a plain `README.md` entry into a rule that matches that file name at any
depth, and that rule wins over an exclusion such as `!src/README.md`. Anchored at the package
root, the entry leaves the exclusions alone. `kit/scripts/release/package-smoke.test.js` pins the
spelling.

The size ceilings, 1,000,000 bytes packed and 3,000,000 bytes unpacked, live in
[`kit/benchmarks/thresholds.mjs`](../../packages/astro-aeo/kit/benchmarks/thresholds.mjs) (`packagePackedBytes`,
`packageUnpackedBytes`), with the history of each raise. `--allow-size-overage` turns a size
failure into a warning for diagnosis; the release check never passes it.

`--inspect-only` stops after these checks. Otherwise the script installs the tarball (or, with
`--git`, the committed `HEAD` as a `git+file:` dependency) into a throwaway Astro project, builds
it, checks that authored Markdown survives and that the configuration schema is installed, imports
the published subpaths, and type-checks a TypeScript and a JSDoc consumer on TypeScript 5.5. Set
`AEO_KEEP_PACKAGE_SMOKE=1` to keep the temporary folder.

## The starter tarball

`create-astro-aeo` ships every recipe as a template, so `npm create astro-aeo@latest` scaffolds
without the network. The templates are not committed: the package's `prepack` script
(`packages/create-astro-aeo/src/pack-templates.js`) writes them into
`packages/create-astro-aeo/templates/` from the files git tracks under `recipes/`, renames each
`.gitignore` to `_gitignore` (npm never packs a file named `.gitignore`), pins every template's
`astro-aeo` dependency to `^<version of packages/astro-aeo>`, turns every relative Markdown link
that leaves the recipe (to a sibling recipe, say) into a `github.com/.../tree/main/...` or
`.../blob/main/...` URL taken from the starter's `repository.url`, and writes `templates/manifest.json`
(name, one-line description from the `recipes/README.md` table, and whether the template needs the
EmDash database step). `postpack` removes the folder again. It is listed in the root `.gitignore`,
so the checkout stays clean even when a pack is interrupted, and Biome, which reads `.gitignore`,
never checks it; `files` in the starter's `package.json` still packs it, because npm does not apply
a parent folder's `.gitignore` to a package's `files`. npm runs both scripts for `npm pack`,
`npm pack --dry-run` and `npm publish`, so never pack or publish the starter with
`--ignore-scripts`: the tarball would have no templates.

[`kit/scripts/release/starter-smoke.mjs`](../../packages/astro-aeo/kit/scripts/release/starter-smoke.mjs)
packs the starter with `npm pack` and checks its contents: the `bin` target and every module it
reaches (the same derivation as [the tarball check](#the-tarball-check)), `README.md`, `LICENSE`,
the manifest, and every file git tracks in each recipe under `templates/<recipe>/`. A test file,
`tsconfig.json`, the pack script, a `.gitignore`, build output or any other file fails it, and so
does a manifest whose `astro-aeo` range is not `^<version of packages/astro-aeo>`. Without
`--inspect-only` it then packs `astro-aeo`, runs the packed starter to scaffold `blog` and
`starlight` into scratch folders, installs each with the `astro-aeo` tarball in place of the
registry version, and requires `astro build` and `astro-aeo audit dist` to pass. Set
`AEO_KEEP_PACKAGE_SMOKE=1` to keep the scratch folder.

## Benchmarks

The two performance steps measure the current tree against the published `1.6.0` release. Their
ceilings and the comparison rules are documented in
[`kit/benchmarks/README.md`](../../packages/astro-aeo/kit/benchmarks/README.md); this section is the summary.

- **`pnpm run benchmark:projects`** (`kit/benchmarks/projects.mjs --prepare-baseline --enforce`)
  builds generated Astro projects with the current tree and with a clean, detached checkout of
  the `1.6.0` tag. It creates that checkout as an ignored worktree when it is missing and removes
  only a worktree it created. Warm builds must hit the processing cache for every page, and a
  one-page edit must miss exactly once.
- **`run-release-benchmark.mjs`** rebuilds the Node and Cloudflare adapter fixtures, serves them on
  `127.0.0.1:4581` (Node) and `127.0.0.1:4582` (workerd through `astro preview`), profiles Worker
  startup, then runs `kit/benchmarks/run.mjs --enforce --require-complete`. That run compares with
  `kit/benchmarks/baselines/baseline-1.6.0.json`, a size-only reference measured from the `1.6.0`
  tag.

The absolute safety ceilings in `kit/benchmarks/thresholds.mjs` always fail the gate. A relative
regression is a compared metric more than 10 percent above the baseline. Package and bundle byte
counts are compared on every runner. Timing, memory, corpus, request and startup metrics are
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
method, follow the steps in `kit/benchmarks/README.md`; the updater writes only the file its
`--output` names.

## Release evidence

Each release has records under [`docs/release-evidence/`](../release-evidence/README.md). With
`--require-tag`, the release metadata check also requires:

- no pending changeset files (every changeset consumed by `changeset version`);
- an exact `## <version>` heading in `packages/create-astro-aeo/CHANGELOG.md` too;
- `docs/release-evidence/<version>-semantic-validation.md`, containing:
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
   the version in `packages/astro-aeo/package.json` and `packages/create-astro-aeo/package.json`
   (one fixed group, so always to the same version) and writes the `## <version>` section of both
   packages' `CHANGELOG.md` (the root `CHANGELOG.md` only points to the `astro-aeo` one). The
   private root and recipes are never versioned.
2. Write `docs/release-evidence/<version>-semantic-validation.md` and complete its sign-off.
   Optionally write the compatibility report with `pnpm run compat:report` or
   `pnpm run release:check -- --compat-report`.
3. Run the full gate: locally with `pnpm run release:check` on an otherwise idle machine, or on a
   fresh GitHub runner by dispatching `W1-Test` manually, whose `release-readiness` job runs
   `release:check -- --require-clean` without publishing.
4. The maintainer merges to `main` and pushes a numeric tag equal to the version, such as
   `2.0.1`, with no leading `v`.

The tag triggers [`W2-Release.yml`](../../.github/workflows/W2-Release.yml) (tags matching
`[0-9]*.[0-9]*.[0-9]*`):

1. `astro-node-runtime` runs [`W-Node-Compat.yml`](../../.github/workflows/W-Node-Compat.yml), the
   real Node-server contract on the pinned Astro and Node adapter pairs.
2. `publish`, which needs that job, checks out the full history (the project benchmark builds the
   `1.6.0` tag), installs Node from `.tool-versions`, Deno and Bun, verifies that npm is 11.5.1 or
   newer, installs with `--frozen-lockfile`, and runs
   `pnpm run release:check -- --tag "$GITHUB_REF_NAME" --require-tag --require-clean` with all four
   adapter runtimes selected.
3. It then runs `npm publish --provenance --access public` in `packages/astro-aeo/`, so only the
   package is published, never the private workspace root.
4. When the repository variable `PUBLISH_CREATE_ASTRO_AEO` is `true`, it runs the same command in
   `packages/create-astro-aeo/`. npm runs the starter's `prepack` there, which bundles the recipes
   as templates (see [the starter tarball](#the-starter-tarball)); never add `--ignore-scripts`.
   Without the variable the step is skipped and the release still succeeds.

The workflow holds no npm token. It has `id-token: write` and publishes through npm Trusted
Publishing over OIDC, with provenance. The trusted publisher configured on npm is bound to this
workflow's file name, so renaming `W2-Release.yml` stops publication until npm is updated.

If the `astro-aeo` publish succeeds and the starter's then fails, rerunning the workflow cannot
help, because `astro-aeo` at that version already exists. Publish the starter by hand from the
tagged commit instead (steps 2 to 4 below).

### Before the starter's first release (owner, once)

npm attaches a Trusted Publisher only to a package that already exists, so the first
`create-astro-aeo` release is published by hand. Until the variable is set, tagged releases publish
`astro-aeo` alone and stay green.

1. Release as usual. The tag publishes `astro-aeo`; the starter's step is skipped.
2. On a machine logged in to npm (`npm whoami`) as an owner, check out the tag, install, and
   publish the starter from its folder:

   ```bash
   git checkout <version>
   pnpm install --frozen-lockfile
   cd packages/create-astro-aeo
   npm publish --access public
   ```

   `prepack` writes `templates/` from `recipes/` and `postpack` removes it; this one manual
   publish has no provenance.
3. On npmjs.com, open `create-astro-aeo`, Settings, Trusted Publisher, and add a GitHub Actions
   publisher: organization or user `ZAAI-com`, repository `Astro-AEO`, workflow filename
   `W2-Release.yml`, no environment. Use the same values as the `astro-aeo` package's publisher.
4. In the GitHub repository, Settings, Secrets and variables, Actions, Variables, add the
   repository variable `PUBLISH_CREATE_ASTRO_AEO` with the value `true`.

From the next tag on, `W2-Release.yml` publishes both packages with provenance.
