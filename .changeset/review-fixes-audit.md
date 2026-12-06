---
"astro-aeo": patch
---

- The Markdown companions reference shipped in the package no longer says every page links to its companion when `markdown.alternateLink` is `'never'`, and says exactly what companions share with the full corpora and chunks.
- `astro-aeo report changes --fail-on changed` (or `any`) no longer fails because the private RAG hash changed when the baseline or the current inventory is incomplete. The report still shows `ragChanged`.
- The audit no longer warns about `markdown-html-residue` for HTML inside Markdown code: fences indented up to three spaces or inside list items (how code blocks in lists are written), tilde fences, unclosed fences, fences containing a line like ` ```js `, code spans of two or more backticks and code spans that continue on the next line. The finding and its location now always agree, and the word counts and the `markdown-raw-html` check skip the same code.
- Audit reports and exports now remove credentials from URLs of any scheme in messages and evidence, such as `ftp://user:secret@host/`, not only from `http://` and `https://` URLs.
- In the audit's Markdown format, also used for the GitHub Action's job summary, `~` and `&` in messages are now escaped, so `~~x~~` no longer renders struck through and `&amp;` no longer renders as `&`. In SARIF, a file name containing `#` or `?` is now percent-encoded in the artifact URI, so it is no longer read as a fragment or query.
