# IndexNow prepare and submit

An enabled build prepares notification state but never submits it. Keys are resolved only by the
submit command from an environment variable or local secret file; literal keys are rejected.

```bash
npx astro-aeo indexnow prepare dist
npx astro-aeo indexnow submit
```

`public` state publishes a key-free `/.well-known/astro-aeo-indexnow-v1.json` and verifies its
deployed digest before submission. `private` uses only the transferred CI acknowledgment ledger.
`stateless` sends all current URLs and cannot notify removals. The default queue is
`.astro/aeo-cache/indexnow/pending-v1.json`.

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
