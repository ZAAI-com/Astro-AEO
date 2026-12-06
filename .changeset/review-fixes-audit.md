---
"astro-aeo": patch
---

- The Markdown companions reference shipped in the package no longer says every page links to its companion when `markdown.alternateLink` is `'never'`, and says exactly what companions share with the full corpora and chunks.
- `astro-aeo report changes --fail-on changed` (or `any`) no longer fails because the private RAG hash changed when the baseline or the current inventory is incomplete. The report still shows `ragChanged`.
