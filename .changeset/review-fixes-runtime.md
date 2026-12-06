---
"astro-aeo": patch
---

- A code block whose `<pre>` starts with an HTML comment, such as the hydration markers Svelte and Vue render (`<!--[-->`), now becomes a fenced code block with its language and line breaks in the `.md` companion and the corpora, instead of one line of inline code.
- A runtime plugin whose hook returns an object with a throwing getter or a Proxy is now isolated with `plugin-invalid-diagnostics` or `plugin-invalid-result`, as the build already did, instead of failing the request with a 500 on `.md` companions and the corpora. At build time, a diagnostics list that throws when read is now reported as `plugin-invalid-diagnostics` instead of `plugin-invalid-result`.
