---
"astro-aeo": patch
---

Bug fixes:

- `schema: null` and `validation: null` now mean the defaults of those sections, as the configuration reference says, instead of stopping the build with a raw `TypeError` (`Cannot read properties of null`).
- The `$id` of the published audit report schema (`astro-aeo/audit-report.schema.json`) and analytics event schema (`astro-aeo/analytics-event.schema.json`) now points at the schema's address in the repository (`https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main/astro-aeo/schema/...`). It named a path that no longer exists since 2.1.0 moved the package into the `astro-aeo/` folder, so an editor or validator that fetched the schema by its `$id` got a 404. A validator that looks these schemas up by their old `$id` needs the new one.
- The published configuration schema (`astro-aeo/schema.json`), RAG record schema (`astro-aeo/rag-record.schema.json`) and RAG report schema (`astro-aeo/rag-report.schema.json`) now accept a URL port written with leading zeros, such as `https://example.com:00080/`, as the URL parser and the configuration itself do. A validator that used these schemas alone rejected a zero-padded port of five or more digits.
- Four statements in the feature READMEs shipped in the package are now accurate: `astro-aeo indexnow prepare --source config` filters origins by the current configuration only when the loaded Astro config has a usable `site` (otherwise it keeps the cached eligibility); the diagnostics manifest's refusal of a symlinked `.astro` or `aeo-cache` folder is a check at the time of the write, not a guarantee against a process that swaps the folder at the same moment; the Markdown alternate link is added only to pages with HTML that has a `<head>`; and only a bad sitemap alias `outputFilename` gets the configuration warning, while a bad `sourceFilename` is reported by the build. Behavior is unchanged.
