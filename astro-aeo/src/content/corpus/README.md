# Corpus: llms.txt, chunks and manifests

RAG records (`corpus.rag`) are documented in [Private RAG records](rag/README.md). A public
`rag.jsonl` file whose scope has no eligible page, or whose every record a `rag:record` hook
drops, is not published at all, and the build reports it once as `rag-no-eligible-pages`.

## Sections

`corpus.index.sections` groups pages in `llms.txt`. Each rule has a `title` and a `match` that is a glob string, an array of globs, a RegExp, a `{ locale, path }` object, or a predicate `(page) => boolean`. Rules are evaluated in order, first match wins. Empty sections are dropped. Pages matching no rule fall into `defaultSection`.

On a multilingual site, path rules are evaluated against the locale-relative pathname: a page grouped under locale `de` and served at `/de/blog/post` is matched as `/blog/post`, so one rule such as `/blog/**` applies inside every locale. Write rules without the locale prefix. A predicate still receives the page with its full `pathname`, plus `page.locale`: the locale the page is grouped under, or `null` or absent without i18n.

A `{ locale, path }` object holds when every key it gives holds, and needs at least one. `locale` is the locale the page is grouped under, compared exactly (a list means any of them), so a page without a locale never matches it. `path` is a glob or a list of globs, tested like a string rule against the locale-relative pathname. Any other key, an empty object, or an empty string or list is a configuration error. Prefer it to a predicate such as `(page) => page.locale === 'en'`: a function cannot cross into the server build, so it applies only in `astro build`, warns on every build, and is skipped in `astro dev` and at request time, where those pages fall through to the default section.

```js
corpus: {
  index: {
    sections: [
      { title: 'Home', match: '/' },
      { title: 'Guides', match: '/guides/**' },
      { title: 'Blog', match: /^\/\d{4}\/[^/]+$/ },
      { title: 'French blog', match: { locale: 'fr', path: '/blog/**' } },
      { title: 'English', match: { locale: 'en' } },
    ],
    defaultSection: 'Pages',
  },
}
```

Globs are segment-aware: `*` stays inside one path segment, `**` crosses segments and matches the base (`/blog/**` matches `/blog` and `/blog/post`). `/error` matches `/error` but not `/error-log`.

## Small corpora, chunks, manifests, and gzip

`corpus.small` builds a strict token-budgeted `llms-small.txt` from contiguous leading source
blocks. It uses stable round-robin allocation across locales, sections, and pages, counts wrappers
against the limit, and never summarizes or rewrites content. A page cut short by the budget is
reported as `small-corpus-truncated` with severity `info`, since that is the budget working; a page
whose first block does not fit (`small-corpus-first-block-omitted`) is a warning. `corpus.chunks`
splits full-corpus content at page, heading, paragraph, and fenced-code boundaries. Fences remain
indivisible and an oversized unit is emitted with a diagnostic rather than silently truncated.
Consecutive headings stay with their first content block. A complete heading section moves to
a fresh chunk when it fits there but not in the current chunk; trailing headings never form
an orphan chunk. Small-corpus allocation uses the same indivisible units. Only RAG records split
an oversized table, list or fence (see [Private RAG records](rag/README.md#oversized-tables-lists-and-code)).

Every decision against a chunk or small-corpus budget is taken on an exact count of the complete
candidate text, for any counter. The built-in counter gets there fast: within one plan it resumes
each count from the longest prefix it shares with a recently counted text, which gives the same
number as counting from the start (see `createApproximateTokenCounter`). A custom counter is
called on every complete candidate.

The built-in `astro-aeo-approx@1` counter is deterministic and explicitly approximate. A custom
local tokenizer module must default-export API version 1 with stable `name`, `version`,
`approximate`, and `count()` fields. It is probed twice. A load or preflight failure plans with the
built-in tokenizer from the start, and a count failure restarts the whole plan with it, so a
manifest never mixes identities. The `corpus-tokenizer-fallback` warning names which of the two
happened. The manifest records
`tokenizerFallback: { reason: "preflight" | "count" }` when this happens, without module paths,
exception messages, or options. Successful and unconfigured plans omit the field.

When enabled, `/llms/manifest.json` records locales, canonical artifacts, pages, and exact SHA-256
byte hashes of published companions. Pages without a `.md` companion (Markdown disabled, `no-dotmd`,
or `generateMarkdown: false`) keep a page record with `markdownUrl`, `tokenCount`, and `hash` set to
`null`. When a companion exists, `hash` and `tokenCount` match the emitted `.md` bytes after
`renderMarkdownDocument` (frontmatter, trailing newline, and last-modified footer included). Static
`corpus.compression.gzip` adds deterministic level-9 siblings for text corpus artifacts. Runtime
middleware serves every logical artifact except precompressed gzip and relies on provider transport
compression.

A manifest whose scope holds no eligible page (every page `noindex`, opted out with `no-llms` or
`no-llms-full`, or excluded from the corpus, as on a staging site) has nothing to describe, so it
is not written, and a request for its path answers `404`. The same holds when a `rag:record` hook
drops every record of a RAG file the host manifest needs as a canonical artifact; the archive
manifests of versions (`/v1/llms/manifest.json`) are cut from the host manifest and are left out
with it. A static build reports the skipped manifests once, in one
`corpus-manifest-no-eligible-pages` finding (severity `info`) that lists their paths across
versions; the build does not fail. Eligibility is a page-level fact: indexable pages that the
configuration keeps out of every enabled family (Markdown companions off with only `llms.txt` on,
for example) are eligible, so a manifest without a canonical artifact for them still fails the
build with `corpus-manifest-canonical-missing`. The reverse holds too: a page that an enabled
family lists keeps the manifest. With the default `pages.respectNoindex` a `noindex` page never
reaches the corpus, but a page kept with `index: false` (an authored directive, or `noindex` with
`pages.respectNoindex: false`) is still listed by `llms.txt` and `llms-full.txt`, which do not
read that directive, so the manifest describes it; only RAG leaves it out.

## Page versions

Version labels remain metadata-only unless `corpus.versions` is explicitly configured.
Opt in with `corpus: { versions: { current: 'v2', order: ['v1'] } }`: `current` is required,
unlabelled pages belong to it, and `order` lists unique safe version labels.

A page may carry a documentation version label: `version: 'v2'` on a catalog descriptor, on
`defineAeoPage`, or as `data.version` on a content entry. A label is one path segment of letters,
digits, `.`, `_` or `-` (at most 64 characters); anything else is ignored, and a catalog reports
`catalog-invalid-version`. The label appears on `AeoPageRecord`, on plugin page records, and on the
page's corpus manifest entry. Without `corpus.versions`, labels remain metadata-only and change
no generated artifact; an unversioned site keeps its existing bytes.

With version partitioning enabled, current-version corpus paths stay unchanged. Archives insert
one version segment beneath the existing base and locale topology:

| Family | Current | Archived `v1` |
| --- | --- | --- |
| Locale index | `/docs/fr/llms.txt` | `/docs/fr/v1/llms.txt` |
| Locale full corpus | `/docs/fr/llms-full.txt` | `/docs/fr/v1/llms-full.txt` |
| Locale chunk | `/docs/fr/llms/guide-0001.txt` | `/docs/fr/v1/llms/guide-0001.txt` |
| Compatibility alias (`both`) | `/docs/llms-fr.txt` | `/docs/v1/llms-fr.txt` |

A global or single-locale root family uses `/docs/v1/llms.txt` for the archive. Static gzip
siblings append `.gz` to these same paths. This partitions corpus artifacts, not project routes
or companion URLs. Locale topology is selected from the complete inventory, not independently
per version. Configured `order` sorts observed archives; other observed versions follow in
code-unit order. A configured archive with no inventory does not invent pages.

`/llms/manifest.json` joins all versions with `versions`, scoped locale/artifact records, and page
`versionAlternates`. Each observed archive also has `/v1/llms/manifest.json`, restricted to its
own records. Both include only artifacts that win ownership arbitration. An incomplete live
inventory still fails closed, and runtime manifests omit static gzip siblings.

Cross-version page matching removes only the configured base, configured locale prefix and
matching version prefix, each at most once. It matches within a locale, never between languages.
When routes have different names, supply `versionGroup` on `defineAeoPage`, a catalog descriptor,
or content-entry data:

```js
defineAeoPage({ source: entry, version: 'v1', versionGroup: 'installation' });
```

Generated alternatives use `{ kind: 'version', version: 'v1', url: 'https://example.com/v1/install/' }`.
Existing `{ language: 'fr', url: '...' }` hreflang alternatives are unchanged and never treated as
version links. Version metadata crosses immutable plugin page boundaries; build hooks and live
corpus hooks see reciprocal alternatives after collection. Ambiguous logical identities and
conflicting declared version alternatives are errors, not guessed links. Audits check reciprocity
and locale/version identity among known records. Authored canonicals and graph identities remain
authoritative.

## Request-time corpora

Request-time middleware owns `llms.txt` and `llms-full.txt` when at least one project page
route renders on demand, because those pages are outside the build's reach. When every page
route is prerendered the build emits both files even if an adapter is installed, and they
contain every `getStaticPaths()` result.

In that case the middleware declines those paths, along with the schema corpus, rather than
answering with a second and shorter list: a request-time render cannot expand
`getStaticPaths()`. Every supported adapter serves static assets before the application, so
the emitted file answers. A deployment that reaches the application first, such as
`@astrojs/node` in middleware mode mounted ahead of its own static handler, receives `404`
instead. Serve your static output before the Astro handler.

Once middleware owns them, both files render each known route through the
application so page markers behave normally. Each route is rendered serially through
Astro's in-process rewrite pipeline: no network destination is derived from the Host
header, the trusted rewrite capability exists only in process, and caller credentials
are not copied into corpus renders. The one exception is the development rewrite
fallback described under [Dynamic routes and catalogs](../page/README.md#dynamic-routes-and-catalogs), which re-requests a single page
from the development server's own bound address after an in-process rewrite has failed,
and which is never present in a production or adapter build. `corpus.runtime.maxPages` defaults to 50. A larger
corpus returns `503` with `Cache-Control: no-store`, without partial output. Raise the
limit or select `'unlimited'` only when the deployment can safely absorb that work.
A hybrid inventory containing a prerendered page that Astro cannot rewrite also returns `503`,
rather than silently dropping that known page. Its build-time `.md` companion remains available.
No production loopback fallback bypasses this restriction.

Temporary source failures also return a sanitized, non-cacheable `503`, never a successful
shorter text or schema corpus. This includes rendering, transport and body-read failures,
server errors and partial or unusably encoded HTML. GET and HEAD share the
failure status. Anonymous authorization denials, redirects, missing routes, non-HTML routes
and explicit page opt-outs remain valid exclusions; plugin and semantic errors retain `500`.
Astro 6.0-6.2 receives `503` for request-time corpora because those
versions do not expose a disposable request state. Their closure-held client address,
cookies, and session cannot be replaced securely for an anonymous corpus render. The
response reports an unrecognized request state rather than an Astro version, because the
middleware can only observe the shape it was handed.
Build-time corpus artifacts and authenticated direct `.md` requests are unaffected.
Production and preview also return `503` with `Cache-Control: no-store` when a known page
cannot be collected: a failed rewrite, upstream server error, or unusable HTML response
must not produce a successful but incomplete corpus. This covers index/full/small corpora,
aliases, chunks, manifests, and schema graph/map. Authentication denials, redirects,
non-content responses, `noindex`, and opted-out pages remain intentional exclusions.
A mixed static/server site also fails closed if its adapter cannot render a known
prerendered page during collection; its built Markdown companion remains available.
Astro 6.3 and newer use a separate disposable request state for every serialized
corpus render, including streams whose cancellation never settles. This requirement
also applies when a live corpus uses automatic dynamic-route discovery. Ordinary HTML
and direct `.md` requests remain independent of aggregate discovery.

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `corpus-artifacts.js` | `planCorpusArtifacts`: the planner entry. Plans every logical (uncompressed) corpus artifact, the manifest and RAG records as strings, versioned or not, and restarts with the built-in tokenizer when a custom count fails. Edge-safe, used at build and request time. |
| `plan-text.js` | The text adder of one plan attempt and the plan scope and run objects every stage receives. Edge-safe. |
| `plan-families.js` | The stages of one plan attempt, in call order: `llms.txt` and `llms-full.txt`, small corpora, chunks, locale aliases, companion token counts and the RAG family. Edge-safe. |
| `plan-helpers.js` | Locale groups, section and page shapes, canonical artifact selection, deployed hrefs and planner diagnostics, among them the `rag-no-eligible-pages` and `corpus-manifest-no-eligible-pages` findings and `hasCorpusEligiblePage`, the page-level check that decides between that info and the manifest errors. Edge-safe. |
| `plan-manifest.js` | Builds the host-local manifest of an unversioned plan from its artifacts and token counts, or reports why there is none: an error for a missing origin or canonical artifact, an info when no page is eligible. Edge-safe. |
| `corpus-manifest.js` | Normalizes, sorts, hashes and serializes `CorpusManifestV1`. Edge-safe. |
| `corpus-plan.js` | `allocateSmallCorpus` (the token-budgeted `llms-small.txt`) and `planSectionChunks`. Edge-safe. |
| `corpus-blocks.js` | Scans Markdown into indivisible headings, paragraphs and fences, and spells section slugs and chunk paths. Edge-safe. |
| `markdown-units.js` | Heading-aware indivisible units built from those blocks, shared by chunk and RAG planning. Each unit also carries its block kind and the number of headings in front of the block, which RAG uses to split an oversized table, list or fence. Edge-safe. |
| `corpus-tokenizer.js` | The built-in `astro-aeo-approx@1` counter and its resuming per-plan form, custom tokenizer validation, the fixed probes and the tokenizer transaction `runCorpusPlanWithTokenizer`. Edge-safe. |
| `corpus-topology.js` | Corpus path shapes: chunk topology, archive prefixes (`corpusPathname`), version order, cheap ownership checks (`isPotentialCorpusArtifactPath`) and the route patterns the integration injects (`corpusRoutePatterns`). Edge-safe. |
| `render-llms-txt.js` | Section matching, eligibility, entry lines and the `llms.txt` and `llms-full.txt` renderers for one locale. Edge-safe. |
| `render-corpus.js` | The root language directory, grouped multi-locale corpora, sectioned corpora and chunk fragments. Edge-safe. |
| `versions/version-pages.js` | Version identity of a page and reciprocal version alternates within a locale. Edge-safe. |
| `versions/version-corpus.js` | `planVersionCorpus`: partitions one plan by version inside a single tokenizer transaction, and merges the skip findings of its versions into one each. Edge-safe. |
| `build/emit-corpus.js` | `stageCorpusArtifacts`: writes the plan through the artifact writer, adds deterministic gzip siblings and their manifest records. Build time. |
| `build/preload-tokenizer.js` | Preflights a configured tokenizer module in `astro:config:done` and hands the virtual module what it needs to import it at runtime. Converts Windows drive and UNC paths to file URLs like the renderer resolver. Build time. |
| `runtime/load-tokenizer.js` | Loads and checks the configured tokenizer once per server graph at request time, falling back to `astro-aeo-approx@1`. Edge-safe. |
| `rag/` | Private and public RAG records: see the [RAG README](rag/README.md#working-on-this-code). |

### Allowed imports

`corpus` may import `cache`, `markdown`, `page` and `shared`. It is imported by `serving`,
`analytics`, `audit`, `reports` and `integration`. The folder is mixed: its root files,
`versions/`, `runtime/` and the root of `rag/` are edge-safe, meaning they are built into the
user's server or edge function and may not import `node:` modules or any Node-zone file. `build/`
and `rag/build/` are in the Node zone, and only they import `cache` (which is wholly Node).
Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `planCorpusArtifacts` has no filesystem or Node dependency. The build (`build/emit-corpus.js`) and
  the request-time server (`src/request/serving/serve/corpus.js`) run the same planner. Only a
  static build adds gzip siblings (level 9, `mtime` 0, so the bytes are deterministic); the
  middleware serves the exact strings and relies on transport compression.
- Public corpus artifacts, RAG JSONL and gzip siblings are written through the ordinary artifact
  writer, which arbitrates ownership.
- Do not pre-filter pages by origin before planning. The planner picks the topology and the root
  language directory from the complete inventory and filters to this host's origin itself.
- A page with no resolved locale under a locale-prefixed topology is a `corpus-locale-required`
  error, never a public `/null/` path.
- The stages in `plan-families.js` run in a fixed order, and the order of their `addText` and
  `count` calls is the order of the artifacts and of the token counts.
  `corpus-plan-matrix.test.js` records that order.
- Companion Markdown is counted only when `corpus.manifest.enabled`: the manifest is the only
  reader of those counts, so without it a live corpus request makes no tokenizer call per
  companion, and a tokenizer that fails only on a companion cannot force a fallback.
- One tokenizer transaction covers a whole plan, every version included. When a custom tokenizer
  fails to load or fails preflight, the plan runs with `astro-aeo-approx@1` from the start; when
  it fails any count, the whole plan restarts with `astro-aeo-approx@1`. Either way no manifest
  mixes tokenizer identities, and the `corpus-tokenizer-fallback` warning says which of the two
  happened. A failed build preflight records `corpus-tokenizer-load-failed`.
- `CORPUS_TOKENIZER_PROBES` are part of the tokenizer contract, so the build and the runtime
  preflight a module the same way. At runtime a module whose name, version or `approximate` flag
  differs from the preflight is replaced by the built-in counter.
- A budget decision always counts the complete candidate text; no count is summed from parts or
  estimated from a bound, so a custom counter need not be additive or monotone. For
  `astro-aeo-approx@1` only, `runCorpusPlanWithTokenizer` hands the planner a counter that resumes
  from a checkpoint of a shared prefix. The algorithm is a left-to-right scan whose whole state is
  the running total and the open Latin run, so this is exact; checkpoints are never placed after a
  high surrogate. `corpus-plan-equivalence.test.js` holds the 2.2.0 counter and chunk planner and
  compares them with the current ones.
- `planSectionChunks` marks its boundary decisions as transient counts and counts each published
  chunk again in `finalize`. The build's `tokenization-v1` cache stores only counts that are not
  transient, and it receives the hint only for the built-in counter: a custom counter may be slow,
  so all of its counts stay cacheable. The hint never changes which texts are counted, or in what
  order, so `corpus-plan-matrix.test.js` sees the same cache-hook calls.
- The small corpus never summarizes or rewrites content. It allocates leading blocks round-robin
  and counts complete rendered candidates, so a custom counter does not need to be additive.
  Headings, paragraphs and fences stay whole; an unclosed fence takes the rest of the document.
- Versioned corpora partition the shared corpus plan, never the Markdown or extraction pipeline.
  Version identity removes only the configured base, the locale prefix and the matching version
  prefix, never an arbitrary segment, and ambiguous version groups fail closed.
- Archive prefixes go beneath an existing locale prefix; current-version paths do not change.
  Paths inside a plan are app-relative, and the Astro base is added only where a path is emitted
  (deployed hrefs, the manifest and the writer).
- `isPotentialCorpusArtifactPath` is a cheap candidate check, never authority over a real project
  route. `corpusRoutePatterns` is the single route-pattern plan the integration injects.
- The renderers in `render-llms-txt.js` and `render-corpus.js` never depend on a filesystem path,
  because they also run at request time.
- Manifest normalization clones its input; caller-owned arrays are never mutated.
- A public RAG file with no record is never planned (or, when hooks drop every record, removed
  after them), so no artifact, gzip sibling or manifest entry names it and the middleware answers its path like any absent corpus path. Its one
  `rag-no-eligible-pages` finding is merged across versions (see the
  [RAG README](rag/README.md#invariants)).
- A manifest is written only when its scope has an eligible page. With no page that an enabled
  family lists (`locales` is empty in `plan-manifest.js`) and none that passes the page-level
  check (`hasCorpusEligiblePage` in `plan-helpers.js`, which never reads the configuration), the
  plan holds no manifest and one `corpus-manifest-no-eligible-pages`
  info instead of `corpus-manifest-canonical-missing`, so a `noindex` staging site builds with
  the default `validation.failOn`. `versions/version-corpus.js` merges the paths of the aggregate and of every
  archive into that one finding, and `finishRagPlan` (`rag/rag-plan.js`) drops a manifest whose
  canonical RAG file a hook emptied and adds its path to that finding; when that is the host
  manifest, every archive manifest goes with it, because `build/emit-corpus.js` cuts each
  archive from the host manifest, so build and request time agree. Isolation withholds the
  manifest without it. A request-time plan with the info is no failure, so the middleware
  answers the manifest path `404` like any absent corpus path, and `build/emit-corpus.js`
  reserves the path without a finding when the middleware owns the corpus. Eligible pages
  without a canonical artifact keep the error.

### Tests

| Test | Covers |
| --- | --- |
| `corpus-artifacts.test.js` | The planner: locale families, chunks, small corpora, the manifest, unresolved locales and tokenizer fallback disclosure. |
| `corpus-plan-matrix.test.js` | Pins artifact order, diagnostics, token counts and cache-hook calls of the unversioned plan against file snapshots in `fixtures/corpus/plan-matrix`, and the manifest errors and the skip info of its edges in every mode. |
| `corpus-plan.test.js` | Small-corpus allocation and section chunks. |
| `corpus-plan-equivalence.test.js` | The 2.2.0 counter and chunk planner against the current ones over generated corpora: every code unit, surrogate edges, budgets from 1 token, oversized units, a non-additive custom counter, and which counts are transient. |
| `corpus-blocks.test.js`, `markdown-units.test.js` | Block scanning, slugs, chunk paths and indivisible units. |
| `corpus-tokenizer.test.js` | The built-in counter, custom module validation and the rerun on failure. |
| `corpus-manifest.test.js` | Manifest hashing, normalization and sorting. |
| `corpus-topology.test.js` | Archive prefixes and which families may claim archive paths. |
| `render-llms-txt.test.js`, `llms-txt-sections.test.js`, `render-corpus.test.js` | The text renderers and section rules. |
| `versions/version-pages.test.js`, `versions/version-corpus.test.js` | Version identity, reciprocal alternates, the per-version plan and manifests skipped across versions. |
| `versions/version-corpus.e2e.test.js` | A real `astro build` of a temporary project under `.astro/version-topology-e2e-*`: locale and version corpora under a base. |
| `build/emit-corpus.test.js` | Staging through the writer, gzip, ownership loss, cache invalidation, that only published counts are cached, and skipped RAG files and manifests (reported by a static build, reserved for middleware). |
| `build/preload-tokenizer.test.js`, `runtime/load-tokenizer.test.js` | Tokenizer specifier resolution and the memoized runtime fallback. |

`src/engine/integration/golden-output.e2e.test.js` also compares the built `llms.txt` and `llms-full.txt` with
`fixtures/golden/golden-1.0/expected.json`, frozen output of the 1.0 release: never refresh it
from the current implementation. All of these run in the `unit` project:

```bash
pnpm test src/content/corpus/
pnpm test src/engine/integration/golden-output.e2e.test.js
```

The `plan-matrix` snapshots are not frozen history, but a change to them is a change in artifact
order or counts. Update them with `pnpm test src/content/corpus/corpus-plan-matrix.test.js -u` only
when that change is intended.
