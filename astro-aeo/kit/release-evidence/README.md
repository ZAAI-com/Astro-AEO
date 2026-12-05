# Release evidence

Records of what each release was checked against and what was decided for it. A record
describes the release it names and is never rewritten afterwards.

## Records

Each file is named `<version>-<kind>.<ext>`, for example `2.0.1-semantic-validation.md`.

| Kind | Written by | Read by |
| --- | --- | --- |
| `semantic-validation.md` | The release owner, by hand: the human sign-off for the release, with its gate results | `kit/scripts/release/check-release-metadata.mjs` under `--require-tag` (the tag workflow): the current version's record must exist, carry the heading `# Astro-AEO <version> semantic validation evidence` and a Release row naming the version, report `**Passed**` as overall status and contain no `Pending` (rules in `kit/scripts/release/release-evidence.mjs`) |
| `compatibility-report.md`, `compatibility-report.json` | `kit/scripts/release/compatibility-report.mjs`, through `pnpm run compat:report` or `pnpm run release:check -- --compat-report`: the public surface diffed against the previous release, with gate and size results | Reviewers. The script itself reads no record; the comment on `EXPECTED_REMOVALS` points to the 2.0.0 report for that release's list |
| `decisions.md` | The release owner: a decision ledger (1.6.0, 2.0.0) | Readers of the project README (`docs/README.md`), which links the 1.6.0 ledger |
| `release-preparation.md`, `roadmap-closure.md` | The release owner: one-off records for 1.6.0 and 2.0.0 | Reviewers |

Screenshots, submitted fixtures and gate logs stay local (`.context/` is ignored); a record
lists their hashes instead.

## Never rewritten

A record stays exactly as it was when its release shipped. Do not edit an old record to fix a
link, update a path or reformat it. The Markdown link check
(`test/repo/docs-links.test.js`) treats this folder as history: it skips the links inside
records and does not verify anchors into them.

The consequence is that paths and links inside a record refer to the repository layout at that
release, and some point at places that have since moved. For example,
`1.6.0-release-preparation.md` links `benchmarks/1.6.0-local.json` and
`benchmarks/1.6.0-projects.json`, which now live in `kit/benchmarks/results/`, and
`2.0.0-roadmap-closure.md` names `src/build/incremental.test.js`, now
`src/cache/incremental.test.js`. To follow such a path, read the record at its release tag
(`git show <version>:<path>`) or find where the file went with `git log --follow`.
