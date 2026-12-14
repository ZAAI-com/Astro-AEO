---
'astro-aeo': minor
---

`report inspect` and `report rag` find the build folder without `--dist`, the same way `doctor`
does: they read the folder the last build's ownership ledger names, out of `dist`, `dist/client`
(the static half of a server build) and `.cloudflare/output/v1/workers/default/assets` (an
`@astrojs/cloudflare` 15 build), each also with the base path appended. Before, they always read
`dist`: `inspect` warned "Ownership and selected build output digest mismatch." on a server build
or a Cloudflare 15 build, and `rag` failed on a Cloudflare 15 build, until `--dist` named the right
folder. An explicit `--dist` still wins, and `dist` stays the fallback.
