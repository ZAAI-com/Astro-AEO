---
"astro-aeo": patch
---

Bug fixes:

- `schema: null` and `validation: null` now mean the defaults of those sections, as the configuration reference says, instead of stopping the build with a raw `TypeError` (`Cannot read properties of null`).
- The `$id` of the published audit report schema (`astro-aeo/audit-report.schema.json`) and analytics event schema (`astro-aeo/analytics-event.schema.json`) now points at the schema's address in the repository (`https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main/astro-aeo/schema/...`). It named a path that no longer exists since 2.1.0 moved the package into the `astro-aeo/` folder, so an editor or validator that fetched the schema by its `$id` got a 404. A validator that looks these schemas up by their old `$id` needs the new one.
- The published configuration schema (`astro-aeo/schema.json`), RAG record schema (`astro-aeo/rag-record.schema.json`) and RAG report schema (`astro-aeo/rag-report.schema.json`) now accept a URL port written with leading zeros, such as `https://example.com:00080/`, as the URL parser and the configuration itself do. A validator that used these schemas alone rejected a zero-padded port of five or more digits.
