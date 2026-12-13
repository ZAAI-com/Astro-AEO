# Incremental processing cache

Build processing uses independent versioned extraction, page normalization, pure plugin
transformation, graph, tokenization, and artifact entries under `.astro/aeo-cache/processing-v1`.
Each stage keys its relevant content, configuration, producer, and declared extension versions.
HTTP cache policy does not invalidate extraction. Tokenization keys the tokenizer identity,
options, and normalized text; locale text and section chunks depend on their own participating
pages, while global corpora depend on the full participating inventory. The built-in counter's
intermediate chunk candidates are not stored, only the counts of published texts: they are cheap
to recount and would otherwise add one entry per Markdown unit.

Only pure/versioned hook stages and non-inline pure/versioned renderers are reused. Undeclared
hooks, inline renderers, and function-dependent stages run again without disabling unrelated
caches. A declining unsafe renderer can still reuse unchanged rendered-HTML fallback conversion.
Thrown or malformed hook failures never become reusable successful plugin results. Parser and
converter dependency refreshes invalidate affected stages, not unrelated tokenization/artifacts.
Package upgrades and downgrades reset all entries. If you edit a git checkout or linked copy
without changing its package or declared extension version, clear `processing-v1` before building.
Git modification dates are merged after extraction. Incomplete inventories retain unseen cache
entries and withhold stale output deletion. Identical output bytes retain their mtimes; missing
owned artifacts are restored through the ordinary ownership transaction.

An exclusive same-host process lock protects reusable state. A locked or invalid state makes the
build run cold and read-only, with no stale deletion authority: stale files are kept, recorded for a
later build to remove, and reported once, and IndexNow state does not advance. A lock ends with the
build that holds it (a lock left by a dead process on the same host is reclaimed); an invalid state
stays until `.astro/aeo-cache/processing-v1` is deleted. Project routes and `public/` files still
win. A stale file is deleted only when the prior ledger names Astro-AEO, the path is confined, the
file is regular and not a symlink, and its bytes still match the prior emitted hash. To clear the
cache by hand, delete only `.astro/aeo-cache/processing-v1`: deleting all of `.astro/aeo-cache` also
discards the artifact ownership and IndexNow ledgers. Set `cache.enabled: false` to stop reuse.

Builds also write private `pages-v1.json` and `trace-v1.json` under `.astro/aeo-cache`, both mode
`0600`. Snapshots contain component hashes and ownership etags, not page content. Trace records
cache outcomes/reasons, skips, plugin actions, source strategy/renderer identity, graph provenance
counts, HTML transform names, and generated/restored/removed/preserved artifact decisions.
Both carry the same content-derived `buildDigest`; timestamps, timings, and warm/cold outcomes
are excluded from that identity. Evidence omits source bodies, source locations, absolute paths,
credential-bearing URLs, and diagnostic messages. These files are not public artifacts and must
not be copied into a deployed output directory. The exported `AeoPageSnapshotV1` and
`AeoProcessingTraceV1` types describe their versioned contracts.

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
