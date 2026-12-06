---
"astro-aeo": patch
---

- A code block whose `<pre>` starts with an HTML comment, such as the hydration markers Svelte and Vue render (`<!--[-->`), now becomes a fenced code block with its language and line breaks in the `.md` companion and the corpora, instead of one line of inline code.
- A runtime plugin whose hook returns an object with a throwing getter or a Proxy is now isolated with `plugin-invalid-diagnostics` or `plugin-invalid-result`, as the build already did, instead of failing the request with a 500 on `.md` companions and the corpora. At build time, a diagnostics list that throws when read is now reported as `plugin-invalid-diagnostics` instead of `plugin-invalid-result`.
- A configuration section set to something other than an object, such as `corpus: { runtime: 'unlimited' }`, now logs a warning that names the option and says its defaults apply, instead of silently using the defaults. This covers `corpus.runtime`, `corpus.urlMap`, `corpus.index`, `corpus.full`, `discovery.sitemap`, `discovery.sitemap.alias`, `site.profile`, `pages`, `markdown`, `markdown.extraction`, `schema`, `schema.corpus`, `metadata`, `validation`, `artifacts` and the top-level `corpus`, `site` and `discovery`. `corpus.runtime.maxPages` now rejects numbers above `Number.MAX_SAFE_INTEGER`, like the other numeric options.
- A `URL` given as `corpus.tokenizer.module` no longer makes the build warn that a function option is skipped at request time. The tokenizer already worked at request time; only the warning was wrong.
- The private build diagnostics manifest (`.astro/aeo-cache/diagnostics-v1.json`) keeps only the documented extraction diagnostics fields of a page. Other keys a page catalog or a plugin put in a page's `extraction` object are no longer copied into it.
