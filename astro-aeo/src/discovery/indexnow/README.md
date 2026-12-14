# IndexNow prepare and submit

An enabled build prepares notification state but never submits it. Keys are resolved only by the
submit command from an environment variable or local secret file; literal keys are rejected.

```bash
npx astro-aeo indexnow prepare dist
npx astro-aeo indexnow submit
```

`public` state publishes a key-free `/.well-known/astro-aeo-indexnow-v1.json` and verifies its
deployed digest before submission. `private` uses only the transferred CI acknowledgment ledger.
`stateless` sends all current URLs and cannot notify removals, so `submit` defaults to `"all"`
there; an explicit `submit: "changed"` is resolved to `"all"` with a warning. The default queue is
`.astro/aeo-cache/indexnow/pending-v1.json`.

Without a build folder, `indexnow prepare` reads the one the project's ownership ledger names:
`dist`, `dist/client` (the static half of a server build) or
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also tried
with the base path appended, else `dist`. The base path is read decoded; one with a malformed
escape, or with an empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL,
is not appended. A folder that is missing (deleted since the build) or has a link at or below the
project is not used, so a ledger cannot lead the command outside the project. It looks for the
built public state file there.

`indexnow prepare --source config` reuses the last build's cached input with the options of the
configuration it loads. It recomputes the origins it may notify from that configuration exactly as
a build does (only the primary origin in `public` mode), and leaves out any other origin, such as
one whose override was removed since the build, so it neither fetches that origin's state file nor
queues it. When the loaded configuration names no usable `site`, the cached origins stay as built.

A removal is inferred from a URL's absence, so it is only trustworthy when the build saw every
page. When a build cannot, because a catalog entry was rejected, a plugin failed, or a page's built
HTML could not be read, removals are withheld for that build and a warning names the cause. New and
changed pages are queued normally, so a broken catalog never stops you announcing new content.
Removals resume on the next build with a complete inventory.

Submission verifies a same-origin HTTPS key file without redirects, pins public DNS addresses,
enforces `keyLocation` directory scope before posting (a non-root key authorizes only URLs beneath
that directory), batches at 10,000 URLs, and retries network errors, `429`, and `5xx` responses
three total times. Successful batches update acknowledgment state atomically; failed work remains
pending. Remote failures warn with exit 0 unless `strict` is enabled. `IndexNowInvocationError`
(malformed invocation, origins, credentials, key responses, lock failures, or scope violations)
always exits 2. Keys, secret-derived paths, and POST bodies are never logged or persisted.

## Releases from a clean checkout

The list of URLs IndexNow has already accepted lives only in the private ledger
`.astro/aeo-cache/indexnow/ack-v1.json`, which `submit` updates after each accepted batch. A build
reads only that ledger, never the deployed state file, and the state file it publishes lists only
what the ledger held at build time. A pipeline that builds every release from a clean checkout
starts without the ledger, so in the default `public` mode every release queues every current URL
and publishes an empty acknowledged list, and the next release finds nothing acknowledged either.
`indexnow prepare` falls back to the deployed state file when the ledger has nothing for an origin,
but that file acknowledges nothing in such a pipeline. When it lists pages from an earlier release
and acknowledges none, `prepare` warns that every current URL is queued again. It cannot tell an
earlier release whose pages were identical to this build's, so it stays silent then. It is silent
too when this build has no page for the origin, since nothing is queued, and a plain build never
warns because it never reads the deployed state.

Carry the ledger folder from one release's `submit` to the next release's build. With GitHub
Actions, restore `.astro/aeo-cache/indexnow/` with `actions/cache` before the build and save it
after `submit`. A cache entry is immutable, so save under a new key on every run and restore the
newest one through a key prefix. Restore and save must name the same paths. Leave out the lock
file: a lock from another runner is never reclaimed, so a submit step cut off by its timeout would
otherwise keep every later build's IndexNow state read-only.

```yaml
- uses: actions/cache/restore@v4
  with:
    path: |
      .astro/aeo-cache/indexnow
      !.astro/aeo-cache/indexnow/lock*
    key: indexnow-${{ github.run_id }}-${{ github.run_attempt }}
    restore-keys: indexnow-

# ... build, deploy, then submit (see "Release recipe") ...

- uses: actions/cache/save@v4
  if: always()
  with:
    path: |
      .astro/aeo-cache/indexnow
      !.astro/aeo-cache/indexnow/lock*
    key: indexnow-${{ github.run_id }}-${{ github.run_attempt }}
```

GitHub removes caches that go unused for a week, so the first release after a long pause queues
every URL once. The folder holds no key, but it does list your URLs and their fingerprints; keep it
in a cache scoped to the repository. If `submit` is cut off mid-run, it leaves a journal
(`progress-v1.json`) behind. The next build then reports `indexnow-state-in-progress` and leaves
IndexNow state as it was, and the `submit` after it recovers the journal, so releases advance
again one release later.

Without a cache, set `state: 'stateless'`. It says what such a pipeline really does: every release
submits every current URL, removals are never notified, and no state file is published.

## Release recipe

Run `astro-aeo indexnow submit` once the deploy is live and verified, from the project folder, as a
best-effort step: a short timeout and `continue-on-error: true`, so a slow or failing IndexNow
endpoint never fails the release. IndexNow verifies a site by fetching the key file from the site
itself, so the key is public by design. Point `key` at that public file and the step needs no
secret:

```js
// astro.config.mjs
aeo({
  discovery: {
    indexNow: {
      enabled: true,
      key: { source: 'file', path: 'public/indexnow-key.txt' },
      keyLocation: '/indexnow-key.txt',
    },
  },
});
```

`public/indexnow-key.txt` holds the key alone (8 to 128 letters, digits or hyphens) and is
deployed at `/indexnow-key.txt`. A relative `path` resolves against the folder `submit` runs in,
and only `submit` reads it; a build records the path, never the key. Without `keyLocation`, the key
file must sit at `/<key>.txt`.

```yaml
- name: Notify IndexNow (best effort)
  continue-on-error: true
  timeout-minutes: 3
  run: npx astro-aeo indexnow submit --summary-output "$GITHUB_STEP_SUMMARY"
```

Remote failures already exit 0 unless `strict` is set; an invalid queue, credential or key file
exits 2, and `continue-on-error` keeps either from failing the release. Because such a step looks
green either way, `--summary-output <file>` writes a short Markdown summary (URLs submitted, URLs
still pending, the outcome and every warning) for the run's page; like `audit --summary-output`, it
replaces the file through a temporary file renamed into place. It may not name the queue, its
journal or a file in `.astro/aeo-cache/indexnow/`, directly or through a linked folder, which is an
invocation error before anything is sent. A run that stops with exit 2 after the path is accepted
still writes the summary: it says the submission stopped with an error, gives the message stderr
shows and lists the warnings, with no counts, since origins before the error may already be
submitted. An error found before the path (an unknown option, a refused path) writes nothing. A
summary that cannot be written adds a warning and leaves the exit status alone, because the
submission has already run.

### `indexnow submit --json`

`--json` replaces the summary line on stdout with exactly one JSON object. Its fields are a stable
contract: a change that breaks them raises `version`.

```json
{
  "version": 1,
  "submitted": 12,
  "pending": 0,
  "strictFailure": false,
  "warnings": []
}
```

| Field | Meaning |
| --- | --- |
| `version` | `1`. |
| `submitted` | URL operations (additions, changes and removals) IndexNow accepted in this run. |
| `pending` | URL operations still in the queue afterwards, for the next run. |
| `strictFailure` | `true` when a remote failure hit an origin with `strict` enabled; the exit status is then `1`. |
| `warnings` | The warnings of the run, as strings, in order. They still go to stderr as well. |

The exit status is the same with and without `--json`. An invocation error (exit 2) prints its
message to stderr and nothing to stdout, as `doctor --json` and `audit --format json` do; a
`--summary-output` file is still written as described above. Neither output, nor the summary file,
ever contains a key, a key-derived path or a POST body.

## Working on this code

This is a sub-area of [discovery](../README.md#working-on-this-code): it follows the same import
rules.

### File map

| File | Role |
| --- | --- |
| `build/indexnow-state.js` | The versioned, deterministic state: page fingerprints, the public state manifest, the pending queue, the acknowledgment ledger and the prepare input, each with a serializer and a strict parser. `prepareIndexNowOrigin` and `prepareIndexNowQueue` compute the operations. Also key-source and origin parsing. Build time and CLI. |
| `build/indexnow.js` | Build-side helpers: the private paths under `.astro/aeo-cache/indexnow/`, the private directory, the notification lock, reading private state, `collectIndexNowFingerprints`, eligible origins, and the public state path `/.well-known/astro-aeo-indexnow-v1.json`. Build time and CLI. |
| `cli/indexnow-prepare.js` | `prepareIndexNow`, behind `astro-aeo indexnow prepare`: recomputes the pending queue from cached prepare input or from the project configuration, without resolving any key. |
| `cli/indexnow-submit.js` | `submitIndexNow`, behind `astro-aeo indexnow submit`: resolves the key, verifies the key file, posts batches through `createSafeHttpsTransport`, and journals progress so an interrupted run can recover. |
| `cli/indexnow-output.js` | The `indexnow submit --json` object, the `--summary-output` Markdown (also for a run that stopped with exit 2), and the checked, atomic write of the summary file. The bin entry formats with it. |
| `cli/indexnow-io.js` | Private-state file I/O for the CLI (`readJsonFile`, the atomic `writePrivateFile`) and the error classes `IndexNowInvocationError` and `IndexNowRemoteError`. |

### Allowed imports

The sub-area has the import rules of `discovery`: it may import `cache` (for
`src/base/cache/private-lock.js`), `output` and `shared`. `build/` is imported by `integration`
(`build-done.js`, `build-stages/indexnow.js`, `indexnow-provider.js`) and by `src/entries/index.js`.
`cli/` is imported only by the bin entry `src/commands/cli/astro-aeo.js` and by files inside `cli/`
(rule R11). Both folders are in the Node zone, so nothing here is built into the user's server.
Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- A build prepares notification state and never submits it. Only `submitIndexNow` resolves key
  material, and `parseKeySource` accepts only an `env` or a `file` source, never a literal key.
- No key, secret-derived path or POST body is logged, persisted or used in a file name.
  `submitIndexNow` returns a result the CLI maps to an exit code without formatting any of them;
  `--json` and `--summary-output` render only its counts, strict flag and warnings.
- Private state lives in `.astro/aeo-cache/indexnow/` (directory mode `0700`). Reads accept only
  regular, non-symlink files whose directory chain stays canonically inside the project root.
  Writes are atomic, through a sibling temporary file.
- One exclusive lock (`acquireIndexNowLock`, built on `src/base/cache/private-lock.js`) covers a
  whole build, prepare or submit transaction. A build that cannot take it, finds an unfinished
  submit journal (`progress-v1.json`) or reads invalid state treats notification state as read-only
  and does not replace it. Releasing the lock never throws: a failure becomes the
  `indexnow-lock-unavailable` warning.
- A removal is inferred from absence, so `prepareIndexNowOrigin` queues removals only when
  `inventoryComplete` is true. Otherwise it withholds them, still queues additions and changes,
  and does not resurrect a removal an earlier build queued. A page whose normalization fails keeps
  its last acknowledged fingerprint, so it cannot look removed.
- Digests use the package's one canonicalizer, `canonicalJson` from `src/base/shared/hash.js`, which
  rejects values it could not represent faithfully.
- Every outgoing request goes through `createSafeHttpsTransport`: all addresses are resolved first,
  any non-public address is rejected, a vetted address is pinned into the request, and redirects
  are refused.
- Every file format is versioned (`*-v1.json`, `INDEXNOW_*_VERSION`), and its parser is strict.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `build/indexnow-state.test.js` | `unit` | Deterministic state, queue preparation, withheld removals on an incomplete inventory, and releases built with and without the previous ledger. |
| `build/indexnow.test.js` | `unit` | Fingerprints, private ledgers failing closed, the deployed state path and the lock. |
| `cli/indexnow-io.test.js` | `unit` | Private state I/O refusing symlinked files and ancestors. |
| `cli/indexnow-prepare.test.js` | `unit` | `prepareIndexNow`, including the warning for a deployed state that acknowledges nothing. |
| `cli/indexnow-submit.test.js` | `unit` | `submitIndexNow` and the safe HTTPS transport, with injected DNS and request functions. |
| `cli/indexnow-output.test.js` | `unit` | The `--json` object and summary, the failure summary, the refused summary paths, the atomic write, and outputs free of keys and POST bodies. |
| `cli/indexnow-cli.test.js` | `unit` | Dispatch through the real bin entry (`CLI_BIN` from `testing/paths.js`), including `submit --json`, `--summary-output`, exit 2 with `--json`, and the summary an exit 2 still writes. |

None uses a shared fixture: the tests that touch the file system create temporary folders.

```bash
pnpm test src/discovery/indexnow
```
