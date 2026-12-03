# AeoHead and managed metadata

`AeoHead` is the primary interface for metadata and one managed graph script. Place it inside the
page's `<head>`:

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

For Article rich results, [Google prefers](https://developers.google.com/search/docs/appearance/structured-data/article)
ISO 8601 datetimes with timezone information for `datePublished` and `dateModified`, such as an
explicit offset or a `Z` suffix. A bare ISO date such as `2026-08-11` remains a valid
[Schema.org `Date`](https://schema.org/datePublished), but Google's Rich Results Test may report
non-critical date warnings. These warnings do not affect eligibility. Astro-AEO passes each
authored value through unchanged without normalizing it or adding a timezone.

Its typed props cover `title`, `description`, `canonical`, `robots`, `openGraph`, `twitter`,
`locale`, `hreflang`, `feeds`, `pagination`, `markdownAlternate`, `themeColor`, `authors` (`author`
remains a 1.x alias), `graph`,
and `infer`.

An explicit component works even when `schema.autoInject` is false. `infer={false}` disables
inference for that page while retaining its explicit metadata and graph. Canonicals resolve in
this order: explicit `AeoHead`, one valid authored canonical, then Astro `site` plus the normalized
route. Astro-AEO never derives graph identity from localhost or an arbitrary request host. If no
stable canonical exists, the page is preserved, managed graph output is skipped, and one warning
explains how to fix it.

Explicit property families replace only the tags they own. Omitted families leave authored bytes
alone. `metadata.fillMissing: true` can add only absent canonical, `og:title`, `og:description`,
`og:url`, and explicitly configured defaults. It does not invent images, authors, publishers, or
robots policies. Supported defaults are `title`, `description`, `robots`, `openGraph`, `twitter`,
`locale`, `themeColor`, and `author`; each value must be explicit JSON data. Existing JSON-LD
scripts are inspected for graph assembly but never rewritten.
