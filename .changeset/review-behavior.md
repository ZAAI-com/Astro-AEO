---
"astro-aeo": minor
---

- A plugin artifact claimed with a runtime module (`runtime: true`) whose `artifact:generate` or `artifact:validate` hook returns a content type the request handler refuses (no `/`, longer than 200 characters, or a control character, such as `contentType: 'text'`) is now reported at build time as the error `plugin-artifact-missing` (which fails the build under the default `validation.onBuild`), instead of building without a word and then answering every request for that path with a 500.
- `astro-aeo indexnow prepare --source config` now limits the origins it handles to the ones the loaded configuration may notify, as the build does: an origin whose override was removed since the build, or any origin but the primary one in `public` mode, is no longer fetched for its state file (with a warning when that failed) or given an empty queue entry.
- A `discovery.sitemap.alias.outputFilename` that is not a bare filename, such as `maps/sitemap.xml`, now logs a configuration warning that the sitemap alias will not be written (the build refuses such a name). Its path is no longer treated as an Astro-AEO artifact, so a project or catalog page at that path is no longer excluded.
- With the schema corpus enabled, a `schema.corpus.graphPath` or `mapPath` ending in `.gz` now logs a configuration warning: the file written there is plain JSON-LD or XML, not gzip, and Astro-AEO does not serve a `.gz` path at request time. Such a path still builds as before.
