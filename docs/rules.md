# Astro-AEO rules

Generated from `astro-aeo/src/commands/audit/rules.js` by `node astro-aeo/ops/generators/generate-rule-docs.mjs`. Do not edit by hand.

A rule ID is the `code` of a build diagnostic or validator finding, and the `ruleId` of an audit
finding. The severity shown is the usual one: a few rules are configurable, and a finding always
reports the severity it was actually raised with.

## Category: discovery

### dp-invalid-json

Severity: error. Raised by: offline.

### dp-missing-field

Severity: error. Raised by: offline.

### dp-relative-url

Severity: warning. Raised by: offline.

### dynamic-routes-unindexed

Severity: warning. Raised by: build.

### empty-llms-full

Severity: warning. Raised by: offline.

### indexnow-canonical-conflict

Severity: error. Raised by: build.

### indexnow-canonical-invalid

Severity: error. Raised by: build.

### indexnow-canonical-unsafe

Severity: error. Raised by: build.

### indexnow-fingerprint-failed

Severity: error. Raised by: build.

### indexnow-inventory-incomplete

Severity: warning. Raised by: build.

### indexnow-lock-unavailable

Severity: warning. Raised by: build.

### indexnow-origin-unconfigured

Severity: error. Raised by: build.

### indexnow-site-required

Severity: error. Raised by: build.

### indexnow-state-in-progress

Severity: warning. Raised by: build.

### indexnow-state-invalid

Severity: warning. Raised by: build.

### indexnow-state-locked

Severity: warning. Raised by: build.

### indexnow-state-mode-adjusted

Severity: warning. Raised by: build.

### indexnow-state-read-only

Severity: warning. Raised by: build.

### indexnow-state-unavailable

Severity: error. Raised by: build.

### live-body-too-large

Severity: warning. Raised by: live.

### live-discovery-invalid

Severity: warning. Raised by: live.

### live-discovery-limit

Severity: warning. Raised by: live.

### live-discovery-missing

Severity: warning. Raised by: live.

### live-external-skipped

Severity: info. Raised by: live.

### live-fetch-failed

Severity: error. Raised by: live.

### live-markdown-mime

Severity: warning. Raised by: live.

### live-page-cap-reached

Severity: warning. Raised by: live.

### live-redirect-limit

Severity: warning. Raised by: live.

### live-sitemap-invalid

Severity: error. Raised by: live.

### live-target-unreachable

Severity: error. Raised by: live.

### llms-empty

Severity: warning. Raised by: offline.

### llms-full-separators

Severity: warning. Raised by: offline.

### llms-multiple-h1

Severity: warning. Raised by: offline.

### llms-no-h1

Severity: error. Raised by: offline.

### no-dist

Severity: error. Raised by: offline.

### no-html

Severity: error. Raised by: offline.

### no-llms

Severity: warning. Raised by: build, offline.

### no-llms-full

Severity: warning. Raised by: build, offline.

### robots-corpus-external

Severity: warning. Raised by: offline.

### robots-corpus-missing

Severity: error. Raised by: offline.

### robots-corpus-url-invalid

Severity: error. Raised by: offline.

### robots-no-wildcard

Severity: warning. Raised by: offline.

### robots-relative-sitemap

Severity: warning. Raised by: offline.

### robots-sitemap-duplicate

Severity: warning. Raised by: offline.

### robots-sitemap-outside-base

Severity: error. Raised by: offline.

### robots-sitemap-url-invalid

Severity: error. Raised by: offline.

### robots-unknown-line

Severity: warning. Raised by: offline.

### sitemap-canonical-mismatch

Severity: error. Raised by: offline.

### sitemap-external-unchecked

Severity: warning. Raised by: offline.

### sitemap-index-cycle

Severity: error. Raised by: offline.

### sitemap-index-empty

Severity: error. Raised by: offline.

### sitemap-index-loc-invalid

Severity: error. Raised by: offline.

### sitemap-mixed-content

Severity: error. Raised by: offline.

### sitemap-namespace-invalid

Severity: error. Raised by: offline.

### sitemap-path-invalid

Severity: error. Raised by: offline.

### sitemap-read-failed

Severity: error. Raised by: offline.

### sitemap-reference-duplicate

Severity: error. Raised by: offline.

### sitemap-reference-escape

Severity: error. Raised by: offline.

### sitemap-reference-missing

Severity: error. Raised by: offline.

### sitemap-reference-not-local

Severity: error. Raised by: offline.

### sitemap-root-invalid

Severity: error. Raised by: offline.

### sitemap-route-missing

Severity: error. Raised by: offline.

### sitemap-url-alias

Severity: error. Raised by: offline.

### sitemap-url-duplicate

Severity: error. Raised by: offline.

### sitemap-url-invalid

Severity: error. Raised by: offline.

### sitemap-url-loc-invalid

Severity: error. Raised by: offline.

### sitemap-url-origin

Severity: error. Raised by: offline.

### sitemap-urlset-empty

Severity: error. Raised by: offline.

### sitemap-xml-malformed

Severity: error. Raised by: offline.

### url-map-existing-output

Severity: warning. Raised by: build.

### url-map-public-file

Severity: warning. Raised by: build.

## Category: metadata

### aeo-head-author-removed

Severity: warning. Raised by: build.

### aeo-head-invalid

Severity: error. Raised by: build.

### aeo-head-multiple

Severity: error. Raised by: build.

### canonical-conflict

Severity: warning. Raised by: build.

### canonical-duplicate

Severity: warning. Raised by: build, offline, live.

### canonical-invalid

Severity: warning. Raised by: build.

### content-duplicate

Severity: warning. Raised by: build, offline, live.

### description-duplicate

Severity: warning. Raised by: build, offline, live.

### description-missing

Severity: warning. Raised by: build, offline, live.

### editorial-missing-attribution

Severity: info. Raised by: offline, live.

### editorial-review-reminder

Severity: info. Raised by: offline, live.

### managed-head-missing

Severity: warning. Raised by: build.

### metadata-conflict

Severity: warning. Raised by: build.

### metadata-duplicate

Severity: warning. Raised by: build.

### og-description-length

Severity: warning. Raised by: offline.

### og-image-missing

Severity: warning. Raised by: offline.

### og-image-relative

Severity: warning. Raised by: offline.

### og-title-length

Severity: warning. Raised by: offline.

### robots-meta-missing

Severity: warning. Raised by: offline.

### title-duplicate

Severity: warning. Raised by: build, offline, live.

### title-length

Severity: warning. Raised by: offline.

### twitter-card-type

Severity: warning. Raised by: offline.

## Category: markdown

### authored-source-fallback

Severity: info. Raised by: build.

### defuddle-failed

Severity: warning. Raised by: build.

### defuddle-invalid-options

Severity: warning. Raised by: build.

### defuddle-no-content

Severity: warning. Raised by: build.

### duplicate-alternate-link

Severity: warning. Raised by: offline.

### editorial-comparison-structure

Severity: info. Raised by: offline, live.

### editorial-faq-structure

Severity: info. Raised by: offline, live.

### editorial-howto-structure

Severity: info. Raised by: offline, live.

### editorial-long-paragraph

Severity: info. Raised by: offline, live.

### editorial-unanswered-question

Severity: info. Raised by: offline, live.

### editorial-unsourced-number

Severity: info. Raised by: offline, live.

### img-missing-alt

Severity: error. Raised by: offline.

### markdown-empty

Severity: error. Raised by: build, offline, live.

### markdown-html-residue

Severity: warning. Raised by: build, offline, live.

### markdown-no-h1

Severity: warning. Raised by: build, offline, live.

### markdown-raw-html

Severity: warning. Raised by: build, offline, live.

### markdown-renderer-duplicate-name

Severity: warning. Raised by: build.

### markdown-renderer-load-failed

Severity: warning. Raised by: build.

### markdown-renderer-runtime-load-failed

Severity: warning. Raised by: build.

### markdown-thin

Severity: warning. Raised by: build, offline, live.

### mdx-invalid-component-mapping

Severity: warning. Raised by: build.

### mdx-parse-failed

Severity: warning. Raised by: build.

### mdx-rendered-html-fallback

Severity: warning. Raised by: build.

### missing-md

Severity: error. Raised by: offline.

### no-alternate-link

Severity: warning. Raised by: offline.

### orphan-md

Severity: warning. Raised by: offline.

### page-html-unreadable

Severity: warning. Raised by: build.

## Category: corpus

### corpus-alias-content

Severity: error. Raised by: offline.

### corpus-alias-source-missing

Severity: error. Raised by: offline.

### corpus-artifact-duplicate

Severity: error. Raised by: offline.

### corpus-artifact-empty

Severity: warning. Raised by: offline.

### corpus-artifact-hash

Severity: error. Raised by: offline.

### corpus-artifact-missing

Severity: error. Raised by: offline.

### corpus-artifact-no-h1

Severity: error. Raised by: offline.

### corpus-artifact-read

Severity: error. Raised by: offline.

### corpus-artifact-shape

Severity: error. Raised by: offline.

### corpus-artifact-source

Severity: error. Raised by: offline.

### corpus-artifact-source-missing

Severity: error. Raised by: offline.

### corpus-artifact-source-tokens

Severity: error. Raised by: offline.

### corpus-artifact-tokens

Severity: error. Raised by: offline.

### corpus-artifact-utf8

Severity: error. Raised by: offline.

### corpus-chunk-fence

Severity: error. Raised by: offline.

### corpus-chunk-over-budget

Severity: warning. Raised by: build.

### corpus-chunk-unreferenced

Severity: warning. Raised by: offline.

### corpus-gzip-content

Severity: error. Raised by: offline.

### corpus-gzip-invalid

Severity: error. Raised by: offline.

### corpus-gzip-metadata

Severity: error. Raised by: offline.

### corpus-gzip-source-missing

Severity: error. Raised by: offline.

### corpus-manifest-base

Severity: error. Raised by: offline.

### corpus-manifest-canonical-missing

Severity: error. Raised by: build.

### corpus-manifest-format

Severity: error. Raised by: offline.

### corpus-manifest-json

Severity: error. Raised by: offline.

### corpus-manifest-no-eligible-pages

Severity: info. Raised by: build.

With `corpus.manifest` on, the build wrote no `/llms/manifest.json` (or no archive manifest such as `/v1/llms/manifest.json`) because no page in its scope is eligible for the corpus: every page is `noindex`, opted out with `no-llms` or `no-llms-full`, or excluded from the corpus, as on a staging site. It is also raised when a `rag:record` hook drops every record of a RAG file the host manifest needs as a canonical artifact; the archive manifests of versions are cut from the host manifest and are left out with it. One finding lists every manifest left out, across versions. A request for the path answers `404`. Eligibility depends on the page alone: when indexable pages exist but no enabled corpus family produces a canonical artifact for them (Markdown companions off with only `llms.txt` on, for example), the build raises `corpus-manifest-canonical-missing` instead.

### corpus-manifest-origin-missing

Severity: error. Raised by: build.

### corpus-manifest-read

Severity: error. Raised by: offline.

### corpus-manifest-self-reference

Severity: error. Raised by: offline.

### corpus-manifest-shape

Severity: error. Raised by: offline.

### corpus-manifest-skipped

Severity: warning. Raised by: build.

### corpus-page-chunk-metadata

Severity: error. Raised by: offline.

### corpus-page-chunk-missing

Severity: error. Raised by: offline.

### corpus-page-duplicate

Severity: error. Raised by: offline.

### corpus-page-hash

Severity: error. Raised by: offline.

### corpus-page-markdown-missing

Severity: error. Raised by: offline.

### corpus-page-markdown-url

Severity: error. Raised by: offline.

### corpus-page-markdown-utf8

Severity: error. Raised by: offline.

### corpus-page-shape

Severity: error. Raised by: offline.

### corpus-page-tokens

Severity: error. Raised by: offline.

### corpus-rag-origin-missing

Severity: error. Raised by: build.

### corpus-tokenizer-fallback

Severity: warning. Raised by: build.

### corpus-tokenizer-identity

Severity: error. Raised by: offline.

### corpus-tokenizer-load-failed

Severity: warning. Raised by: build.

### live-corpus-encoding-unchecked

Severity: info. Raised by: live.

### live-corpus-hash

Severity: error. Raised by: live.

### live-corpus-incomplete

Severity: info. Raised by: live.

### live-corpus-invalid

Severity: error. Raised by: live.

### live-corpus-tokenizer-unchecked

Severity: info. Raised by: live.

### live-corpus-tokens

Severity: error. Raised by: live.

### rag-chunk-over-budget

Severity: warning. Raised by: build.

### rag-no-eligible-pages

Severity: info. Raised by: build.

### small-corpus-first-block-omitted

Severity: warning. Raised by: build.

### small-corpus-preamble-over-budget

Severity: warning. Raised by: build.

### small-corpus-truncated

Severity: info. Raised by: build.

### small-corpus-wrapper-omitted

Severity: warning. Raised by: build.

## Category: structured-data

### audit-loopback-site-allowed

Severity: info. Raised by: offline, live.

Only with `astro-aeo audit --allow-loopback`, and only when the audited site origin is a loopback origin: `http:` or `https:` on any port, with the host `localhost`, a name ending in `.localhost`, an IPv4 address starting with `127.` (also IPv4-mapped, as `[::ffff:127.0.0.1]`), `[::1]`, or the unspecified `0.0.0.0` or `[::]` (for example `http://localhost:4322`), which marks a development build. The page scan then leaves out each finding of `schema.invalid-validation-url`, `schema.unsafe-url`, `schema.invalid-id`, `schema.invalid-reference` and `schema.relative-url-base-missing` whose only defect is that origin, and this one note reports how many it replaced. A loopback URL on another origin, and a value with any other defect (credentials, an unsafe scheme), still raises its error. Findings read from the build diagnostics manifest are never replaced: they carry no URL to check. Score neutral.

### authored-jsonld-invalid

Severity: warning. Raised by: build.

### authored-jsonld-malformed

Severity: warning. Raised by: build, offline, live.

### google-schema-incomplete

Severity: warning. Raised by: offline, live.

### google-schema-recommended

Severity: info. Raised by: offline, live.

### google-schema-required

Severity: warning. Raised by: offline, live.

### google-schema-unsupported

Severity: info. Raised by: offline, live.

### managed-graph-canonical-missing

Severity: warning. Raised by: build.

### managed-graph-invalid

Severity: error. Raised by: build.

### plugin-graph-inconsistent

Severity: error. Raised by: build.

### plugin-graph-validation

Severity: warning. Raised by: build.

### schema-corpus-canonical-missing

Severity: error. Raised by: build.

### schema-corpus-invalid

Severity: error. Raised by: build.

### schema-corpus-late-semantic-change

Severity: error. Raised by: build.

### schema-map-anonymous-entity

Severity: warning. Raised by: build.

### schema.duplicate-role

Severity: error. Raised by: build.

### schema.invalid-graph

Severity: error. Raised by: build, offline, live.

### schema.invalid-id

Severity: error. Raised by: build, offline, live.

### schema.invalid-known-id

Severity: error. Raised by: build.

### schema.invalid-known-ids

Severity: error. Raised by: build.

### schema.invalid-reference

Severity: error. Raised by: build, offline, live.

### schema.invalid-validation-url

Severity: error. Raised by: build, offline, live.

### schema.property-outside-domain

Severity: warning. Raised by: offline, live.

A property on a schema.org node whose types do not define it, either themselves or through a parent type: `brand` on a `SoftwareApplication`, for example. The message names the property, the node's types and up to five types that declare the property. The audit reads every JSON-LD script of a built page, the managed graph included, and checks each node with an `@type` at any depth when the `@context` in force makes schema.org the vocabulary: `https://schema.org` or `http://schema.org`, with or without a trailing slash, as the context, as `@vocab` or as an entry of a context array. As in JSON-LD, a nested `@context` extends the one in force (its terms and any `@vocab` it sets apply below it) and `null` resets it; any other remote context, or an `@import`, takes what it covers out of the check, since the audit cannot see the terms it defines. It skips a node with a type the vocabulary does not know, keys that start with `@` or contain `:`, terms a context in force defines, the property a Role node qualifies, and `-input` and `-output` constraints on an Action whose base property the Action or the node holding it defines (`query-input` on a `SearchAction`, `mathExpression-input` on a `SolveMathAction` under a `MathSolver`). With several types, a property one of them defines is fine. The vocabulary is generated from the installed `schema-dts` declarations, so it matches what the typed builders accept, pending schema.org terms included.

### schema.relative-url-base-missing

Severity: error. Raised by: build, offline, live.

### schema.scalar-conflict

Severity: error. Raised by: build.

### schema.scalar-conflict-resolved

Severity: warning. Raised by: build.

### schema.unresolved-reference

Severity: error. Raised by: build, offline, live.

### schema.unsafe-url

Severity: error. Raised by: build, offline, live.

## Category: internationalization

### aeo-head-locale-invalid

Severity: warning. Raised by: build.

### corpus-locale-canonical-missing

Severity: error. Raised by: offline.

### corpus-locale-canonical-order

Severity: error. Raised by: offline.

### corpus-locale-duplicate

Severity: error. Raised by: offline.

### corpus-locale-required

Severity: error. Raised by: build.

### corpus-locale-shape

Severity: error. Raised by: offline.

### corpus-page-locale-missing

Severity: error. Raised by: offline.

### corpus-version-current-required

Severity: error. Raised by: build, offline, live.

### hreflang-canonical-conflict

Severity: error. Raised by: build, offline, live.

### hreflang-duplicate-language

Severity: error. Raised by: build, offline, live.

### hreflang-invalid

Severity: error. Raised by: build, offline, live.

### hreflang-not-reciprocal

Severity: error. Raised by: build, offline, live.

### hreflang-return-missing

Severity: warning. Raised by: offline, live.

### hreflang-structured-precedence

Severity: error. Raised by: build, offline, live.

### hreflang-target-missing

Severity: error. Raised by: offline, live.

### hreflang-x-default-conflict

Severity: error. Raised by: build, offline, live.

### html-lang-missing

Severity: warning. Raised by: offline, live.

### page-language-invalid

Severity: error. Raised by: build, offline, live.

### page-language-unresolved

Severity: error. Raised by: build, offline, live.

### page-version-group-invalid

Severity: error. Raised by: build, offline, live.

### page-version-invalid

Severity: error. Raised by: build, offline, live.

### site-default-locale-invalid

Severity: error. Raised by: build, offline, live.

### sitemap-hreflang-canonical-mismatch

Severity: error. Raised by: offline.

### sitemap-hreflang-duplicate

Severity: error. Raised by: offline.

### sitemap-hreflang-invalid

Severity: error. Raised by: offline.

### sitemap-hreflang-not-reciprocal

Severity: error. Raised by: offline.

### sitemap-hreflang-target-missing

Severity: error. Raised by: offline.

### sitemap-hreflang-url-invalid

Severity: error. Raised by: offline.

### sitemap-hreflang-x-default-conflict

Severity: error. Raised by: offline.

### starlight-fallback-locale-excluded

Severity: info. Raised by: build, offline, live.

### version-alternate-conflict

Severity: error. Raised by: build, offline, live.

### version-alternate-identity-conflict

Severity: error. Raised by: build, offline, live.

### version-alternate-not-reciprocal

Severity: error. Raised by: build, offline, live.

### version-group-ambiguous

Severity: error. Raised by: build, offline, live.

## Category: links

### corpus-link-missing

Severity: error. Raised by: offline.

### link-anchor-missing

Severity: warning. Raised by: offline, live.

### link-internal-broken

Severity: error. Raised by: offline, live.

## Category: build

### artifact-commit-failed

Severity: error. Raised by: build.

### artifact-external-owner-preserved

Severity: warning. Raised by: build.

### artifact-external-owner-replaced

Severity: info. Raised by: build.

### artifact-generated-conflict

Severity: error. Raised by: build.

### artifact-group-skipped

Severity: warning. Raised by: build.

### artifact-invalid-destination

Severity: error. Raised by: build.

### artifact-invalid-pathname

Severity: error. Raised by: build.

### artifact-invalid-replacement-path

Severity: error. Raised by: build.

### artifact-invalid-representation

Severity: error. Raised by: build.

### artifact-redaction-failed

Severity: error. Raised by: build.

### audit-evidence-mismatch

Severity: warning. Raised by: offline.

### catalog-foreign-origin-companion

Severity: warning. Raised by: build.

### catalog-invalid-date

Severity: warning. Raised by: build.

### catalog-invalid-last-modified

Severity: warning. Raised by: build.

### catalog-invalid-origin

Severity: warning. Raised by: build.

### catalog-invalid-pathname

Severity: warning. Raised by: build.

### catalog-invalid-version

Severity: warning. Raised by: build.

### catalog-load-failed

Severity: warning. Raised by: build.

### catalog-missing-list-pages

Severity: warning. Raised by: build.

### catalog-owned-artifact-excluded

Severity: warning. Raised by: build.

### catalog-path-conflict

Severity: warning. Raised by: build.

### catalog-unconfigured-origin

Severity: warning. Raised by: build.

### catalog-unsupported-module-format

Severity: warning. Raised by: build.

### plugin-artifact-missing

Severity: error. Raised by: build.

### plugin-build-complete-isolated

Severity: error. Raised by: build.

### plugin-hook-recovered

Severity: warning. Raised by: build.

### plugin-html-delta-conflict

Severity: error. Raised by: build.

### prerendered-custom-404-negotiation

Severity: warning. Raised by: build.

### processing-cache-invalid

Severity: warning. Raised by: build.

### processing-cache-lock-unavailable

Severity: warning. Raised by: build.
