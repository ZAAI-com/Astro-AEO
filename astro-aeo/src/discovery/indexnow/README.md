# IndexNow

[IndexNow](https://www.indexnow.org/) is a protocol for telling search engines which URLs of your site were added, changed or removed, so that the engines that take part can fetch them soon instead of waiting for their next crawl. Astro-AEO works out that list for you, in two steps: every build prepares it, and a command you run after the deploy submits it.

IndexNow is off until you turn it on. Read this page to set it up, to add the submit step to your release pipeline, or to choose how Astro-AEO remembers what it has already sent.

## Example

Turn IndexNow on and say where your IndexNow key is. A key is public by design (IndexNow verifies a site by fetching the key from the site itself), so a file in `public/` is enough:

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

**Step 1, prepare.** `astro build` compares the pages it built with the ones IndexNow has already accepted and writes the difference to a private queue, `.astro/aeo-cache/indexnow/pending-v1.json`. It sends nothing. On a first build every page is new, so each one is queued as an `upsert` (an addition or a change):

```json
{
  "version": 1,
  "origins": [
    {
      "origin": "https://www.example.com",
      "mode": "public",
      "strict": false,
      "stateUrl": "https://www.example.com/.well-known/astro-aeo-indexnow-v1.json",
      "targetDigest": "sha256:89c8d22b...",
      "key": { "source": "file", "path": "public/indexnow-key.txt" },
      "keyLocation": "/indexnow-key.txt",
      "operations": [
        { "url": "https://www.example.com/", "operation": "upsert", "fingerprint": "sha256:83cbd5b3..." },
        { "url": "https://www.example.com/pricing/", "operation": "upsert", "fingerprint": "sha256:4f080097..." }
      ]
    }
  ]
}
```

(Shortened: the hashes are cut and some lines are joined.) The queue records where the key is, never the key itself. An origin is the scheme and host of a site, here `https://www.example.com`.

**Step 2, submit.** Once the deploy is live, run this from the project folder:

```bash
npx astro-aeo indexnow submit
```

It reads the key, checks that the site now serves the build the queue was made for, checks that the key file is on the site, and posts the queued URLs to IndexNow. It ends with one summary line that counts the URLs submitted and the URLs still pending. This page shows no output of `submit`, because a run needs a deployed site.

## Check it works

Before you deploy, look at what the build prepared:

```bash
astro build
cat .astro/aeo-cache/indexnow/pending-v1.json
cat dist/.well-known/astro-aeo-indexnow-v1.json
```

The first file is the queue shown above. The second is the state file the build publishes with your site in the default `public` mode. It lists your current URLs with a fingerprint each, and the URLs IndexNow has acknowledged, none yet:

```json
{
  "version": 1,
  "origin": "https://www.example.com",
  "current": {
    "digest": "sha256:6a79ad13...",
    "urls": [
      { "url": "https://www.example.com/", "fingerprint": "sha256:83cbd5b3..." },
      { "url": "https://www.example.com/pricing/", "fingerprint": "sha256:4f080097..." }
    ]
  },
  "acknowledged": { "digest": "sha256:4f53cda1...", "urls": [] },
  "digest": "sha256:89c8d22b..."
}
```

(Shortened in the same way.) After the deploy, run `npx astro-aeo indexnow submit`. Its summary line counts the URLs it submitted and the URLs still pending: when IndexNow accepted them all, none is pending.

## Commands

| Command or flag | What it does |
|---|---|
| `astro-aeo indexnow prepare [buildFolder]` | Computes the queue again without a build and without reading a key. `buildFolder` is the build folder (the folder `astro build` writes, `dist`). Prints one line, such as `astro-aeo indexnow prepare: 2 URL operation(s) across 1 origin(s)` |
| `--source cache` | The default: reads the input the last build cached |
| `--source config` | Loads your Astro configuration and applies its options to the cached input |
| `--input <file>` | Reads another cached input file. Valid only with `--source cache` |
| `astro-aeo indexnow submit [queueFile]` | Submits the queue. The default queue is `.astro/aeo-cache/indexnow/pending-v1.json` |
| `--json` | Prints one JSON object in place of the summary line |
| `--summary-output <file>` | Also writes a Markdown summary, for example to `$GITHUB_STEP_SUMMARY` |

| Exit status | Meaning |
|---|---|
| `0` | Done. A remote failure only warns, unless `strict` is set |
| `1` | A remote failure hit an origin with `strict` enabled |
| `2` | An `IndexNowInvocationError`: a malformed invocation, bad origins, credentials or key responses, a lock failure, or a scope violation |

## Options

All of these sit under `discovery.indexNow`. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `false` | Makes every build prepare IndexNow state |
| `key` | `{ source: 'env', name: 'ASTRO_AEO_INDEXNOW_KEY' }` | Where `submit` finds the key: an environment variable, or a file with `{ source: 'file', path }` |
| `keyLocation` | not set | The path of the key file on your site. Not set: `/<key>.txt` |
| `state` | `'public'` | How Astro-AEO remembers what it has sent: `'public'`, `'private'` or `'stateless'` |
| `submit` | `'changed'` | `'changed'` queues new, changed and removed URLs. `'all'` queues every current URL, and is the default when `state` is `'stateless'` |
| `strict` | `false` | Makes a remote failure exit `1` instead of only warning |
| `origins` | `[]` | Settings per origin, each `{ origin, key?, keyLocation? }`, and further origins to notify. In `public` mode only the origin of Astro's `site` is notified |

## How does Astro-AEO remember what it has sent?

To send only what changed, Astro-AEO keeps the list of URLs IndexNow has accepted, with a fingerprint of each page. That list lives in a private file, the acknowledgment ledger `.astro/aeo-cache/indexnow/ack-v1.json`, which `submit` updates after each accepted batch. `discovery.indexNow.state` chooses what else is kept:

| `state` | What it does |
|---|---|
| `'public'` (the default) | Publishes a key-free `/.well-known/astro-aeo-indexnow-v1.json` with your site and verifies its deployed digest (a hash of its content) before submission, so `submit` never announces a build that is not live yet |
| `'private'` | Publishes nothing. Uses only the acknowledgment ledger, which your CI transfers from one release to the next |
| `'stateless'` | Keeps nothing. Sends all current URLs and cannot notify removals, so `submit` defaults to `'all'` there |

With `state: 'stateless'`, an explicit `submit: 'changed'` is resolved to `'all'` with a warning:

```text
astro-aeo: discovery.indexNow.state "stateless" submits all current URLs; submit "changed" was resolved to "all".
```

## How do I give `submit` the key?

Keys are resolved only by the submit command, from an environment variable or a local secret file. A build records where the key is, never the key.

- **From the environment (the default).** `key: { source: 'env', name: 'ASTRO_AEO_INDEXNOW_KEY' }` reads the variable when `submit` runs.
- **From a file.** `key: { source: 'file', path: 'public/indexnow-key.txt' }`. The file holds the key alone. A relative `path` resolves against the folder `submit` runs in, and only `submit` reads it.
- **Never in the configuration.** Literal keys are rejected: `key: 'a1b2c3...'` is a configuration error, `discovery.indexNow.key.source must be "env" or "file".`

A key is 8 to 128 letters, digits or hyphens. IndexNow fetches it from your site, at `keyLocation`, or at `/<key>.txt` when you set none. A key file in `public/` with `keyLocation: '/indexnow-key.txt'`, as in the example, is deployed at that address and needs no secret.

When `submit` finds no valid key, it stops before it sends anything. With the default source and the variable not set, it prints this and exits with status `2`:

```text
astro-aeo: IndexNow credential must match [A-Za-z0-9-]{8,128}
```

<a id="release-recipe"></a>

## How do I submit from my release pipeline?

Run `astro-aeo indexnow submit` once the deploy is live and verified, from the project folder, as a best-effort step: a short timeout and `continue-on-error: true`, so a slow or failing IndexNow endpoint never fails the release. With the key in a public file, as in the example, the step needs no secret:

```yaml
- name: Notify IndexNow (best effort)
  continue-on-error: true
  timeout-minutes: 3
  run: npx astro-aeo indexnow submit --summary-output "$GITHUB_STEP_SUMMARY"
```

Remote failures already exit `0` unless `strict` is set. An invalid queue, credential or key file exits `2`, and `continue-on-error` keeps either from failing the release.

Because such a step looks green either way, `--summary-output <file>` writes a short Markdown summary for the run's page: URLs submitted, URLs still pending, the outcome and every warning.

- **How it is written.** Like `audit --summary-output`, it replaces the file through a temporary file renamed into place.
- **Where it may not point.** It may not name the queue, its journal or a file in `.astro/aeo-cache/indexnow/`, directly or through a linked folder. That is an invocation error before anything is sent.
- **After an error.** A run that stops with exit `2` after the path is accepted still writes the summary: it says the submission stopped with an error, gives the message stderr shows and lists the warnings, with no counts, since origins before the error may already be submitted. An error found before the path (an unknown option, a refused path) writes nothing.
- **When it cannot be written.** A summary that cannot be written adds a warning and leaves the exit status alone, because the submission has already run.

The summary of a run that stopped because no key was set reads:

```markdown
# Astro-AEO IndexNow submission

Submission stopped with an error (exit 2): IndexNow credential must match \[A-Za-z0-9-\]\{8,128\}
```

<a id="releases-from-a-clean-checkout"></a>

## How do I release from a clean checkout?

Carry the ledger folder, `.astro/aeo-cache/indexnow/`, from one release's `submit` to the next release's build. Without it, every release announces every URL again. Here is why.

The list of URLs IndexNow has already accepted lives only in the private ledger `.astro/aeo-cache/indexnow/ack-v1.json`, which `submit` updates after each accepted batch. A build reads only that ledger, never the deployed state file, and the state file it publishes lists only what the ledger held at build time. A pipeline that builds every release from a clean checkout starts without the ledger, so in the default `public` mode every release queues every current URL and publishes an empty acknowledged list, and the next release finds nothing acknowledged either.

`indexnow prepare` falls back to the deployed state file when the ledger has nothing for an origin, but that file acknowledges nothing in such a pipeline. When it lists pages from an earlier release and acknowledges none, `prepare` warns that every current URL is queued again. It cannot tell an earlier release whose pages were identical to this build's, so it stays silent then. It is silent too when this build has no page for the origin, since nothing is queued, and a plain build never warns because it never reads the deployed state.

With GitHub Actions, restore `.astro/aeo-cache/indexnow/` with `actions/cache` before the build and save it after `submit`:

```yaml
- uses: actions/cache/restore@v4
  with:
    path: |
      .astro/aeo-cache/indexnow
      !.astro/aeo-cache/indexnow/lock*
    key: indexnow-${{ github.run_id }}-${{ github.run_attempt }}
    restore-keys: indexnow-

# ... build, deploy, then submit (see "How do I submit from my release pipeline?") ...

- uses: actions/cache/save@v4
  if: always()
  with:
    path: |
      .astro/aeo-cache/indexnow
      !.astro/aeo-cache/indexnow/lock*
    key: indexnow-${{ github.run_id }}-${{ github.run_attempt }}
```

- **A new key on every run.** A cache entry is immutable, so save under a new key on every run and restore the newest one through a key prefix.
- **The same paths.** Restore and save must name the same paths.
- **No lock file.** Leave out the lock file: a lock from another runner is never reclaimed, so a submit step cut off by its timeout would otherwise keep every later build's IndexNow state read-only.
- **After a long pause.** GitHub removes caches that go unused for a week, so the first release after a long pause queues every URL once.
- **What the folder holds.** It holds no key, but it does list your URLs and their fingerprints; keep it in a cache scoped to the repository.
- **A submit that was cut off.** If `submit` is cut off mid-run, it leaves a journal (`progress-v1.json`) behind. The next build then reports `indexnow-state-in-progress` and leaves IndexNow state as it was, and the `submit` after it recovers the journal, so releases advance again one release later.

Without a cache, set `state: 'stateless'`. It says what such a pipeline really does: every release submits every current URL, removals are never notified, and no state file is published.

## How do I prepare the queue again without a build?

Run `astro-aeo indexnow prepare`. A build already prepares the queue. The command exists for deployment jobs that do not build and need to refresh the queue against the newest acknowledgments before they submit:

```bash
npx astro-aeo indexnow prepare dist
npx astro-aeo indexnow submit
```

- **The build folder.** Without one, `prepare` reads the folder the last build recorded, else `dist`: [The build folder](../../commands/cli/README.md#the-build-folder) explains how a command finds it. `prepare` looks there for the built public state file.
- **`--source config`.** It reuses the last build's cached input with the options of the configuration it loads. It recomputes the origins it may notify from that configuration exactly as a build does (only the primary origin in `public` mode), and leaves out any other origin, such as one whose override was removed since the build, so it neither fetches that origin's state file nor queues it. When the loaded configuration names no usable `site`, the cached origins stay as built.
- **No key.** `prepare` never reads the key.

<a id="indexnow-submit---json"></a>

## How do I read the result in a script?

`--json` replaces the summary line on stdout with exactly one JSON object. Its fields are a stable contract: a change that breaks them raises `version`. The object has this shape (the numbers here are an illustration, not copied from a run):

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

The exit status is the same with and without `--json`. An invocation error (exit `2`) prints its message to stderr and nothing to stdout, as `doctor --json` and `audit --format json` do; a `--summary-output` file is still written as described above. Neither output, nor the summary file, ever contains a key, a key-derived path or a POST body.

## What does `submit` check before it sends?

- **The deployed build.** In `public` mode it fetches the deployed state file and compares its digest with the queue. If the site does not serve that build yet, nothing is sent for that origin.
- **The key file.** It verifies a same-origin HTTPS key file without redirects.
- **The addresses.** It pins public DNS addresses, so a host that resolves to a private address is refused.
- **The scope of the key.** It enforces the directory scope of `keyLocation` before posting: a key that is not at the root authorizes only URLs beneath its directory.
- **Batches and retries.** It batches at 10,000 URLs, and retries network errors, `429` and `5xx` responses three total times.
- **What stays pending.** Successful batches update acknowledgment state atomically; failed work remains pending for the next run.
- **Exit status.** Remote failures warn with exit `0` unless `strict` is enabled. `IndexNowInvocationError` (malformed invocation, origins, credentials, key responses, lock failures, or scope violations) always exits `2`.
- **Secrets.** Keys, secret-derived paths, and POST bodies are never logged or persisted.

## Good to know

- **A build never submits.** An enabled build prepares notification state but never submits it. Only `astro-aeo indexnow submit` talks to IndexNow.
- **Removals need a complete build.** A removal is inferred from a URL's absence, so it is only trustworthy when the build saw every page. When a build cannot, because a catalog entry was rejected, a plugin failed, or a page's built HTML could not be read, removals are withheld for that build and a warning names the cause. New and changed pages are queued normally, so a broken catalog never stops you announcing new content. Removals resume on the next build with a complete inventory.
- **Astro's `site` is required.** It must be a public HTTPS origin. Without one the build fails with `indexnow-site-required`.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 9 under `discovery.indexNow`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 14 rule IDs start with `indexnow-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Follows:** the [IndexNow protocol](https://www.indexnow.org/).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
