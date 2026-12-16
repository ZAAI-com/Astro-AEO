# Migrating from earlier versions

## Migrating to 2.0

2.0 removes the 1.0 configuration keys that 1.x accepted with a deprecation warning, and raises the
floors to Astro 6 and Node 22.22.1. A canonical configuration builds the same bytes on 2.0 as on
1.6. The upgrade steps, the paste-ready replacement block and the table of removed keys are in
[Migrating to 2.0](../../README.md#migrating-to-20) in the README.

## Migrating to 1.6

1.6 changes no existing configuration key. It adds optional keys, and the features behind them stay
off until you configure them: `analytics` (request analytics), `corpus.rag` (RAG exports),
`corpus.versions` (versioned corpora), `markdown.cacheControl` (Markdown `Cache-Control`) and
`site.profile.origins` (per-origin domain profile overrides). The Starlight plugin adds `versions`,
`links.versions` and `links.source`. Two output changes may show up in a diff: Markdown companions
keep inactive ARIA tab panels as labelled sections, and the optional `llms-small.txt` and chunk
files keep a heading with its first content block where the budget allows. See
[1.6.0 in the changelog](../CHANGELOG.md#160).

## Migrating to 1.5

1.5 changes no configuration key; it adds one optional key, `pages.catalogs[].revalidate`. Three
behaviors are worth knowing before you upgrade:

- The first build extracts every page again and logs the processing cache reset once, because the
  cache now records the extractor that produced it.
- Markdown companions change on pages that use the affected markup: `aria-hidden` separators and
  tree glyphs, icons inside `<dt>` terms, figures with several images, card listings inside
  `<article>`, and code blocks, which now carry their language. On-demand Markdown and
  `astro-aeo/extract` change the same way.
- IndexNow resubmits each page whose Markdown changed, once.

The full list is under "Behavior changes worth reading before upgrading" in
[1.5.0 in the changelog](../CHANGELOG.md#150).

## Migrating to 1.4

1.4 adds features and changes no configuration key. A project that uses none of them emits the same
public files as 1.3.2, except its Markdown companions (and the corpora built from them): extraction
now converts figures, definition lists and simple tables to Markdown and drops interface chrome such
as copy buttons and hidden decorative elements. Disclosure toggles (buttons with `aria-expanded` or
`aria-controls`) are kept; later releases also keep inactive tab panels (see
[Extraction](../src/content/extract/README.md)). Four behaviors are worth knowing before you upgrade:

- `validation.onBuild: 'recommended'` also gates on the audit rules a build can answer from its page
  model. With the default `failOn: 'error'`, the one new blocking rule is `markdown-empty`: a Markdown
  companion with no text, such as a page whose content is only an image. `'artifacts'` and `'off'` are
  unchanged.
- A catch-all page rendered on demand (`src/pages/[...slug].astro`, or an integration's equivalent) no
  longer owns every `.md` companion and text artifact path. Those requests answered a bodyless `404`
  before and are served now. `/[...slug].json` and dynamic endpoints still own their paths.
- On a site with more than one Astro i18n locale, the inferred site-wide `WebSite` entity no longer
  carries `inLanguage`. Each page would otherwise claim its own language for the one shared entity, and
  the merged site graph failed the build with `schema.scalar-conflict`. Every `WebPage` keeps its
  language, and single-language sites are unchanged.
- Repeated `<meta name="generator">` tags no longer report `metadata-conflict`.

Every build also writes a private `.astro/aeo-cache/deployment-v1.json` beside the existing manifests. It
holds names and modes only and is never published.

## Migrating to 1.3

Ordinary projects with one implicit locale keep the 1.2 root `llms.txt`, `llms-full.txt`,
Markdown, profile, and custom `robots.txt` bytes. Multilingual projects can choose a topology with
`i18n.indexes`. In `auto`, one active locale remains at the root while multiple locales receive
canonical families under `/<locale>/` and a root language directory. `locale` emits no root
corpus, `global` groups languages at the root, and `both` adds locale families plus flat byte-copy
aliases such as `/llms-en.txt`.

Astro string locale values are the directory identity. Locale objects use `path` as the directory
and `codes[0]` as the primary BCP 47 language. Page language resolves after semantic enrichment.
Invalid explicit declarations are errors; unresolved pages follow `i18n.unresolvedLanguage`.
External public HTTPS `hreflang` links are allowed but never fetched. Plain `http:` alternates are
accepted only on `localhost`, `127.0.0.1` and `[::1]`, and only while the page is served from one of
those hosts or `astro dev` or `astro preview` is running, so a production build still rejects a
stray local link.

The private `.astro/aeo-cache` directory can contain normalized derived page content and IndexNow
notification state. Keep `.astro` uncommitted, transfer the `indexnow` pending and acknowledgment
directory between separate CI prepare/submit jobs, and protect it as sensitive build data. Cache
files use restrictive permissions where supported, and the extraction cache resets itself when the
extractor changes (see [Build cache](../src/base/cache/README.md)).
`cache.enabled: false` disables payload reuse, not artifact ownership or IndexNow safety ledgers.

## Migrating to 1.2

Version 1.2 deliberately changes three defaults or public contracts:

- `schema.autoInject` defaults to `true`. Upgrading adds one Astro-AEO-managed JSON-LD graph to
  eligible HTML pages that have a stable canonical URL. Set `schema: { autoInject: false }` to
  retain 1.1 HTML byte behavior. An explicitly rendered `AeoHead` still works when global
  injection is disabled.
- `AeoPageRecord` is now the shared rich page model. It adds route identity, nested metadata,
  source and representation records, dates, authors, entities, directives, extraction details,
  and diagnostics. The existing flat `url`, `mdHref`, `title`, `description`, `markdown`,
  `lastModified`, and `aeoTokens` fields remain as runtime and type mirrors (still present in
  2.0). The smaller `AeoPage` used by section match predicates is unchanged.
- Project routes and `public/` files now own their served path by default. Astro-AEO will not
  overwrite them unless the exact normalized served pathname appears in `artifacts.replace`.
  Globs are rejected, and duplicate generated claims emit neither claimant. Version 1.2.0 also
  preserved existing project-root URL-map files; 1.3 restores the pre-1.2 behavior and regenerates
  the configured URL map on every successful build when enabled. The served-path ownership flip
  is the other intentional 1.x compatibility exception.

For example, a project that deliberately replaces its own `/docs/llms.txt` under an Astro base of
`/docs` must authorize that exact browser-visible pathname:

```js
aeo({
  artifacts: { replace: ['/docs/llms.txt'] },
  schema: { autoInject: false },
});
```

<!-- generated:numbers -->

## Numbers and proof

- **Removed in 2.0:** 41 configuration keys from 1.0, each with its new place in the [table of the front page](../../README.md#migrating-to-20).

<!-- /generated:numbers -->
