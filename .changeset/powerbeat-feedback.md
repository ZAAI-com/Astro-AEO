---
"astro-aeo": minor
---

Structured data, RAG, IndexNow, audit and doctor improvements:

- A RAG file with no record is no longer published as an empty file, whether no page in its scope is eligible or a `rag:record` hook dropped every record. The build reports one info diagnostic, `rag-no-eligible-pages`, listing the skipped paths, and request time answers 404 for them.
- `FaqJsonLd` and `HowToJsonLd` accept an optional `inLanguage` prop. It is emitted only when set, so existing output is unchanged.
- `astro-aeo doctor` now checks the Markdown content type in `public/_headers` when no provider file is in the project, and accepts `--provider <name>` to name the host. A hand-written `_headers` rule for `/*.md` that already sets `text/markdown; charset=utf-8` now counts as correct: `doctor` reports it as serving Markdown and `fix` reports nothing to change.
- `astro-aeo indexnow prepare` warns when every URL is queued again because the previous release's acknowledgments were not carried over, and the IndexNow README explains how to carry them in CI with a cache.
- The `AeoHead` README no longer calls `author` a 1.x alias: the prop was removed in 2.0, and a leftover value is ignored with the `aeo-head-author-removed` warning.
- New `createThing(type, input)` in `astro-aeo/schema` builds an entity of any Schema.org type, and in TypeScript it checks each property against that type, which `createEntity` never does.
- `createThing` now accepts a list of two or more types, such as `createThing(['SoftwareApplication', 'Product'], input)`. The components that write one entity (ProductJsonLd, SoftwareApplicationJsonLd, ReviewJsonLd, DatasetJsonLd, ServiceJsonLd, LocalBusinessJsonLd, OrganizationJsonLd, ArticleJsonLd) take a new `additionalTypes` prop that writes further types after their own. With `eligibility="google"` and in `astro-aeo audit --schema-target google`, every type of a node that has a Google profile is now checked, so JSON-LD with a hand-written type list such as `["SoftwareApplication", "Product"]` may get new findings for its second type, and these can fail a CI that runs `--fail-on warning`.
- `astro-aeo indexnow submit` accepts `--json` (one versioned object) and `--summary-output <file>` (a Markdown summary for CI step summaries). Exit codes and the default output are unchanged.
- `astro-aeo audit --allow-loopback` accepts a development build whose site is a loopback origin such as `http://localhost:4322`. Schema findings caused only by that origin are replaced by one info note, so the audit can pass; other defects still fail.
- Terminal and Markdown audit reports show the first five findings of each rule and one line counting the rest; `--format json` still lists every finding.
- The audit warns when a JSON-LD node uses a property its schema.org type does not define, such as `brand` on `SoftwareApplication`, and names types that do. The new warning lowers audit scores and can fail a CI that runs `--fail-on warning`.
- Chunk planning with the built-in counter is about 25 times faster on large corpora, with identical output. Intermediate chunk candidates are no longer written to the processing cache.
- With `corpus.manifest` on, a site where no page is eligible for the corpus (every page noindex, opted out with no-llms or no-llms-full, or excluded) no longer fails the build: no manifest is written, one `corpus-manifest-no-eligible-pages` info is reported, and the manifest path answers 404. Indexable pages that the configuration leaves without a canonical artifact still fail with `corpus-manifest-canonical-missing`.
- `astro check` now checks the props of every component in `astro-aeo/components`. A site that passes a misspelled or wrongly typed prop gets an `astro check` error after upgrading; builds and output are unchanged. An inline literal `additionalTypes` list such as `['Product']` now also lets `entity` take that type's properties.
