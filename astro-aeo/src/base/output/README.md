# Output: the build's artifact writer

This feature has no user-facing behavior of its own; this README is for maintainers.

## What it does

Every file Astro-AEO adds to a build (Markdown companions, `llms.txt`, `llms-full.txt`,
`robots.txt`, the domain profile, the URL map, the sitemap alias, the edge manifest and plugin
artifacts) reaches the output directory through this writer. A generator hands over a claim. The
writer decides which claim wins against other claims, the project's own routes, `public/` and
files already on disk, then commits every accepted file in one transaction and records what it
wrote in a private ownership ledger, so a later build can refresh or remove exactly those files.
`artifact-path.js` holds the exact-pathname rule that configuration and request-time code share.

## Working on this code

### File map

| File | Zone | Role |
| --- | --- | --- |
| `artifact-path.js` | edge-safe | `assertExactPathname`, `exactPathnameIdentity` and `matchesExactPathname`: the one canonical spelling of a configured artifact pathname |
| `build/artifacts.js` | Node | Facade: `createArtifactWriter`, the `Artifact` and `ArtifactOwner` types, and re-exports. Callers import only this file |
| `build/deferred-writer.js` | Node | The writer the build uses: collects claims, arbitrates, commits in one transaction, redacts, settles. Defines `ArtifactValidationError` |
| `build/immediate-writer.js` | Node | Writes each artifact at once, for callers that do not ask for `deferred` (for example `src/engine/integration/sitemap-finalizer.js`) |
| `build/claim-resolution.js` | Node | `resolveClaimSet`: arbitrates every claim against its peers, project routes, `public/` and existing output |
| `build/stale-outputs.js` | Node | Finds outputs the prior ledger recorded that this build no longer claims, and the ledger a read-only build keeps |
| `build/ownership.js` | Node | The ownership manifest: path, version, output-root digest, reading, ETags, safe recorded paths, and the build a ledger names (`readRecordedBuild`, `readRecordedOutputFolder`: the default folder of `audit`, `doctor`, `report` and `indexnow prepare`, and the default base of `audit`). The base is read decoded (`/caf%C3%A9/` is the folder `café`); one with a malformed escape, or with an empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL, is not appended, and a folder that is missing or has a link at or below the project is refused |
| `build/transaction.js` | Node | `commitFileTransaction`: staged writes and deletes with rollback |
| `build/writer-content.js` | Node | `OWNER_ORDER`, owner normalization and labels, content snapshots |
| `build/writer-paths.js` | Node | Served-path, base, label and filesystem helpers, and the route pattern matcher |

The build creates the deferred writer in `src/engine/integration/build-stages/writer.js`.
`src/commands/doctor/fix/fix.js` also uses `commitFileTransaction`, and the audit, doctor and
reports features read the ownership manifest through `build/ownership.js`.

### Allowed imports

`output` may import only `shared` (see the
[import table](../../README.md#which-feature-may-import-which)). Nine features import it:
`discovery`, `edge`, `plugins`, `serving`, `audit`, `reports`, `doctor`, `config` and `integration`.

`build/` is in the Node zone. `artifact-path.js` is edge-safe and sits in the import closure of
all three static edge providers (`src/request/edge/cloudflare.js`, `netlify.js`, `vercel.js`). Those
closures must stay under 12 files and inside the `edge`, `output` and `shared` features, because
an edge build pays for every file on each cold start. `artifact-path.js` imports only
`src/base/shared/match.js`; do not give it more imports.

### Invariants

- `src/base/output/build/artifacts.js` is the single output writer and arbitrates collisions with
  other generators, project routes, `public/`, and existing destinations. Keep its policies and
  user-visible messages stable. `build/artifacts-messages.test.js` pins every message no other
  test names verbatim, through the facade only.
- Owners are the names in `OWNER_ORDER` (`build/writer-content.js`): `dotmd`, `llmsTxt`,
  `llmsFullTxt`, `robotsTxt`, `domainProfile`, `urlMap`, `sitemapAlias`, `edgeManifest`.
  Collision arbitration walks that table, and the compatibility report reads it as the
  "artifact owners" surface, so removing or renaming an owner is a reported removal.
- The edge manifest is the core artifact `edgeManifest`. Its body comes from a `produce`
  callback the deferred writer runs after ownership resolution and before anything hashes it.
  That callback is core only: plugin envelopes keep a string body.
- Public RAG and gzip use the ordinary output writer.
- The ownership manifest is `.astro/aeo-cache/ownership-v1.json`, version 1, written with mode
  `0600`. It must not disclose an absolute build path: it stores a digest of the output root,
  enough to keep ownership from one `outDir` from authorizing writes in another. A malformed or
  future manifest never grants overwrite or delete authority, and a path recorded in a previous
  manifest is never trusted for filesystem resolution.
- With `staleDeletion` off (the processing cache is locked or invalid), stale outputs from the
  prior ledger are kept and stay in the ledger for a later build. The conditions under which a
  stale file is deleted are described in the [processing cache README](../cache/README.md).
- `commitFileTransaction` stages every write fully before a destination is moved. Individual
  moves are atomic; a process kill between moves is outside this guarantee. On a caught error it
  rolls back, and the deferred writer keeps the last successful manifest.
- A failed commit is final. The failure has already released the build's locks, so a later
  `commit()` or `report()` rethrows the same error (or `AggregateError`) without running again.
- `abort(error)` ends a deferred writer that will never commit, for a build that failed after the
  writer was created. It takes the failed-commit path: only the staged redactions are applied
  (never the other transforms, artifacts or private state), a redaction that fails is reported as
  `artifact-redaction-failed`, the writer settles once with `{ committed: false }`, and it throws
  `error` (an `AggregateError` when a redaction failed). After it, `commit()` and `report()`
  rethrow that failure. On a writer that already committed or settled, `abort` only rethrows
  `error`. The immediate writer has nothing pending, so its `abort` only rethrows.
- Preserve destination overlap diagnostics and transaction safety when optimizing ancestry
  checks.
- Output order (ownership manifest groups, owner counts, claimant order) uses the pinned English
  collation (`compareEnglish` in `src/base/shared/compare.js`), never the machine's locale.

### Tests

| Test | Covers |
| --- | --- |
| `artifact-path.test.js` | Exact pathname spellings |
| `build/artifacts.test.js` | Arbitration, routes, `public/`, runtime claims, the ownership manifest, stale cleanup, rollback |
| `build/artifacts-messages.test.js` | Every writer message, logger line, thrown error and `onSettled` call |
| `build/transaction.test.js` | `commitFileTransaction`: staging, duplicate and overlapping destinations, symlinks, modes, rollback |

Run them with `pnpm test src/output`. Generators exercise the writer through their own tests,
for example `src/content/markdown/build/dotmd.test.js`, `src/discovery/build/url-map.test.js` and
`src/discovery/sitemap/build/sitemap-finalize.test.js`.
