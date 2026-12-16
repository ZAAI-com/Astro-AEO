# AeoHead and managed metadata

`AeoHead` is one component for a page's `<head>`. It writes the page's metadata (title, description, canonical URL, Open Graph and Twitter tags) and puts the page's entities into the managed graph script: the one JSON-LD script Astro-AEO writes and keeps in each page.

Read this page to use `AeoHead`, to learn which canonical URL a page gets, or to fill in missing metadata for a whole site. Without `AeoHead`, every page that can be indexed still gets a managed graph script that describes the site and the page.

## Example

`AeoHead` is the primary interface for metadata and one managed graph script. Place it inside the page's `<head>`:

```astro
---
import { AeoHead } from 'astro-aeo/components';
import { createArticle, createGraph, createId } from 'astro-aeo/schema';

const canonical = new URL(Astro.url.pathname, Astro.site);
const article = createArticle({
  '@id': createId('#article', canonical),
  headline: 'A stable semantic page',
  datePublished: '2026-08-11T09:30:00+02:00',
  dateModified: '2026-08-18T12:00:00Z',
});
const graph = createGraph([article]);
---
<head>
  <AeoHead
    title="A stable semantic page"
    description="Metadata and JSON-LD from one component."
    canonical={canonical}
    openGraph={{ type: 'article' }}
    twitter={{ card: 'summary' }}
    graph={graph}
  />
</head>
```

Built as `/guide/` on `https://www.example.com`, the page's `<head>` holds these tags (one per line here; the page has them on one line):

```html
<title>A stable semantic page</title>
<meta name="description" content="Metadata and JSON-LD from one component.">
<link rel="canonical" href="https://www.example.com/guide/">
<meta property="og:type" content="article">
<meta property="og:title" content="A stable semantic page">
<meta property="og:description" content="Metadata and JSON-LD from one component.">
<meta property="og:url" content="https://www.example.com/guide/">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="A stable semantic page">
<meta name="twitter:description" content="Metadata and JSON-LD from one component.">
<script type="application/ld+json" data-astro-aeo-graph>{"@context":"https://schema.org","@graph":[{"@id":"https://www.example.com/guide/#article","@type":"Article","dateModified":"2026-08-18T12:00:00Z","datePublished":"2026-08-11T09:30:00+02:00","headline":"A stable semantic page"},{"@id":"https://www.example.com/#website","@type":"WebSite","inLanguage":"en","url":"https://www.example.com/"},{"@id":"https://www.example.com/guide/#webpage","@type":"WebPage","description":"Metadata and JSON-LD from one component.","inLanguage":"en","name":"A stable semantic page","url":"https://www.example.com/guide/"}]}</script>
<link rel="alternate" type="text/markdown" href="/guide.md">
```

The script marked `data-astro-aeo-graph` is the managed graph script. It holds the `Article` you passed and two entities Astro-AEO inferred, the `WebSite` and the `WebPage`. The last line does not come from `AeoHead`: it links the page's companion (the Markdown copy of the page, at the page's URL with `.md`).

The graph is built with `astro-aeo/schema`: see [JSON-LD components and the schema API](../schema/README.md#schema-graph-api).

## Check it works

```bash
astro build
grep -o '<script type="application/ld+json" data-astro-aeo-graph>[^<]*</script>' dist/guide/index.html
npx astro-aeo audit
```

The `grep` prints the managed graph script of one page (name one of your own), and there is one per page. The audit reports what it finds in your metadata and JSON-LD under `metadata` and `structured-data`.

## Options

`AeoHead` takes props, listed in the next section. These options of the integration change what Astro-AEO writes into every page; the [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `schema.autoInject` | `true` | Writes the managed graph script into every page that can be indexed, with or without `AeoHead` |
| `schema.infer` | `['website', 'webpage', 'breadcrumbs']` | Which entities Astro-AEO may infer for the managed graph |
| `schema.strictReferences` | `true` | A reference to an `@id` on the same page or the same site that nothing defines is an error. `false` makes it a warning |
| `site.organization` | not set | A Schema.org entity for your organization, or an `{ '@id' }` reference to one, added to the managed graph |
| `metadata.fillMissing` | `false` | Adds metadata tags a page lacks. It never replaces a tag you wrote |
| `metadata.defaults` | `{}` | The fallback values `fillMissing` may use |

## Which props does `AeoHead` take?

Its typed props cover `title`, `description`, `canonical`, `robots`, `openGraph`, `twitter`, `locale`, `hreflang`, `feeds`, `pagination`, `markdownAlternate`, `themeColor`, `authors`, `graph`, and `infer`, and `astro check` checks them in a template.

- **Only what you pass.** Explicit property families replace only the tags they own. Omitted families leave authored bytes alone.
- **`infer={false}`** disables inference for that page while retaining its explicit metadata and graph.
- **`authors`, not `author`.** There is no singular `author` prop: `astro check` reports it, and at build time a page that passes it gets the warning `aeo-head-author-removed` and the value is ignored.
- **With `schema.autoInject` off.** An explicit component works even when `schema.autoInject` is false.
- **One per page.** A second `AeoHead` on a page is the error `aeo-head-multiple`, which stops the build.

## Which canonical URL does a page get?

Canonicals resolve in this order:

1. The `canonical` you pass to `AeoHead`.
2. One valid canonical link you wrote in the page.
3. Astro's `site` plus the normalized route.

Astro-AEO never derives graph identity from localhost or an arbitrary request host. If no stable canonical exists, the page is preserved, managed graph output is skipped, and one warning (`managed-graph-canonical-missing`) explains how to fix it: configure Astro's `site`, or pass `canonical` to `AeoHead`.

## How do I fill in missing metadata for the whole site?

Set `metadata.fillMissing: true`. It can add only absent canonical, `og:title`, `og:description`, `og:url`, and explicitly configured defaults:

```js
aeo({
  metadata: { fillMissing: true, defaults: { description: 'Notes on building fast static sites.' } },
});
```

A page whose `<head>` holds nothing but a `<title>` then gets:

```html
<title>A plain page without any metadata tags</title>
<meta name="description" content="Notes on building fast static sites.">
<link rel="canonical" href="https://www.example.com/plain/">
<meta property="og:title" content="A plain page without any metadata tags">
<meta property="og:description" content="Notes on building fast static sites.">
<meta property="og:url" content="https://www.example.com/plain/">
```

(Shortened: the managed graph script and the companion link follow.)

- It does not invent images, authors, publishers, or robots policies.
- Supported defaults are `title`, `description`, `robots`, `openGraph`, `twitter`, `locale`, `themeColor`, and `author`; each value must be explicit JSON data.

## Which date format should an article use?

For Article rich results, [Google prefers](https://developers.google.com/search/docs/appearance/structured-data/article) ISO 8601 datetimes with timezone information for `datePublished` and `dateModified`, such as an explicit offset or a `Z` suffix. A bare ISO date such as `2026-08-11` remains a valid [Schema.org `Date`](https://schema.org/datePublished), but Google's Rich Results Test may report non-critical date warnings. These warnings do not affect eligibility. Astro-AEO passes each authored value through unchanged without normalizing it or adding a timezone.

## Good to know

- **Your JSON-LD is never rewritten.** Existing JSON-LD scripts are inspected for graph assembly but never rewritten. The managed graph script is the only script Astro-AEO writes.
- **A page needs a `<head>`.** Managed metadata and the managed graph go into a real `<head>` element. A page without one is left as it is, with the warning `managed-head-missing`.
- **Pages that cannot be indexed.** A `noindex` page gets no managed graph script by itself. `AeoHead` on that page still works.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 2 under `metadata`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 22 rules in the [metadata category](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#category-metadata) of the rule reference.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `AeoHead.astro` | The `<AeoHead>` component. Writes one inert, escaped marker script (`application/vnd.astro-aeo-head+json`, `data-astro-aeo-head`) holding its props, and nothing else. Exported through `src/entries/components.js`. |
| `head.js` | `enrichHtmlHead`: applies the AeoHead marker, or default metadata and graph inference, to rendered HTML through targeted ranges. Also `stripAeoHeadMarkers`, and re-exports the marker constants. |
| `head-html.js` | The marker constants and the small tag, attribute, escaping and diagnostic helpers. |
| `head-metadata.js` | Explicit AeoHead tags, `metadata.fillMissing` defaults, Open Graph and Twitter tags, and diagnostics for duplicate or conflicting singleton metadata. |
| `head-graph.js` | Graph inputs: AeoHead graph entries, inferred entities, breadcrumbs, inspection of authored JSON-LD, and matching managed entities against authored ones. |
| `semantic-plugin.js` | `createSemanticPlugin`: the built-in `astro-aeo:semantic` plugin, one `graph:build` hook that calls `enrichHtmlHead`. |
| `semantic-envelope.js` | Reconciles graph values that plugins returned with the baseline and regenerates the one managed JSON-LD script (`reconcileSemanticEnvelope`, `applySemanticGraphPatch`, `removeManagedGraph`). |
| `catalog-breadcrumbs.js` | `catalogBreadcrumbTrail`: a breadcrumb trail built only from an explicitly listed catalog chain. |
| `schema-corpus.js` | `renderSchemaCorpus` (the experimental schema graph and map pair), `validateCollectedSchemaGraphs` (the same cross-page checks when the corpus outputs are off), `siteFindingLocations` (the pointer and page of each cross-page finding) and `isSchemaGraphError`, which lets `serving` recognize an invalid site graph without importing `schema`. |

### Allowed imports

`semantic` may import `schema` and `shared`. It is imported by `serving`, `integration` and the
`components` barrel. The whole folder is edge-safe: it is built into the user's server or edge
function, so it may not import `node:` modules or any Node-zone file. The same code runs at build
time (`src/engine/integration/build-stages/`) and at request time (`src/request/serving/`). Enforced
by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- Build and request time run the same `enrichHtmlHead`, registered as the internal
  `astro-aeo:semantic` plugin on `graph:build`: the build passes it to the dispatcher as an internal
  plugin (`src/engine/integration/hooks/config-setup.js`), request time loads it in
  `src/request/serving/serve/page.js`. Prerendered and on-demand pages therefore get the same head and graph.
- `AeoHead` only serializes its props into the marker. Precedence and deduplication belong to
  `enrichHtmlHead`, which also removes the marker. The build
  (`src/engine/integration/strip-markers.js`) and the middleware (`redactAeoHeadMarkers` in
  `src/request/serving/html-response.js`) strip any marker left in a response.
- `enrichHtmlHead` edits the head through targeted ranges and leaves other bytes alone. Authored
  JSON-LD scripts are inspected, never rewritten: the only script it writes is the one managed
  script (`data-astro-aeo-graph`).
- The authored graph never crosses the public hook boundary. Plugins see the managed and
  normalized graphs; `reconcileSemanticEnvelope` merges their replacements with unchanged authored
  JSON-LD before the managed script is regenerated.
- The `graph:build` hook is declared pure with cache `version: '2'`, so the processing cache may
  reuse its result. Bump that version when its output changes for a reason the cache key does not
  cover.
- `renderSchemaCorpus` is pure, so the build writer
  (`src/engine/integration/build-stages/schema-corpus.js`) and the request-time responder
  (`src/request/serving/serve/corpus.js`) produce byte-identical files.
- Output order (graph entries, schema map entries, entity tie-breakers) uses the pinned English
  collation (`compareEnglish` in `src/base/shared/compare.js`), never the machine's locale.
- Cross-page findings (`renderSchemaCorpus`, `validateCollectedSchemaGraphs` and the build's
  `SchemaGraphError` mapping, all through `siteFindingLocations`) keep the JSON pointer as
  `details.pointer` and never the entity ID; a scalar conflict also names the page whose value
  conflicted, when its provenance carries exactly one page path.
- `catalogBreadcrumbTrail` returns `null` unless every ancestor, root and current page included,
  has an authored title and a canonical on the configured stable site. URL segments are never
  turned into labels.
- `head-html.js` imports only `shared`, so `head.js` can re-export its constants without a cycle.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `head.test.js` | `unit` | `enrichHtmlHead` and `stripAeoHeadMarkers` against resolved configurations. |
| `semantic-envelope.test.js` | `unit` | Reconciling plugin graph replacements with the baseline. |
| `catalog-breadcrumbs.test.js` | `unit` | Catalog breadcrumb ancestry. |
| `schema-corpus.test.js` | `unit` | Schema corpus rendering and cross-page validation. |
| `src/request/serving/middleware-head.test.js` | `unit` | Request-time head enrichment in the middleware. |
| `src/request/serving/middleware-schema-corpus.test.js` | `unit` | The request-time schema corpus. |
| `src/engine/integration/golden-1.2.e2e.test.js` | `unit` | The default managed graph of a real build, frozen in `fixtures/golden/golden-1.2/expected.json`. |

`fixtures/golden/golden-1.2/expected.json` freezes published 1.2 output. Never regenerate it
from the current implementation: a difference there is a compatibility break.

```bash
pnpm test src/semantic src/request/serving/middleware-head.test.js src/request/serving/middleware-schema-corpus.test.js src/engine/integration/golden-1.2.e2e.test.js
```
