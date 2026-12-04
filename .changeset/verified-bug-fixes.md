---
"astro-aeo": patch
---

Bug fixes:

- `corpus.tokenizer.module` and `analytics.adapter.module` accept Windows paths such as `C:\site\tokenizer.mjs`, like the other module options. They were rejected as remote URLs. `analytics.adapter.module` also accepts `FILE:` URLs in any letter case, and a remote URL with leading spaces is now rejected when the configuration is read instead of disabling delivery during the build.
- A page catalog whose `module` has spaces around it now loads instead of being skipped with a warning.
- Setting only `discovery.indexNow.state: 'stateless'` no longer warns about a `submit: "changed"` you did not set.
- With a custom corpus tokenizer, companion pages are counted only when `corpus.manifest` is on, the only place that count is used. Live corpus requests call the tokenizer less, and a tokenizer that fails only on a companion page no longer switches the whole corpus to the built-in tokenizer.
- The `corpus-tokenizer-fallback` warning no longer says the plan was restarted when the configured tokenizer failed to load.
- The live schema corpus (`/schema/graph.jsonld`, `/schema/schema-map.xml`) now lets unexpected errors through to Astro, like the text corpora, so `astro dev` shows them and servers log them. Expected failures still answer the short plain-text 500 or 503.
- Builds keep two schema graph findings that differ only by their JSON pointer, and two graph plugin diagnostics that differ only by the plugin that reported them, as request time already did.
- When the schema corpus fails because two pages disagree about the same entity, the finding now names the page and keeps its JSON pointer.
- The order of entries in the schema graph, the schema map and the build's ownership records no longer depends on the language setting of the machine that builds or serves the site.
- An artifact commit error now names the transform that returned a non-string value, not the first transform of the page.
- A failed build whose diagnostics manifest could not be updated now says so, instead of reporting a marker cleanup failure.
- The diagnostics manifest now also records a marker cleanup failure that happens while a validation error stops the build.
- When a build fails during or after Astro-AEO's own build step, Astro-AEO still removes its private source markers from the built HTML and releases its build locks.
