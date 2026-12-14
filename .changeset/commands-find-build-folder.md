---
'astro-aeo': patch
---

`audit`, `indexnow prepare` and `report graph` find the build folder when none is given, as
`doctor`, `report inspect` and `report rag` do: the folder the last build's ownership ledger names,
out of `dist`, `dist/client` (the static half of a server build) and
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also with
the base path appended, else `dist`. Before, they always read `dist`, so `audit` stopped with
"build directory not found: dist" on a Cloudflare 15 build and audited both halves of a server
build together.

`audit` also reads the build evidence from the project it runs in whenever that project's ledger
names the audited folder, given or not. Before, it looked in the folder's parent, so an audit of
`dist/client` or of a Cloudflare 15 assets folder reported "Private build evidence is unavailable."
and skipped the build's diagnostics and ownership checks. Such an audit can now report build
findings and a `build` score.

`validate` keeps `./dist` as its default.
