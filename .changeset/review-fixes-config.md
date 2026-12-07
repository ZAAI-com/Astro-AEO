---
"astro-aeo": patch
---

Bug fixes:

- `schema: null` and `validation: null` now mean the defaults of those sections, as the configuration reference says, instead of stopping the build with a raw `TypeError` (`Cannot read properties of null`).
- The `$id` of the published audit report schema (`astro-aeo/audit-report.schema.json`) and analytics event schema (`astro-aeo/analytics-event.schema.json`) now points at the schema's address in the repository (`https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main/astro-aeo/schema/...`). It named a path that no longer exists since 2.1.0 moved the package into the `astro-aeo/` folder, so an editor or validator that fetched the schema by its `$id` got a 404. A validator that looks these schemas up by their old `$id` needs the new one.
