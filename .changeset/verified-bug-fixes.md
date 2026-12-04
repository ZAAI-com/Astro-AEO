---
"astro-aeo": patch
---

Bug fixes:

- `corpus.tokenizer.module` and `analytics.adapter.module` accept Windows paths such as `C:\site\tokenizer.mjs`, like the other module options. They were rejected as remote URLs. `analytics.adapter.module` also accepts `FILE:` URLs in any letter case, and a remote URL with leading spaces is now rejected when the configuration is read instead of disabling delivery during the build.
- A page catalog whose `module` has spaces around it now loads instead of being skipped with a warning.
- Setting only `discovery.indexNow.state: 'stateless'` no longer warns about a `submit: "changed"` you did not set.
