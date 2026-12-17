# Build cache

Astro-AEO keeps the results of its work on each page between builds (extraction, page normalization, pure plugin hooks, graphs, token counts and generated files), so the next build redoes only what changed. The cache is on by default and needs no setup.

Read this page to learn where the cache lives, which of its files are private, and how to clear it.

## Example

There is nothing to configure. The first build of the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) fills the cache, and the second build reuses it:

```text
[astro-aeo] astro-aeo: processing cache 0 hit(s), 14 miss(es), 63ms collection time
```

```text
[astro-aeo] astro-aeo: processing cache 12 hit(s), 0 miss(es), 51ms collection time
```

The cache lives in `.astro/aeo-cache`, in your project folder:

```bash
ls .astro/aeo-cache
```

```text
deployment-v1.json
diagnostics-v1.json
ownership-v1.json
pages-v1.json
processing-v1
trace-v1.json
```

## Check it works

Run `astro build` twice. The second build's `processing cache` line reports hits and no misses.

## Options

| Option | Default | What it changes |
|---|---|---|
| `cache.enabled` | `true` | Set `cache.enabled: false` to stop reuse. Every build then does all the work again and stores no results |

The option is listed in the [configuration reference](../../engine/config/README.md). Two declarations decide what else can be reused:

- A plugin hook is reused only when it declares itself pure: see [Plugin API](../../request/plugins/README.md).
- A Markdown renderer is reused only when it is a module, not an inline function, and declares itself pure: see [Markdown renderers](../../content/renderers/README.md).

## What is in the folder, and what is private?

All of it is private. These files are not public artifacts and must not be copied into a deployed output directory. Do not commit them either: keep `.astro/` in your `.gitignore`. The build writes the files readable by your user only (mode `0600`).

| Path | What it holds |
|---|---|
| `processing-v1/` | The reusable results. This is the cache itself, and the only part to delete by hand |
| `ownership-v1.json` | The ownership ledger: the record of which generated files Astro-AEO wrote, so that a later build may replace or remove them |
| `indexnow/` | The IndexNow ledgers, when IndexNow is on |
| `pages-v1.json`, `trace-v1.json` | A snapshot of the pages and a trace of what the build decided. They hold hashes, labels and counts, not page content. The `report` commands read them (see [Reports](../../commands/reports/README.md)) |
| `diagnostics-v1.json` | The diagnostics of the last build |
| `deployment-v1.json` | Facts about the last build, such as the output mode and the adapter, that `doctor`, `audit` and `report inspect` read |
| `rag-v1/` | Private RAG records, when `corpus.rag` is on |

The exported `AeoPageSnapshotV1` and `AeoProcessingTraceV1` types describe the versioned contracts of `pages-v1.json` and `trace-v1.json`.

## How do I clear the cache?

To clear the cache by hand, delete only `.astro/aeo-cache/processing-v1`: deleting all of `.astro/aeo-cache` also discards the artifact ownership and IndexNow ledgers.

```bash
rm -rf .astro/aeo-cache/processing-v1
```

The next build starts from nothing (`0 hit(s)`) and fills the cache again. You need this in two cases:

- **You changed the package without changing its version.** If you edit a git checkout or linked copy without changing its package or declared extension version, clear `processing-v1` before building. Package upgrades and downgrades reset all entries on their own.
- **The cache state is invalid.** A build that finds an invalid state does not use the cache, and an invalid state stays until `.astro/aeo-cache/processing-v1` is deleted.

## Good to know

- **One build at a time.** A lock protects the cache from two builds on the same machine. A build that finds the cache locked or invalid runs without it and changes nothing in it. It also deletes no stale file: stale files are kept, recorded for a later build to remove, and reported once, and IndexNow state does not advance.
- **Locks end by themselves.** A lock ends with the build that holds it (a lock left by a dead process on the same host is reclaimed).
- **Your files win.** Project routes and `public/` files still win. Astro-AEO deletes a stale file only when it wrote that file itself and the file has not changed since.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 1 under `cache`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 2 rule IDs start with `processing-cache-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `processing-cache.js` | `openProcessingCache`: the versioned reuse store under `.astro/aeo-cache/processing-v1` (state index plus content blobs), its keys, invalidation, lock and commit through the artifact writer. Also `canonicalStringify` and `describeProcessingCacheReset`. |
| `stage-cache.js` | `cachedStage` reuses one pipeline stage through any cache with `key`, `get` and `put`; `runCachedPluginStage` does the same for a plugin hook stage; `hasFunction` rules out inputs with no stable identity. |
| `private-lock.js` | The exclusive same-host lock for private state (`acquirePrivateLock`) and read-only inspection of a lock (`inspectPrivateLock`, `readPrivateLock`). Also used by IndexNow. |
| `diagnostics.js` | The private `diagnostics-v1.json` manifest: path, serializer, `sanitizeDiagnostics` and an atomic writer. |
| `evidence.js` | `evidenceHash`, the page snapshot (`createPageSnapshot`) and `stageBuildEvidence`, which stages the private `pages-v1.json` and `trace-v1.json`. |
| `deployment-facts.js` | Path and serializer of the private `deployment-v1.json` that `doctor`, `audit` and `report inspect` read. |

Everything here runs at build time or in the CLI, never at request time.

### Allowed imports

`cache` may import only `shared`. It is imported by `page` and `corpus` (only from their `build/`
folders), `discovery` (IndexNow), `audit`, `reports`, `doctor` and `integration`. The whole folder
is in the Node zone: it may use `node:` modules, and no edge-safe file (one built into the user's
server or edge function) may import it, not even the pure `stage-cache.js`. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- The diagnostics manifest `.astro/aeo-cache/diagnostics-v1.json` is versioned and sanitized. It
  copies only selected metadata from a page record (pathname, source strategy and path, extraction
  diagnostics, diagnostics), never source or rendered content, keeps only the declared
  `ExtractionDiagnostics` fields with their declared types, and keeps only well-formed version 1
  diagnostics. It is written with mode `0600`: staged through the build's writer by
  `src/engine/integration/build-stages/writer.js`, or written atomically (temporary file, then
  rename) by `writeDiagnosticsManifest`, which `src/engine/integration/build-done.js` calls.
  Both stay inside the project: the writer through `confineTo`, and `writeDiagnosticsManifest`
  throws, before it creates any folder, when `.astro` or `.astro/aeo-cache` is a symbolic link or
  not a directory at the time of the write (the build then fails as the writer's commit would),
  and creates its uniquely named temporary file with `O_EXCL` and `O_NOFOLLOW`. The folder check
  is a check, not an atomic guarantee against a concurrent process that swaps a folder for a link
  between the check and the write.
- `deployment-v1.json` (mode `0600`, staged by `src/engine/integration/build-stages/writer.js`)
  holds output mode, adapter name, base, build format, trailing slash, negotiation mode, edge
  provider and an ownership digest. Names and modes only, never a path or an environment value.
- `pages-v1.json` and `trace-v1.json` are mode `0600` and share one content-derived `buildDigest`.
  They hold hashes, labels and counts: no source bodies, source locations, URLs or diagnostic
  messages. Trace outcomes and cache reasons are filtered through fixed allowlists. Private RAG
  exports (`src/content/corpus/rag/build/rag-store.js`) stay separate from this evidence and reuse
  the same digest.
- A package version change drops every processing entry. A parser or converter refresh drops only
  the stages that name it. A corrupt state or an unverifiable lock gives a cold, read-only session,
  never an error.
- The processing cache commits through the build's atomic writer. With a complete inventory only
  the entries this build hit or wrote are kept; after an incomplete inventory, untouched entries
  stay. The `blobs` directory is created with mode `0700`; blobs and the state index are staged
  with mode `0600`.
- A stage whose inputs contain a function is never cached (`hasFunction`), because a function has
  no trustworthy persistent identity. A value is stored only when the stage's `validate` accepts
  it; a plugin result is reused only when it was not isolated or dropped and carried no
  diagnostics.
- A lock is claimed by an atomic `linkSync` from a private temporary file. A stale lock (same host,
  proven-dead PID) is reclaimed only inside a `${path}.reclaim` mutex created with `O_EXCL`; a
  foreign-host lock is never reclaimed. A mutex left behind blocks reclamation but not ordinary
  claim and release: the lock fails closed.

What is cached and what is reused:

- Build processing uses independent versioned extraction, page normalization, pure plugin transformation, graph, tokenization, and artifact entries under `.astro/aeo-cache/processing-v1`. Each stage keys its relevant content, configuration, producer, and declared extension versions. HTTP cache policy does not invalidate extraction.
- Tokenization keys the tokenizer identity, options, and normalized text; locale text and section chunks depend on their own participating pages, while global corpora depend on the full participating inventory. The built-in counter's intermediate chunk candidates are not stored, only the counts of published texts: they are cheap to recount and would otherwise add one entry per Markdown unit.
- Only pure/versioned hook stages and non-inline pure/versioned renderers are reused. Undeclared hooks, inline renderers, and function-dependent stages run again without disabling unrelated caches. A declining unsafe renderer can still reuse unchanged rendered-HTML fallback conversion. Thrown or malformed hook failures never become reusable successful plugin results.
- Parser and converter dependency refreshes invalidate affected stages, not unrelated tokenization/artifacts. Package upgrades and downgrades reset all entries.
- Git modification dates are merged after extraction. Incomplete inventories retain unseen cache entries and withhold stale output deletion. Identical output bytes retain their mtimes; missing owned artifacts are restored through the ordinary ownership transaction.

Locks, read-only builds and stale files:

- An exclusive same-host process lock protects reusable state. A locked or invalid state makes the build run cold and read-only, with no stale deletion authority: stale files are kept, recorded for a later build to remove, and reported once, and IndexNow state does not advance. A lock ends with the build that holds it (a lock left by a dead process on the same host is reclaimed); an invalid state stays until `.astro/aeo-cache/processing-v1` is deleted.
- Project routes and `public/` files still win. A stale file is deleted only when the prior ledger names Astro-AEO, the path is confined, the file is regular and not a symlink, and its bytes still match the prior emitted hash.

Private build evidence:

- Builds also write private `pages-v1.json` and `trace-v1.json` under `.astro/aeo-cache`, both mode `0600`. Snapshots contain component hashes and ownership etags, not page content.
- Trace records cache outcomes/reasons, skips, plugin actions, source strategy/renderer identity, graph provenance counts, HTML transform names, and generated/restored/removed/preserved artifact decisions.
- Both carry the same content-derived `buildDigest`; timestamps, timings, and warm/cold outcomes are excluded from that identity. Evidence omits source bodies, source locations, absolute paths, credential-bearing URLs, and diagnostic messages.

### Tests

| Test | Covers |
| --- | --- |
| `processing-cache.test.js` | Keys, invalidation, read-only sessions, the sweep and canonical JSON. |
| `incremental.test.js` | End to end reuse with `collectPages`: 10,000 warm pages do no extraction, unsafe renderers and hooks rerun without disabling other stages. |
| `private-lock.test.js` | Claim, release, stale reclamation, contention and symlink safety. |
| `diagnostics.test.js` | The manifest holds only private metadata, never page content, is mode `0600`, and is never written through a symlinked folder or temporary file. |
| `evidence.test.js` | Snapshot hashes, redaction, `0600` modes, digest parity and output restoration. |

Private-file staging is also covered by `src/engine/integration/build-done.test.js`. All run in the
`unit` project:

```bash
pnpm test src/base/cache/
```

The Vitest config's root `globalSetup`, `testing/clear-processing-caches.js`, runs before
every test run. Fixture and example builds import the working tree, but the processing cache keys on
the package version, so a warm cache would hide extractor edits. It deletes only `processing-v1`
folders, never the rest of `.astro/aeo-cache`.
