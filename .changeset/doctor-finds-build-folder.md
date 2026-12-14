---
'astro-aeo': minor
---

`doctor` finds the build folder without `--dist`. It reads the folder the last build's ownership
ledger names, out of `dist`, `dist/client` (the static half of a server build) and
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also with
the base path appended. Before, it always read `dist`, so a server build or a Cloudflare 15 build
reported its build evidence as `conflicting` until `--dist` named the right folder. An explicit
`--dist` still wins, and `dist` stays the fallback.
