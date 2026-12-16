# llms.txt and llms-full.txt

Astro-AEO writes two files at the root of your site: `llms.txt`, an index with one line per page, and `llms-full.txt`, the content of every page in one file. An AI assistant reads the first to learn what your site holds and the second to take it in at once. Together with the optional files on this page they are the site's corpus.

Both files are on by default. Read this page to group the index into sections, to add smaller or split files, to keep versions of your docs apart, or to learn how a server builds these files on request.

## Example

With one option, the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) builds this `llms.txt`:

```markdown
# Field Notes: A Blog About Static Sites

## Posts

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.

## Pages

- [Field Notes: A Blog About Static Sites](/index.md): Notes on building fast static sites.
```

Each line is one page: its title, a link to its companion (the Markdown copy of the page), and its description. The "Posts" heading comes from the option:

```js
// astro.config.mjs
aeo({
  corpus: { index: { sections: [{ title: 'Posts', match: '/blog/**' }] } },
});
```

`llms-full.txt` holds the same pages in full, each under its title, URL and description:

```markdown
# Field Notes: A Blog About Static Sites

---

# Why Static Sites Still Win in Practice

URL: https://www.example.com/blog/first-post/
Description: The case for shipping plain files.

# Why Static Sites Still Win in Practice

This example page carries enough plain prose for a useful Markdown companion. ...
```

## Check it works

```bash
astro build
cat dist/llms.txt
npx astro-aeo audit
```

Every page you expect has a line in `dist/llms.txt`. In `astro dev` both files are served live, at `/llms.txt` and `/llms-full.txt`.

## Options

All of these sit under `corpus` in the integration's options. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `index.enabled` | `true` | Writes `llms.txt` |
| `index.sections` | `[{ title: 'Home', match: '/' }]` | Groups pages under headings; the first rule that matches wins |
| `index.defaultSection` | `'Pages'` | The heading for pages no rule matches; `false` leaves those pages out |
| `index.includeDescriptions` | `true` | Adds each page's description to its line |
| `index.showLastModified` | `false` | Adds each page's last-modified date to its line |
| `index.includeHtmlOnly` | `false` | Lists a page that has no companion, with a link to its HTML, instead of leaving it out |
| `full.enabled` | `true` | Writes `llms-full.txt` |
| `full.mode` | `'all'` | Which pages the full file holds: `'all'`, `'index'` (the home page of each locale) or `'first-page-only'` (the first page) |
| `small.enabled`, `small.maxTokens` | `false`, `20_000` | Writes `llms-small.txt`, the opening of each page within a token budget |
| `chunks.enabled`, `chunks.maxTokensPerFile` | `false`, `100_000` | Splits the full content into files under `/llms/`, one series per section |
| `manifest.enabled` | `false` | Writes `/llms/manifest.json`, a list of every file and page with hashes |
| `versions` | not set | Keeps versions of your docs apart, for example `{ current: 'v2', order: ['v1'] }` |
| `tokenizer` | not set | A module of your own that counts tokens, `{ module, options? }` |
| `compression.gzip` | `false` | Adds a `.gz` file beside each text file of a static build |
| `runtime.maxPages` | `50` | The largest site a server builds these files for on request, or `'unlimited'` |

RAG records (`corpus.rag`) have their own page: [RAG records](rag/README.md).

<a id="sections"></a>

## How do I group pages into sections?

Give `corpus.index.sections` a list of rules. Each rule has a `title` and a `match`. Rules are tried in order and the first match wins. A section with no page is dropped, and a page that matches no rule goes to `defaultSection`.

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

A `match` is one of:

- **A glob, or a list of globs.** Globs follow the parts of a path: `*` stays inside one part, `**` crosses parts and also matches the base, so `/blog/**` matches `/blog` and `/blog/post`. `/error` matches `/error` but not `/error-log`.
- **A regular expression.**
- **A `{ locale, path }` object.** It matches when every key it gives matches, and it needs at least one key. `locale` is the locale the page is grouped under, compared exactly (a list means any of them), so a page without a locale never matches it. `path` is a glob or a list of globs. Any other key, an empty object, or an empty string or list is a configuration error.
- **A function `(page) => boolean`.** A function works in `astro build` only: it cannot cross into the server build, so it warns on every build and is skipped in `astro dev` and on the server, where its pages fall into the default section. Prefer `{ locale, path }` to a function such as `(page) => page.locale === 'en'`.

## How do I write section rules for a site in several languages?

Write the path without the locale prefix. Path rules are tested against the path inside the locale: a page grouped under locale `de` and served at `/de/blog/post` is matched as `/blog/post`, so one rule such as `/blog/**` applies in every locale. To aim at one locale, use `{ locale: 'fr', path: '/blog/**' }`.

A function still receives the page with its full `pathname`, plus `page.locale`: the locale the page is grouped under, or `null` or absent on a site without i18n.

<a id="small-corpora-chunks-manifests-and-gzip"></a>

## How do I make a smaller file for a model with a small context?

Turn on `corpus.small`. It writes `llms-small.txt`: the opening blocks of each page, within a strict token budget (`maxTokens`, 20,000 by default).

- The budget is shared in turns between locales, sections and pages, and the headings and separators around the pages count against it.
- Your text is never summarized or rewritten. Headings, paragraphs and code blocks stay whole.
- A page cut short by the budget is reported as `small-corpus-truncated` (an `info`: that is the budget working). A page whose first block does not fit is reported as `small-corpus-first-block-omitted` (a warning).

## How do I split a large site into several files?

Turn on `corpus.chunks`. It splits the full content into files of at most `maxTokensPerFile` tokens, such as `/llms/posts-0001.txt`, one series per section.

- A split falls between pages, headings, paragraphs or code blocks. A code block is never divided.
- A heading stays with the first block under it, and several headings in a row stay together. A whole heading section moves to a new file when it fits there but not in the current one, and a file never ends with headings alone.
- A single block larger than the budget is written whole and reported, never cut silently. Only RAG records divide an oversized table, list or code block (see [RAG records](rag/README.md#oversized-tables-lists-and-code)).

`llms-small.txt` uses the same indivisible blocks.

## How are tokens counted?

The built-in counter, `astro-aeo-approx@1`, is deterministic and approximate. Every decision against a budget counts the complete candidate text exactly with the counter in use.

To count with a model's own tokenizer, set `corpus.tokenizer` to a local module. The module default-exports an object of API version 1 with stable `name`, `version`, `approximate` and `count()` fields, and its `count()` is called on every complete candidate. Astro-AEO probes the module twice before it trusts it:

- If the module fails to load or fails the probe, the whole plan uses the built-in counter from the start.
- If a count fails later, the whole plan starts again with the built-in counter.

Either way no manifest mixes two counters. The `corpus-tokenizer-fallback` warning says which of the two happened, and the manifest records `tokenizerFallback: { reason: "preflight" | "count" }`, without module paths, exception messages or options. A plan that succeeds, or has no tokenizer configured, omits the field.

## How do I publish a list of every file with hashes?

Turn on `corpus.manifest`. `/llms/manifest.json` records the locales, the main file of each, every page, and the exact SHA-256 hash of each published companion:

```json
{
  "version": 1,
  "origin": "https://www.example.com",
  "base": "/",
  "tokenizer": { "name": "astro-aeo-approx", "version": "1", "approximate": true },
  "locales": [{ "origin": "https://www.example.com", "locale": "en", "language": "en", "canonicalArtifact": "/llms.txt" }],
  "pages": [
    {
      "id": "/",
      "canonicalUrl": "https://www.example.com/",
      "markdownUrl": "https://www.example.com/index.md",
      "section": "Pages",
      "tokenCount": 132,
      "hash": "sha256:51b85611f7be6741ff009b694e7259cc2d4b0607702e3901bb2e31fc1683f6aa",
      "chunks": ["/llms/pages-0001.txt"]
    }
  ]
}
```

(Shortened: each page record also carries its origin, locale, language, source strategy and modified date.)

- `hash` and `tokenCount` describe the bytes of the published `.md` file, with its frontmatter, trailing newline and last-modified footer.
- A page without a companion (Markdown turned off, `no-dotmd`, or `generateMarkdown: false`) keeps its record, with `markdownUrl`, `tokenCount` and `hash` set to `null`.
- `corpus.compression.gzip` adds a deterministic level-9 `.gz` file beside each text file of a static build. A server serves every file except those `.gz` copies and leaves compression to the host.

<a id="page-versions"></a>

## How do I keep versions of my docs apart?

Set `corpus: { versions: { current: 'v2', order: ['v1'] } }` and label your pages. `current` is required, pages without a label belong to it, and `order` lists the other version labels, each once.

A page carries its label as `version: 'v2'` on a catalog descriptor, on `defineAeoPage`, or as `data.version` on a content entry. A label is one path segment of letters, digits, `.`, `_` or `-` (at most 64 characters); anything else is ignored, and a catalog reports `catalog-invalid-version`. The label appears on `AeoPageRecord`, on plugin page records, and on the page's manifest entry.

Without `corpus.versions`, labels are information only: they change no generated file, and a site without versions keeps its existing bytes.

With it, the files of the current version stay where they are. Each older version gets its own files, one version segment below the existing base and locale:

| Family | Current | Archived `v1` |
| --- | --- | --- |
| Locale index | `/docs/fr/llms.txt` | `/docs/fr/v1/llms.txt` |
| Locale full corpus | `/docs/fr/llms-full.txt` | `/docs/fr/v1/llms-full.txt` |
| Locale chunk | `/docs/fr/llms/guide-0001.txt` | `/docs/fr/v1/llms/guide-0001.txt` |
| Compatibility alias (`both`) | `/docs/llms-fr.txt` | `/docs/v1/llms-fr.txt` |

- A site with one locale, or one global family, uses `/docs/v1/llms.txt` for the archive. Static gzip files append `.gz` to these same paths.
- This divides the corpus files only, not your routes and not the companion URLs.
- The locale layout is chosen from all pages together, not per version.
- `order` sorts the archives that exist; other versions found on pages follow in code-unit order. A version named in `order` with no page creates nothing.

`/llms/manifest.json` joins all versions with `versions`, scoped locale and file records, and page `versionAlternates`. Each archive also has its own `/v1/llms/manifest.json`, limited to its own records. Both list only files that win ownership arbitration (the build's check of who may write a path). On a server, an incomplete page list still answers `503` (see below), and the manifest omits the static gzip files.

### Matching a page across versions

To find the same page in another version, Astro-AEO removes only the configured base, the configured locale prefix and the matching version prefix from its path, each at most once. It matches inside one locale, never between languages. When the routes have different names, give both pages the same `versionGroup`, on `defineAeoPage`, a catalog descriptor or content-entry data:

```js
defineAeoPage({ source: entry, version: 'v1', versionGroup: 'installation' });
```

Generated alternatives use `{ kind: 'version', version: 'v1', url: 'https://example.com/v1/install/' }`. Existing `{ language: 'fr', url: '...' }` hreflang alternatives are unchanged and are never treated as version links. Version data reaches plugins: build hooks and live corpus hooks see alternatives that point both ways once the pages are collected. An ambiguous identity, or declared version alternatives that conflict, is an error, not a guess. Audits check that known records point back at each other and agree on locale and version. Canonical URLs and graph identities you wrote stay authoritative.

<a id="request-time-corpora"></a>

## How does this work on a server-rendered site?

If every page route is prerendered, the build writes the files, with or without an adapter, and they contain every `getStaticPaths()` result. The server then leaves those paths (and the schema corpus) to the files: a render on request cannot expand `getStaticPaths()`, so it would answer with a second, shorter list. Every supported adapter serves static files before the application, so the built file answers. A deployment that reaches the application first, such as `@astrojs/node` in middleware mode mounted ahead of its own static handler, gets `404` instead: serve your static output before the Astro handler.

If at least one page route renders on demand, the server builds `llms.txt` and `llms-full.txt` on request, because the build cannot know those pages.

- Each known route is rendered through the application, one after another, inside the process, so page markers behave normally.
- No network address is derived from the `Host` header, and the caller's credentials are not copied into these renders.
- The one exception is in development: after a render inside the process has failed, the dev server asks its own bound address for that single page (see [Dynamic routes and catalogs](../page/README.md#dynamic-routes-and-catalogs)). That fallback is never part of a production or adapter build.
- Ordinary HTML requests and direct `.md` requests do not depend on any of this.

<a id="when-the-server-answers-503"></a>

### When the server answers 503

A server never answers with a list that has pages missing. It answers `503` with `Cache-Control: no-store`, for GET and HEAD alike, and with no partial output, in these cases:

- **The site is larger than `corpus.runtime.maxPages`** (50 by default). Raise the limit, or set `'unlimited'`, only when the deployment can absorb that work.
- **A known page cannot be collected**: a failed render, a transport or body-read failure, a server error, or HTML that is partial or cannot be decoded. The message is sanitized.
- **A mixed static and server site whose adapter cannot render a known prerendered page** while collecting. Nothing falls back to a network request in production.
- **Astro 6.0 to 6.2.** Those versions offer no disposable request state, so the client address, cookies and session of the caller cannot be replaced safely for an anonymous render. The response reports an unrecognized request state rather than an Astro version, because the middleware can only see the shape it was handed. Astro 6.3 and newer use a separate disposable request state for every render, including streams whose cancellation never settles. The same requirement applies when a live corpus discovers dynamic routes automatically.

This covers the index, full and small files, aliases, chunks, manifests, and the schema graph and map. In every case the companions the build wrote stay available, and so do direct `.md` requests with the caller's own credentials.

Left out on purpose, without an error: pages that deny anonymous access, redirects, missing routes, responses that are not HTML content, `noindex` pages and pages that opted out. Plugin and semantic errors keep their `500`.

## Good to know

- **A file with nothing in it is not written.** A manifest whose scope holds no eligible page (every page is `noindex`, opted out with `no-llms` or `no-llms-full`, or excluded, as on a staging site) is not written, and a request for its path answers `404`. A static build reports the skipped manifests once, in one `corpus-manifest-no-eligible-pages` finding (`info`) that lists their paths across versions; the build does not fail.
- **The same holds for RAG files.** A public `rag.jsonl` file whose scope has no eligible page, or whose every record a `rag:record` hook drops, is not published, and the build reports it once as `rag-no-eligible-pages`. When the manifest needs that file as a locale's main file, the manifest is left out too, together with the manifests of archived versions, which are cut from it.
- **Eligible is a fact about the page.** A page that can be indexed is eligible even when your configuration keeps it out of every enabled file (companions off with only `llms.txt` on, for example). A manifest that has no main file for such pages still fails the build with `corpus-manifest-canonical-missing`. The reverse also holds: a page that an enabled file lists keeps the manifest.
- **`noindex` and the files.** With the default `pages.respectNoindex`, a `noindex` page never reaches the corpus. A page kept with `index: false` (a directive you wrote, or `noindex` with `pages.respectNoindex: false`) is still listed by `llms.txt` and `llms-full.txt`, which do not read that directive, so the manifest describes it. Only RAG leaves it out.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 22 under `corpus` (those of RAG records aside), none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 56 rules in the [corpus category](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#category-corpus) of the rule reference.
- **Follows:** the [llms.txt proposal](https://llmstxt.org/), a community proposal and not an IETF or W3C standard.
- **Performance:** a release fails if planning the chunks of a generated 360-page corpus takes more than 20 seconds.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
