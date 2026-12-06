---
"astro-aeo": minor
---

- A plugin artifact claimed with a runtime module (`runtime: true`) whose `artifact:generate` or `artifact:validate` hook returns a content type the request handler refuses (no `/`, longer than 200 characters, or a control character, such as `contentType: 'text'`) is now reported at build time as the error `plugin-artifact-missing` (which fails the build under the default `validation.onBuild`), instead of building without a word and then answering every request for that path with a 500.
- `astro-aeo indexnow prepare --source config` now limits the origins it handles to the ones the loaded configuration may notify, as the build does: an origin whose override was removed since the build, or any origin but the primary one in `public` mode, is no longer fetched for its state file (with a warning when that failed) or given an empty queue entry.
