---
"astro-aeo": patch
---

Bug fixes:

- `schema: null` and `validation: null` now mean the defaults of those sections, as the configuration reference says, instead of stopping the build with a raw `TypeError` (`Cannot read properties of null`).
