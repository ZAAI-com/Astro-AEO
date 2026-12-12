# Schema: graph API, JSON-LD components and Google profiles

## Schema graph API

`astro-aeo/schema` provides pure graph helpers and full public vocabulary types from `schema-dts`:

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
  '@id': createId('https://example.com/#organization'),
  name: 'Example',
});
const website = connect(
  createWebSite({ '@id': createId('https://example.com/#website'), name: 'Example' }),
  'publisher',
  ref(organization),
);
const graph = createGraph([organization, website]);
const result = validateGraph(graph, { siteUrl: 'https://example.com/' });
const jsonLd = serializeGraph(result.graph, { siteUrl: 'https://example.com/' });
```

The package exports builders for `WebSite`, `WebPage`, `Person`, `Organization`, `Article`,
`BlogPosting`, `TechArticle`, `BreadcrumbList`, `ImageObject`, `VideoObject`, `Product`,
`SoftwareApplication`, `Service`, `Offer`, `FAQPage`, `HowTo`, `Event`, and `LocalBusiness`, plus
`createThing`, `createEntity`, `createGraph`, `createId`, `ref`, `connect`, `mergeGraph`,
`deduplicateGraph`, `validateGraph`, and `serializeGraph`.

`createThing(type, input)` builds an entity of any Schema.org type that `schema-dts` knows, such
as `createThing('Brand', { name: 'Example' })`. It behaves like the named builders, which are
`createThing` with a fixed type: the input must be a plain object, the builder owns `@type`, and
`@context` is rejected. In TypeScript, `type` offers completion and rejects a name that is no
Schema.org type, and the input accepts only the properties `schema-dts` defines for that type.
`type` is one type name or a list of two or more different names, such as
`['SoftwareApplication', 'Product']`: the entity then carries every listed type, its `@type` is
the list in the caller's order, and the input accepts a property any of the listed types defines.
A type may be listed with its own parent (`['LocalBusiness', 'Organization']`). A list of fewer
than two names, a blank or non-string name, a name with whitespace around it (`' Brand '`), or a
name listed twice throws a `TypeError`, and TypeScript rejects a short list and a repeated name too.

`createEntity(entity)` validates structure only: a plain object with a non-empty `@type`, JSON
values, safe IDs and no `@context`. It checks no property against the type, in TypeScript or at
run time, so it is the unchecked way to write any entity, a `@type` array included.

User-authored IDs win. Equal-ID objects merge recursively, arrays deduplicate in semantic order,
and scalar conflicts error unless `first` or `last` is explicitly selected. Same-document
references must resolve, known same-site references can resolve across collected pages, and
external IDs remain valid without fetching. Provenance and conflict values remain outside emitted
JSON-LD, and serialization is deterministic and safe for an inline script.

`createId` is the boundary that returns a branded, absolute identifier. Entity builders and
`createEntity` may retain relative IDs and URL properties while a graph is being assembled;
`validateGraph` resolves them against its explicit `documentCanonical` and returns the normalized
graph. No request host is used as an implicit base.

### Experimental schema corpus

Set `schema.corpus.enabled: true` to emit the atomic pair `/schema/graph.jsonld` and
`/schema/schema-map.xml`, or choose other exact paths. These files are experimental,
Astro-AEO-specific discovery aids, not Schema.org, Google, or other standards. Their presence does
not imply search-feature eligibility. JSON-LD retains anonymous entities; the XML map omits them
with a diagnostic because it can list only stable IDs.

Both corpus paths must use one exact, normalized, app-relative URL spelling below `/`: no query,
fragment, glob, dot segment, encoded separator, ambiguous encoding, duplicate slash, or trailing
slash. Cross-page reference validation is scoped to the configured Astro site and `base` path.

Runtime schema corpora use the same anonymous, serial, in-process renderer as the text corpora,
including `GET`, `HEAD`, ETags, and conditional requests. Astro 6.0 through 6.2 return
`503` with `Cache-Control: no-store` for full request-time corpora, reported as an unrecognized
request state. Astro 6.3 or newer is required for disposable per-page request state.

## JSON-LD Components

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

Each compatibility component renders a single, XSS-safe `<script type="application/ld+json">`.
They use the graph builders internally while preserving their established props and serialized
output. New semantic pages should prefer `AeoHead` and `astro-aeo/schema`.

The eight entity-bag components supply their fixed `@type` and Schema.org context. Their required
`entity` bag uses the Schema.org vocabulary types, omitting these reserved fields. They clone inputs,
escape script-sensitive characters, and invent no IDs, prices, offers, ratings, or business details.

The components that write one entity of their own type (`ProductJsonLd`,
`SoftwareApplicationJsonLd`, `ReviewJsonLd`, `DatasetJsonLd`, `ServiceJsonLd`,
`LocalBusinessJsonLd`, `OrganizationJsonLd` and `ArticleJsonLd`) also take `additionalTypes`, a list
of further Schema.org type names. The entity's `@type` is then the component's own type followed by
that list, in the caller's order, so `additionalTypes={['Product']}` on `SoftwareApplicationJsonLd`
writes `"@type": ["SoftwareApplication", "Product"]`. A list that names a type twice, names the
component's own type, or holds a blank name or one with whitespace around it, throws a `TypeError`
when the page renders; a type with its own parent is allowed. Without the prop, or with an empty list, the output is unchanged. `ItemListJsonLd`,
`ProfilePageJsonLd` and the components that build a list or page wrapper take no `additionalTypes`
(one passed anyway is dropped). With `eligibility="google"`, every listed type that has a Google
profile is checked (see below).

`astro check` checks the props of every component in a `.astro` template, like the props of the
project's own components: a misspelled prop, a missing required one or a value of the wrong type is
an error. In TypeScript, `entity` takes the properties of the component's own type. A literal
`additionalTypes` list gives it the properties of the further types too, whether it is written on
the component or named as the props type's argument:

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

Without the list, `brand` on `SoftwareApplicationJsonLd` is an error. A list held in a variable of
type `AdditionalSchemaTypes` (not a literal) keeps `entity` to the component's own type.

The types refuse an unknown type name and, except on `ArticleJsonLd` (whose own type is the `type`
prop), the component's own type in `additionalTypes`. A name repeated inside a literal list is a
type error too; in any other list it is caught when the page renders.

```astro
---
import { ProductJsonLd, ArticleJsonLd } from 'astro-aeo/components';
---
<ProductJsonLd entity={{
  name: 'Published product',
  offers: { '@type': 'Offer', price: 25, priceCurrency: 'EUR' },
}} eligibility="google" />
<ArticleJsonLd headline="Publishing guide" type="BlogPosting"
  author={[{ name: 'Ada' }, { '@type': 'Organization', name: 'Editorial team' }]}
  publisher={{ '@type': 'Organization', name: 'Publisher' }}
  image={['https://example.com/cover.jpg']} keywords={['publishing', 'schema']}
  inLanguage="en" />
```

All schema components accept `eligibility="schema" | "google"`, defaulting to `schema`.
Despite its name, this prop only selects field checks: it never certifies eligibility, changes
JSON-LD, throws for a Google finding, or suppresses output. A component can resolve references only
within its own entity; use the audit to resolve references across the page's final scripts.

The components ship no CSS: none has a `<style>` block or imports a stylesheet, so where you place
the `astro-aeo/components` import does not add a stylesheet to the page. In a check by hand on
Astro 7.4.13 (a minimal site outside this repository, not a test), `astro build` and `astro dev`
gave the same stylesheet order with the import first, last or between the layout and the page's own
components. If moving the import changes your stylesheet order, the cause is in the order Astro
gives the page's other styled imports, not in these components.

## Google structured-data profile scope

Profiles were checked against Google's official documentation on **September 30, 2026**. They are
committed, dependency-free field checks, never downloaded at runtime. Schema.org graph validation
continues separately and is unchanged by default.

Use `astro-aeo audit dist --schema-target google` or the same flag with a live URL. Schema
components can opt in with `eligibility="google"`. Despite its name, `eligibility` only selects checks.
Findings do not alter or suppress output. Required fields and unsupported required shapes are
warnings; recommendations and unsupported profiles are information. Warnings use the existing
readiness deductions and severity gates. Editorial advice is always score-neutral.

| Profile | Scope | Official reference |
| --- | --- | --- |
| Article, BlogPosting, NewsArticle | Recommended headline, author, dates, image; no universal required fields | [Article](https://developers.google.com/search/docs/appearance/structured-data/article) |
| Product | Name and an offer, aggregate rating, or review; offer price alternatives and nested rating fields | [Product snippets](https://developers.google.com/search/docs/appearance/structured-data/product-snippet) |
| SoftwareApplication | Name, offer price, and rating/review; documented application categories and operating system recommendations | [Software app](https://developers.google.com/search/docs/appearance/structured-data/software-app) |
| Review | Named author, rating, supported reviewed type and its name; nested-parent alternative | [Review snippet](https://developers.google.com/search/docs/appearance/structured-data/review-snippet) |
| Dataset | Name and description of 50 to 5000 characters; descriptive recommendations | [Dataset](https://developers.google.com/search/docs/appearance/structured-data/dataset) |
| ProfilePage | Person/Organization main entity with name or alternateName; dates and entity recommendations | [Profile page](https://developers.google.com/search/docs/appearance/structured-data/profile-page) |
| LocalBusiness | Name and PostalAddress; contact, location, hours, department and review recommendations | [Local business](https://developers.google.com/search/docs/appearance/structured-data/local-business) |

A node with several types, such as `"@type": ["SoftwareApplication", "Product"]`, is checked
against every listed type that has a profile, in the order of its `@type`, and each finding names
the type it comes from. Such a node without `offers`, `review` or `aggregateRating` therefore gets
the Product finding next to the SoftwareApplication ones. This applies to JSON-LD written by hand
as well, so a page that already lists several types can get findings for its second type.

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
  [JSON-LD Components](#json-ld-components)). `createEntity` remains the unchecked way: it checks no
  property at all.

Explicit component requests for unsupported types produce one informational explanation; when the
request names several types, only if none of them has a profile. Whole-site audits skip those
types, while still checking supported entities nested within them. Both FAQPage and TechArticle
output is retained unchanged.

### Boundaries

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
  search ranking, or AI citations. Google may change these profiles after the verification date.

Stable codes are `google-schema-required`, `google-schema-recommended`, `google-schema-unsupported`,
and `google-schema-incomplete`. Messages identify fields and documentation without copying page prose.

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
