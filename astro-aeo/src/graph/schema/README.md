# JSON-LD components and the schema API

Astro-AEO gives you components that write structured data into a page as JSON-LD, the format search engines and AI assistants read to learn what a page is about: an FAQ, an article, a product, a breadcrumb trail and more. For entities that point at each other, `astro-aeo/schema` is an API that builds, checks and serializes a Schema.org graph.

Read this page to pick a component, to give an entity a second type, to build a graph in code, or to check your data against Google's documented fields. The components need no configuration.

## Example

Import a component and put it in the page. This is the component on the FAQ page of the [saas example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/saas):

```astro
---
import { FaqJsonLd } from 'astro-aeo/components';
---
<head>
  <FaqJsonLd items={[{ question: 'How often does Beacon check?', answer: 'Every sixty seconds from three regions.' }]} />
</head>
```

The built page holds this script:

```html
<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"How often does Beacon check?","acceptedAnswer":{"@type":"Answer","text":"Every sixty seconds from three regions."}}]}</script>
```

## Check it works

```bash
astro build
grep -o '<script type="application/ld+json">[^<]*</script>' dist/faq/index.html
npx astro-aeo audit
```

The `grep` prints the script above. The audit reads every JSON-LD script of the built site and reports what it finds under `structured-data`. With nothing to report, that score is 100:

```text
  discovery                100
  metadata                  90
  markdown                  95
  structured-data          100
  links                    100
  build                    100
```

(Shortened: the findings above the scores and the lines below them are left out.)

## Options

The components take props, listed in the next section. These options of the integration belong to this page; the [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `schema.corpus.enabled` | `false` | Writes the [schema corpus](#experimental-schema-corpus): the entities of every page in one file, and a map of them |
| `schema.corpus.graphPath` | `'/schema/graph.jsonld'` | The path of the graph file |
| `schema.corpus.mapPath` | `'/schema/schema-map.xml'` | The path of the map |
| `schema.strictReferences` | `true` | A reference to an `@id` on the same page or the same site that nothing defines is an error. `false` makes it a warning |

`schema.autoInject` and `schema.infer` belong to the graph Astro-AEO writes into each page by itself: see [AeoHead and managed metadata](../semantic/README.md).

## JSON-LD components

Import from `astro-aeo/components` and drop into any layout or page.

```astro
---
import { FaqJsonLd, BreadcrumbJsonLd, ArticleJsonLd } from 'astro-aeo/components';
---
<FaqJsonLd items={[{ question: 'What is AEO?', answer: 'Answer Engine Optimization.' }]} />
<BreadcrumbJsonLd />
```

| Component | Props | Notes |
| --- | --- | --- |
| `FaqJsonLd` | `items: { question, answer }[]`, `id?`, `inLanguage?` | FAQPage. `id` (such as `#faq`) sets a stable `@id`, resolved against the page URL, so the schema map can list it. An `id` that does not parse or names the page itself is omitted. `inLanguage` (such as `de-DE`) is emitted only when set |
| `HowToJsonLd` | `name`, `steps: { name, text, url?, image? }[]`, `description?`, `totalTime?`, `inLanguage?` | HowTo. `inLanguage` (such as `de-DE`) is emitted only when set |
| `BreadcrumbJsonLd` | `items?`, `labels?`, `includeHome?` | Auto-derives the trail from the URL when `items` is omitted |
| `OrganizationJsonLd` | `name`, `url?`, `logo?`, `sameAs?`, `contactEmail?`, `additionalTypes?` | `url` defaults to `site`. Place once, e.g. the homepage |
| `SpeakableJsonLd` | `cssSelector?` (default `['main']`), `url?` | Drop-in with no props |
| `ArticleJsonLd` | `headline`, `type?`, `datePublished?`, `dateModified?`, `author?`, `publisher?`, `image?`, `keywords?`, `inLanguage?`, `description?`, `url?`, `additionalTypes?` | `Article` by default; also `BlogPosting` or `TechArticle`. Person/Organization author or author array, string image or image array. Dates pass through unchanged |
| `ProductJsonLd` | `entity`, `additionalTypes?` | Fixed `Product`; Product snippet checks, not merchant-listing requirements |
| `SoftwareApplicationJsonLd` | `entity`, `additionalTypes?` | Fixed `SoftwareApplication` |
| `ReviewJsonLd` | `entity`, `additionalTypes?` | Fixed `Review`; caller supplies the reviewed item and rating |
| `ItemListJsonLd` | `entity` | Fixed `ItemList`; no speculative Google profile |
| `DatasetJsonLd` | `entity`, `additionalTypes?` | Fixed `Dataset` |
| `ProfilePageJsonLd` | `entity` | Fixed `ProfilePage` |
| `ServiceJsonLd` | `entity`, `additionalTypes?` | Fixed `Service`; no speculative Google profile |
| `LocalBusinessJsonLd` | `entity`, `additionalTypes?` | Fixed `LocalBusiness`; caller supplies business details |

Each component renders a single, XSS-safe `<script type="application/ld+json">`, and their established props and serialized output are preserved from release to release. For a new page whose entities point at each other, prefer [`AeoHead`](../semantic/README.md) with the [graph API](#schema-graph-api) below.

### Components that take an `entity`

The eight components with an `entity` prop (`ProductJsonLd`, `SoftwareApplicationJsonLd`, `ReviewJsonLd`, `ItemListJsonLd`, `DatasetJsonLd`, `ProfilePageJsonLd`, `ServiceJsonLd` and `LocalBusinessJsonLd`) supply their fixed `@type` and the Schema.org context. `entity` is required. It holds the properties of that Schema.org type, without the two reserved fields `@type` and `@context`. The components clone inputs, escape script-sensitive characters, and invent no IDs, prices, offers, ratings, or business details.

```astro
---
import { ProductJsonLd, ArticleJsonLd } from 'astro-aeo/components';
---
<ProductJsonLd entity={{
  name: 'The Everyday Mug',
  offers: { '@type': 'Offer', price: 28, priceCurrency: 'EUR' },
}} eligibility="google" />
<ArticleJsonLd headline="Publishing guide" type="BlogPosting"
  author={[{ name: 'Ada' }, { '@type': 'Organization', name: 'Editorial team' }]}
  publisher={{ '@type': 'Organization', name: 'Publisher' }}
  image={['https://www.example.com/cover.jpg']} keywords={['publishing', 'schema']}
  datePublished="2026-08-11T09:30:00+02:00"
  inLanguage="en" />
```

The two components render these scripts (the article was built at `/article/`):

```html
<script type="application/ld+json">{"@context":"https://schema.org","name":"The Everyday Mug","offers":{"@type":"Offer","price":28,"priceCurrency":"EUR"},"@type":"Product"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"BlogPosting","headline":"Publishing guide","datePublished":"2026-08-11T09:30:00+02:00","image":["https://www.example.com/cover.jpg"],"mainEntityOfPage":"https://www.example.com/article/","author":[{"@type":"Person","name":"Ada"},{"@type":"Organization","name":"Editorial team"}],"publisher":{"@type":"Organization","name":"Publisher"},"keywords":["publishing","schema"],"inLanguage":"en"}</script>
```

### How do I give an entity a second type?

Use `additionalTypes`, a list of further Schema.org type names. The components that write one entity of their own type take it: `ProductJsonLd`, `SoftwareApplicationJsonLd`, `ReviewJsonLd`, `DatasetJsonLd`, `ServiceJsonLd`, `LocalBusinessJsonLd`, `OrganizationJsonLd` and `ArticleJsonLd`. The entity's `@type` is then the component's own type followed by that list, in the caller's order:

```astro
<SoftwareApplicationJsonLd additionalTypes={['Product']} entity={{ name: 'Beacon', operatingSystem: 'iOS', brand: { '@type': 'Brand', name: 'Beacon' } }} />
```

```html
<script type="application/ld+json">{"@context":"https://schema.org","name":"Beacon","operatingSystem":"iOS","brand":{"@type":"Brand","name":"Beacon"},"@type":["SoftwareApplication","Product"]}</script>
```

- A list that names a type twice, names the component's own type, or holds a blank name or one with whitespace around it, throws a `TypeError` when the page renders. A type with its own parent is allowed.
- Without the prop, or with an empty list, the output is unchanged.
- `ItemListJsonLd`, `ProfilePageJsonLd` and the components that build a list or page wrapper take no `additionalTypes` (one passed anyway is dropped).
- With `eligibility="google"`, every listed type that has a Google profile is checked (see [Google structured-data profile scope](#google-structured-data-profile-scope)).

### How are my props checked?

`astro check` checks the props of every component in a `.astro` template, like the props of the project's own components: a misspelled prop, a missing required one or a value of the wrong type is an error. In TypeScript, `entity` takes the properties of the component's own type. A literal `additionalTypes` list gives it the properties of the further types too, whether it is written on the component or named as the props type's argument:

```astro
---
import { SoftwareApplicationJsonLd } from 'astro-aeo/components';
import type { SoftwareApplicationJsonLdProps } from 'astro-aeo/components';

const app: SoftwareApplicationJsonLdProps<['Product']> = {
  additionalTypes: ['Product'],
  entity: { name: 'Powerbeat', operatingSystem: 'iOS', brand: { '@id': 'https://example.com/#organization' } },
};
---
<SoftwareApplicationJsonLd additionalTypes={['Product']} entity={{ name: 'Powerbeat', brand: { '@id': 'https://example.com/#organization' } }} />
<SoftwareApplicationJsonLd {...app} />
```

- Without the list, `brand` on `SoftwareApplicationJsonLd` is an error.
- A list held in a variable of type `AdditionalSchemaTypes` (not a literal) keeps `entity` to the component's own type.
- The types refuse an unknown type name and, except on `ArticleJsonLd` (whose own type is the `type` prop), the component's own type in `additionalTypes`.
- A name repeated inside a literal list is a type error too; in any other list it is caught when the page renders.

### How do I check a component against Google's fields?

All schema components accept `eligibility="schema" | "google"`, defaulting to `schema`. With `google`, the component compares its entity with Google's documented fields and writes what it finds to the console while the page renders. For the `ProductJsonLd` above, `astro build` prints:

```text
[astro-aeo] info: Product: aggregateRating is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/product-snippet
[astro-aeo] info: Product: review is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/product-snippet
[astro-aeo] info: Product: availability is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/product-snippet
[astro-aeo] info: Product: priceValidUntil is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/product-snippet
```

Despite its name, this prop only selects field checks: it never certifies eligibility, changes JSON-LD, throws for a Google finding, or suppresses output. A component can resolve references only within its own entity; use the audit to resolve references across the page's final scripts. [Google structured-data profile scope](#google-structured-data-profile-scope) lists what is checked.

## Schema graph API

`astro-aeo/schema` provides pure graph helpers and full public vocabulary types from `schema-dts`. Use it when entities refer to each other by `@id`, here a website and its publisher:

```js
import {
  connect,
  createGraph,
  createId,
  createOrganization,
  createWebSite,
  ref,
  serializeGraph,
  validateGraph,
} from 'astro-aeo/schema';

const organization = createOrganization({
  '@id': createId('https://www.example.com/#organization'),
  name: 'Example',
});
const website = connect(
  createWebSite({ '@id': createId('https://www.example.com/#website'), name: 'Example' }),
  'publisher',
  ref(organization),
);
const graph = createGraph([organization, website]);
const result = validateGraph(graph, { siteUrl: 'https://www.example.com/' });
const jsonLd = serializeGraph(result.graph, { siteUrl: 'https://www.example.com/' });
```

`jsonLd` is this string:

```json
{"@context":"https://schema.org","@graph":[{"@id":"https://www.example.com/#organization","@type":"Organization","name":"Example"},{"@id":"https://www.example.com/#website","@type":"WebSite","name":"Example","publisher":{"@id":"https://www.example.com/#organization"}}]}
```

To put a graph into a page, pass it to [`AeoHead`](../semantic/README.md) as its `graph` prop.

### Builders and helpers

The package exports builders for `WebSite`, `WebPage`, `Person`, `Organization`, `Article`, `BlogPosting`, `TechArticle`, `BreadcrumbList`, `ImageObject`, `VideoObject`, `Product`, `SoftwareApplication`, `Service`, `Offer`, `FAQPage`, `HowTo`, `Event`, and `LocalBusiness`, plus `createThing`, `createEntity`, `createGraph`, `createId`, `ref`, `connect`, `mergeGraph`, `deduplicateGraph`, `validateGraph`, and `serializeGraph`.

### `createThing`: any type, or several types

`createThing(type, input)` builds an entity of any Schema.org type that `schema-dts` knows:

```js
createThing('Brand', { name: 'Example' });
// {"@type":"Brand","name":"Example"}
```

It behaves like the named builders, which are `createThing` with a fixed type: the input must be a plain object, the builder owns `@type`, and `@context` is rejected. In TypeScript, `type` offers completion and rejects a name that is no Schema.org type, and the input accepts only the properties `schema-dts` defines for that type.

`type` is one type name or a list of two or more different names. The entity then carries every listed type, its `@type` is the list in the caller's order, and the input accepts a property any of the listed types defines:

```ts
const app = createThing(['SoftwareApplication', 'Product'], {
  name: 'Powerbeat',
  operatingSystem: 'iOS',
  brand: ref(organization),
});
```

```json
{
  "@type": ["SoftwareApplication", "Product"],
  "name": "Powerbeat",
  "operatingSystem": "iOS",
  "brand": { "@id": "https://www.example.com/#organization" }
}
```

- A type may be listed with its own parent (`['LocalBusiness', 'Organization']`).
- A list of fewer than two names, a blank or non-string name, a name with whitespace around it (`' Brand '`), or a name listed twice throws a `TypeError`, such as `createThing type list names "Brand" more than once`. TypeScript rejects a short list and a repeated name too.

### `createEntity`: the unchecked way

`createEntity(entity)` validates structure only: a plain object with a non-empty `@type`, JSON values, safe IDs and no `@context`. It checks no property against the type, in TypeScript or at run time, so it is the unchecked way to write any entity, a `@type` array included.

### IDs, merging and references

- **Your IDs win.** When an entity you wrote and one Astro-AEO inferred are merged, the `@id` you wrote is kept.
- **Merging.** Equal-ID objects merge recursively, arrays deduplicate in semantic order, and scalar conflicts error unless `first` or `last` is explicitly selected.
- **References.** Same-document references must resolve, known same-site references can resolve across collected pages, and external IDs remain valid without fetching. A reference that should resolve and does not is reported as `schema.unresolved-reference`: an error that stops the build, or a warning with `schema.strictReferences: false`.
- **Output.** Provenance and conflict values remain outside emitted JSON-LD, and serialization is deterministic and safe for an inline script.
- **Absolute IDs.** `createId` is the boundary that returns a branded, absolute identifier. Entity builders and `createEntity` may retain relative IDs and URL properties while a graph is being assembled; `validateGraph` resolves them against its explicit `documentCanonical` and returns the normalized graph. No request host is used as an implicit base.

## Experimental schema corpus

Set `schema.corpus.enabled: true` to emit the atomic pair `/schema/graph.jsonld` and `/schema/schema-map.xml`, or choose other exact paths:

```js
aeo({ schema: { corpus: { enabled: true } } });
```

`graph.jsonld` holds the entities of every page in one graph. For the two pages of the saas example (indented here, and shortened to two of its four entities):

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@id": "https://www.example.com/faq/#webpage",
      "@type": "WebPage",
      "description": "Answers about Beacon uptime monitoring.",
      "inLanguage": "en",
      "name": "Beacon Frequently Asked Questions Page",
      "url": "https://www.example.com/faq/"
    },
    {
      "@type": "FAQPage",
      "mainEntity": [
        {
          "@type": "Question",
          "acceptedAnswer": { "@type": "Answer", "text": "Every sixty seconds from three regions." },
          "name": "How often does Beacon check?"
        }
      ]
    }
  ]
}
```

`schema-map.xml` lists each entity that has an `@id`, with the page it is on:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<schema-map xmlns="https://zaai.com/astro-aeo/schema-map/1">
  <entry graph="https://www.example.com/schema/graph.jsonld" page="https://www.example.com/" id="https://www.example.com/#webpage" type="WebPage"/>
  <entry graph="https://www.example.com/schema/graph.jsonld" page="https://www.example.com/" id="https://www.example.com/#website" type="WebSite"/>
  <entry graph="https://www.example.com/schema/graph.jsonld" page="https://www.example.com/faq/" id="https://www.example.com/#website" type="WebSite"/>
  <entry graph="https://www.example.com/schema/graph.jsonld" page="https://www.example.com/faq/" id="https://www.example.com/faq/#webpage" type="WebPage"/>
</schema-map>
```

- **Experimental, and specific to Astro-AEO.** These files are discovery aids, not Schema.org, Google, or other standards. Their presence does not imply search-feature eligibility.
- **Entities without an `@id`.** JSON-LD retains anonymous entities; the XML map omits them with a diagnostic (`schema-map-anonymous-entity`) because it can list only stable IDs. The `FAQPage` above is one: give `FaqJsonLd` an `id` such as `#faq` and the map lists it as `https://www.example.com/faq/#faq`.
- **The paths.** Both corpus paths must use one exact, normalized, app-relative URL spelling below `/`: no query, fragment, glob, dot segment, encoded separator, ambiguous encoding, duplicate slash, or trailing slash.
- **References across pages.** Cross-page reference validation is scoped to the configured Astro site and `base` path.
- **On a server.** When pages render on demand, the server builds both files on request, the same way it builds `llms.txt` (each page rendered inside the process, one after another, without the caller's credentials), and answers `GET`, `HEAD`, ETags and conditional requests. Rather than a graph with pages missing it answers `503`, on Astro 6.0 through 6.2 always: see [When the server answers 503](../../content/corpus/README.md#when-the-server-answers-503).

## Google structured-data profile scope

A profile is the list of fields Google documents for one type. The profiles are committed, dependency-free field checks, never downloaded at runtime. Schema.org graph validation continues separately and is unchanged by default.

Use `astro-aeo audit dist --schema-target google` or the same flag with a live URL. Schema components can opt in with `eligibility="google"`. Despite its name, `eligibility` only selects checks. For a `SoftwareApplicationJsonLd` with `additionalTypes={['Product']}` and no offer, the audit reports (shortened):

```text
structured-data
  ! [google-schema-required] Product: review or aggregateRating or offers needs at least one supported entity. See https://developers.google.com/search/docs/appearance/structured-data/product-snippet (/app/index.html)
  ! [google-schema-required] SoftwareApplication: offers.price is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/software-app (/app/index.html)
  ! [google-schema-required] SoftwareApplication: review or aggregateRating needs at least one supported entity. See https://developers.google.com/search/docs/appearance/structured-data/software-app (/app/index.html)
  i [google-schema-recommended] SoftwareApplication: applicationCategory is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/software-app (/app/index.html)
```

- Findings do not alter or suppress output.
- Required fields and unsupported required shapes are warnings; recommendations and unsupported profiles are information.
- Warnings use the existing readiness deductions and severity gates. Editorial advice is always score-neutral.

| Profile | Scope | Official reference |
| --- | --- | --- |
| Article, BlogPosting, NewsArticle | Recommended headline, author, dates, image; no universal required fields | [Article](https://developers.google.com/search/docs/appearance/structured-data/article) |
| Product | Name and an offer, aggregate rating, or review; offer price alternatives and nested rating fields | [Product snippets](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) |
| SoftwareApplication | Name, offer price, and rating/review; documented application categories and operating system recommendations | [Software app](https://developers.google.com/search/docs/appearance/structured-data/software-app) |
| Review | Named author, rating, supported reviewed type and its name; nested-parent alternative | [Review snippet](https://developers.google.com/search/docs/appearance/structured-data/review-snippet) |
| Dataset | Name and description of 50 to 5000 characters; descriptive recommendations | [Dataset](https://developers.google.com/search/docs/appearance/structured-data/dataset) |
| ProfilePage | Person/Organization main entity with name or alternateName; dates and entity recommendations | [Profile page](https://developers.google.com/search/docs/appearance/structured-data/profile-page) |
| LocalBusiness | Name and PostalAddress; contact, location, hours, department and review recommendations | [Local business](https://developers.google.com/search/docs/appearance/structured-data/local-business) |

A node with several types, such as `"@type": ["SoftwareApplication", "Product"]`, is checked against every listed type that has a profile, in the order of its `@type`, and each finding names the type it comes from. Such a node without `offers`, `review` or `aggregateRating` therefore gets the Product finding next to the SoftwareApplication ones, as in the output above. This applies to JSON-LD written by hand as well, so a page that already lists several types can get findings for its second type.

### Schema.org validity is separate

- [FAQPage](https://schema.org/FAQPage) remains a Schema.org type. Google's
  [documentation changelog](https://developers.google.com/search/updates) records the end of FAQ
  rich results on **May 7, 2026**, and removal of its feature documentation on **June 15, 2026**.
  Historical FAQ fields are not enforced as current Google requirements.
- [TechArticle](https://schema.org/TechArticle) remains a Schema.org type. Google's Article guide
  names Article, NewsArticle, and BlogPosting, not TechArticle. This does not prove that Google
  ignores TechArticle; this package does not invent a documented profile for it.
- Service, generic ItemList, HowTo, BreadcrumbList, Organization, and Speakable/WebPage have no
  Google profile implemented by this checker. This describes package coverage, not a claim that
  Google has no feature documentation for every such type.
- The typed builders, `createThing` and the typed entity components accept only the properties
  Schema.org defines for the type (through `schema-dts`), so a property that only other types
  define fails the type check. For example, Schema.org defines `brand` for `Organization`,
  `Person`, `Product` and `Service`, not for `SoftwareApplication`, so
  `createThing('SoftwareApplication', { brand })` and `SoftwareApplicationJsonLd` reject it. Either
  move the property to a type that defines it (for example `brand` on the publisher
  `Organization`), or give the entity a second type that defines it. `createThing` with a list of
  types accepts a property any of them defines, and still rejects one that none defines:

  ```ts
  const app = createThing(['SoftwareApplication', 'Product'], {
    name: 'Powerbeat',
    operatingSystem: 'iOS',
    brand: ref(organization),
  });
  // app['@type'] is ['SoftwareApplication', 'Product']
  ```

  The components take the same pair through `additionalTypes` (see
  [JSON-LD components](#json-ld-components)). `createEntity` remains the unchecked way: it checks no
  property at all.

Explicit component requests for unsupported types produce one informational explanation; when the
request names several types, only if none of them has a profile. Whole-site audits skip those
types, while still checking supported entities nested within them. Both FAQPage and TechArticle
output is retained unchanged.

<a id="boundaries"></a>

### What the Google checks do not cover

- Product checks cover product snippets, not merchant listings, shopping policies, or feeds.
- Review checks cover the documented reviewed types. Self-serving Organization/LocalBusiness
  reviews do not qualify; field checks cannot establish independence and only remind the caller.
- Final audit JSON-LD can resolve `@id` references across scripts on the same page. A component
  sees only its own entity, so sibling-script references can produce provisional missing-shape
  findings there. Audit the rendered page to evaluate its complete graph.
- Complementary definitions of one `@id` are combined without changing the input. Conflicting
  checked fields retain the first value and receive required-field warnings or recommendation advice.
  Findings identify their entity through the existing report evidence field.
- An entity used only as a Review's `itemReviewed` is checked for the supported reviewed type and
  name, not unrelated standalone requirements. Additional uses such as `mainEntity`, standalone
  entities, and explicit component checks retain their full profiles.
- A supplied Product `offers.price` takes precedence over `priceSpecification.price`, including
  its currency source. A nested price with no nested currency can use the Offer's `priceCurrency`.
  Dataset licenses accept documented URL and CreativeWork representations.
- No external references are fetched. Unknown references cannot substitute for observed required
  fields. The checker does not crawl author or offer URLs.
- Shape checks are intentionally bounded. They do not implement all Schema.org inference,
  provider-specific business subtypes, editorial policies, or every conditional recommendation.
- Graph processing allows at most 128 nesting/reference traversal levels, 20,000 object/array nodes,
  and 100,000 processing steps per checker call. Exceeding a limit or encountering an inspection
  failure emits a page-scoped `google-schema-incomplete` warning rather than aborting the audit.
  No source content or exception details are included, and the remaining pages are still checked.
- No field check certifies visible-content consistency, eligibility, indexing, rich results,
  search ranking, or AI citations. Google may change its documentation after the date the profiles
  were last checked against it; that date is under [Working on this code](#working-on-this-code).

Stable codes are `google-schema-required`, `google-schema-recommended`, `google-schema-unsupported`,
and `google-schema-incomplete`. Messages identify fields and documentation without copying page prose.

## Good to know

- **The components ship no CSS.** None has a `<style>` block or imports a stylesheet, so where you place the `astro-aeo/components` import does not add a stylesheet to the page.
- **One script per component.** A component writes its own script and knows nothing of the other scripts on the page. Astro-AEO also writes one graph script of its own into each page: see [AeoHead and managed metadata](../semantic/README.md).
- **Nothing is invented.** A component writes what you pass. Dates pass through unchanged, and no ID, price, rating or business detail is added.

<!-- generated:numbers -->

## Numbers and proof

- **Components:** 14 JSON-LD components.
- **Options:** 6 under `schema`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 28 rules in the [structured-data category](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#category-structured-data) of the rule reference.
- **Google profiles:** 9 types checked against Google's documented fields (`Article`, `BlogPosting`, `NewsArticle`, `Product`, `SoftwareApplication`, `Review`, `Dataset`, `ProfilePage` and `LocalBusiness`).
- **Follows:** [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/) and the [Schema.org](https://schema.org/docs/schemas.html) vocabulary. Google's feature policies are additional requirements.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

The experimental schema corpus described above is rendered by `src/graph/semantic/schema-corpus.js`;
see [the semantic README](../semantic/README.md#working-on-this-code).

### File map

| File | Role |
| --- | --- |
| `src/entries/schema.js` | Entry for `astro-aeo/schema`. Re-exports the graph API from `entity.js`, `merge.js` and `validate.js`. Declarations in `src/entries/schema.d.ts`. |
| `src/entries/schema.d.ts` | Hand-written declarations for `astro-aeo/schema`. |
| `constants.js` | Constants of the graph API: the Schema.org context, graph version, graph roles, provenance sources, forbidden keys, dangerous URL schemes and the URL-valued property tables. |
| `json.js` | JSON helpers: guarded cloning, sorting, deep equality, JSON pointers, and the safe-URL, reserved-keyword and `@id` assertions. Holds the feature's only import from another feature. |
| `entity.js` | `SchemaGraphError`, `createId`, `createEntity`, `ref`, `connect`, `createThing` and the typed builders (`createArticle`, `createProduct`, and so on). The builders and `createThing` share the private `buildEntity`; `createThing` first checks that its type is one non-empty name or a list of two or more different non-empty names, which it copies; a name with whitespace around it is refused. Also `componentTypes`, which the components import by path (it is not part of `astro-aeo/schema`): it turns a component's own type and its `additionalTypes` prop into `@type`, refusing a blank, padded or repeated name. |
| `merge.js` | `createGraph`, `mergeGraph` and `deduplicateGraph`: entry normalization, deduplication under a conflict policy, provenance and type normalization. |
| `validate.js` | `validateGraph` and `serializeGraph`: URL and reference normalization, singleton roles, document identity and findings. |
| `serialize-jsonld.js` | `serializeJsonLd`: `JSON.stringify` plus escaping of `<`, U+2028 and U+2029, so the result is safe inside an inline `<script>`. |
| `schema-google.js` | The Google profiles (`GOOGLE_PROFILES`), `checkGoogleSchema` (findings with an audit `ruleId`), `warnGoogleSchema` (console output for the components), and the date, type and entity helpers the audit reuses. |
| `entity-id.js` | `resolveEntityId`: turns a component's `id` prop into an `@id` resolved against the page URL, or drops it. Used by `FaqJsonLd`. |
| `components/EntityJsonLd.astro` | Internal body of the typed entity components: builds the entity with `createEntity` under the `@type` of `componentTypes` (its `type` and `additionalTypes`), warns through `warnGoogleSchema` for every one of those types, renders nothing when `entity` is omitted. Not exported. |
| `components/{Dataset,ItemList,LocalBusiness,Product,ProfilePage,Review,Service,SoftwareApplication}JsonLd.astro` | Eight thin wrappers that render `EntityJsonLd` with a fixed `type`. `ItemListJsonLd` and `ProfilePageJsonLd` drop `additionalTypes`. |
| `components/{Article,Breadcrumb,Faq,HowTo,Organization,Speakable}JsonLd.astro` | Six components that build their entity with a `create*` builder from `src/entries/schema.js`, warn through `warnGoogleSchema` and serialize with `serializeJsonLd`. `ArticleJsonLd` and `OrganizationJsonLd` switch to `createThing` with the list of `componentTypes` when `additionalTypes` is set. |

The 14 public components are exported by `src/entries/components.js`, together with `AeoPage` and
`AeoHead`; their prop types are in `src/entries/components.d.ts`. Each is declared with one call
signature that takes its props (the shape Astro gives a `.astro` file), never with Astro's
`AstroComponentFactory` render signature, whose `any` arguments would let `astro check` accept any
props; the type consumer pins this (`componentsCheckProps` in
`fixtures/consumers/types-consumer/consumer.ts`). That barrel is a unit of its own
in the architecture guard (`components`), not part of `schema`.

### Allowed imports

`schema` may import only `shared`. It is imported by `page`, `semantic`, `plugins`, `audit`,
`starlight` and the `components` barrel. The whole folder, `components/` included, is edge-safe:
it is built into the user's server or edge function, so it may not import `node:` modules or any
Node-zone file. Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- Exactly one run-time import leaves the feature: `json.js` imports `isLoopbackHostname` from
  `src/base/shared/html/canonical.js`. It is pinned as `SCHEMA_EDGES` (rule R7) so the schema code
  can become a package of its own with one helper copied. A new edge fails the guard until it is
  pinned on purpose.
- The graph API is layered `constants`, `json`, `entity`, `merge`, `validate`: each file imports
  only files earlier in that list.
- A component's `@type` comes from `componentTypes`: its own type first, then `additionalTypes` in
  the caller's order. Without `additionalTypes` (or with an empty list) it is the own type alone,
  so the output of every existing component use stays byte for byte.
- Code outside this folder reaches the graph API through `src/entries/schema.js`, never through
  `entity.js`, `merge.js`, `validate.js`, `json.js` or `constants.js`, so it sees the types declared
  in `src/entries/schema.d.ts`. Only `serialize-jsonld.js` and `schema-google.js` are imported by
  path. Inside the folder, the components also import `componentTypes` from `entity.js` by path.
- `serializeJsonLd` is the one escaper for JSON-LD that a component writes inline: the 14
  components, `AeoHead`, `AeoPage` and the Starlight route data all use it.
- `warnGoogleSchema` only writes to the console, and only when `eligibility` is `'google'`. It never
  changes the emitted JSON-LD. A component sees only its own entity, so a required field that
  points at an `@id` defined elsewhere is reported as provisional.
- A component never fails rendering over a bad `id`: `resolveEntityId` drops a value that does not
  parse or that resolves to the page itself.
- The `ruleId` values `checkGoogleSchema` emits are rule IDs in `src/commands/audit/rules.js`, and
  the finding codes of `validate.js` are checked against that registry by
  `src/commands/audit/rules.test.js`. A new code needs a registry entry.
- `GOOGLE_PROFILES` records the date the profiles were checked against Google's documentation
  (`VERIFIED` in `schema-google.js`). Update it when a profile changes.
- The profiles were last checked against Google's official documentation on **September 30, 2026**. The user half of this page names no date and points here.
- The components ship no CSS: none has a `<style>` block or imports a stylesheet (`schema.test.js` checks every `.astro` file under `src/`), so where a project places the `astro-aeo/components` import does not add a stylesheet to the page. In a check by hand on Astro 7.4.13 (a minimal site outside this repository, not a test), `astro build` and `astro dev` gave the same stylesheet order with the import first, last or between the layout and the page's own components. If moving the import changes a project's stylesheet order, the cause is in the order Astro gives the page's other styled imports, not in these components.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `schema.test.js` | `unit` | The graph API through `src/entries/schema.js`: builders, IDs and references, merging and ownership, validation and serialization; `componentTypes` by path; and that no `.astro` file under `src/` (every component `astro-aeo/components` exports among them) has a `<style>` block, a stylesheet link or a stylesheet import. |
| `entity-id.test.js` | `unit` | `resolveEntityId`. |
| `schema-google.test.js` | `unit` | Google profiles and warnings (every profiled type of a node with several types), and the `google-*` findings the audit produces through `auditPages` only for a Google schema target. |
| `components/schema-components.e2e.test.js` | `unit` | Runs `astro build` on `fixtures/sites/schema-tools/static` and checks every component's output against `testing/contracts/schema-components.js`, entities with `additionalTypes` and their Google checks included, and the `additionalTypes` that `ItemListJsonLd` and `ProfilePageJsonLd` drop. |
| `components/schema-components.ssr.test.js` | `ssr` | The same contract on pages rendered on demand by `fixtures/sites/schema-tools/node`, plus the run-time rejection of an unknown `ArticleJsonLd` type and of `additionalTypes` that repeat a name. |
| `src/engine/integration/golden-1.2.e2e.test.js` | `unit` | The serialized output of the six components that existed in 1.2, frozen in `fixtures/golden/golden-1.2/expected.json`. |

`fixtures/golden/golden-1.2/expected.json` freezes published 1.2 output. Never regenerate it
from the current implementation: a difference there is a compatibility break.

```bash
pnpm test src/schema src/engine/integration/golden-1.2.e2e.test.js
pnpm run test:ssr src/graph/schema/components/schema-components.ssr.test.js
```
