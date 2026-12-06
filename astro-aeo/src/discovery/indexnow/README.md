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
  `submitIndexNow` returns a result the CLI maps to an exit code without formatting any of them.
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
| `build/indexnow-state.test.js` | `unit` | Deterministic state, queue preparation, and withheld removals on an incomplete inventory. |
| `build/indexnow.test.js` | `unit` | Fingerprints, private ledgers failing closed, the deployed state path and the lock. |
| `cli/indexnow-io.test.js` | `unit` | Private state I/O refusing symlinked files and ancestors. |
| `cli/indexnow-prepare.test.js` | `unit` | `prepareIndexNow`. |
| `cli/indexnow-submit.test.js` | `unit` | `submitIndexNow` and the safe HTTPS transport, with injected DNS and request functions. |
| `cli/indexnow-cli.test.js` | `unit` | Dispatch through the real bin entry (`CLI_BIN` from `testing/paths.js`). |

None uses a shared fixture: the tests that touch the file system create temporary folders.

```bash
pnpm test src/discovery/indexnow
```
