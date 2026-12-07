---
"astro-aeo": patch
---

Bug fixes:

- `site.defaultLocale: null` now resolves exactly like an omitted key: the resolved configuration holds `undefined`, as its type says, instead of `null`. Generated output was already the same either way; only code that reads the resolved configuration, such as a plugin, notices.
