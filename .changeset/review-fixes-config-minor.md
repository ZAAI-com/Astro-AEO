---
"astro-aeo": minor
---

Stricter or more lenient configuration:

- Any configuration section set to `null` now means that section's defaults, exactly like leaving it out, and logs no warning. Sixteen sections, such as `cache`, `analytics`, `i18n`, `corpus.rag`, `discovery.robots` and `discovery.indexNow`, used to stop the build with "must be an object" or a field error instead, which made a pattern like `cache: production ? { enabled: true } : null` fail. A single option (not a section) set to `null` is checked as before.
- A `discovery.sitemap.options` that is not a plain object, such as `options: 42`, now logs a configuration warning and is ignored, so `@astrojs/sitemap` gets its defaults. It used to be forwarded as it was, and `@astrojs/sitemap` then failed the build.
