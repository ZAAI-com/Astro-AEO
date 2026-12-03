# Starlight plugin

```js
// astro.config.mjs
import starlight from '@astrojs/starlight';
import starlightAeo from 'astro-aeo/starlight';

export default defineConfig({
  site: 'https://docs.example.com',
  integrations: [
    starlight({
      title: 'Docs',
      plugins: [starlightAeo({ aeo: { discovery: { robots: { enabled: true } } } })],
    }),
  ],
});
```

`starlightAeo()` is a Starlight plugin (Starlight 0.32 or newer). It registers the Astro-AEO integration
itself, so do not also add `aeo()` to `integrations`: that is rejected with an error. Pass the
integration's options as `aeo`.

Each docs page publishes its authored Markdown, not a conversion of the rendered HTML:

- The page title becomes the top-level heading, and `:::note`, `:::tip`, `:::caution` and `:::danger`
  asides become labeled blockquotes (`> **Caution: Back up first**`).
- In MDX, `<Tabs>` and `<TabItem label="...">` become labeled sections, `<Aside>`, `<Card>` and
  `<LinkCard>` are converted, and `import` lines are dropped. Code fences are never touched.
- A page that renders a value (an expression, an `export`, any other component, or an attribute computed
  at run time) is not guessed at. It falls back to extracting the rendered `.sl-markdown-content` region
  and records the `authored-source-fallback` diagnostic.
- An explicit `<AeoPage>` on a page always wins over what the plugin infers.

| Option | Default | Meaning |
|---|---|---|
| `aeo` | `{}` | Options for the Astro-AEO integration. |
| `links.pagination` | `true` | Append Starlight's previous and next page links to each companion. |
| `links.edit` | `false` | Append the "edit this page" URL when Starlight resolved one. |
| `links.source` | unset | Append a repository source-view URL using an explicit `{ baseUrl }` ending in `/`. Independent of edit links. |
| `links.versions` | `false` | Append known same-locale version links to companions and corpus text. |
| `versions` | unset | Explicit `{ current, archived }` version labels and served route prefixes. |
| `techArticle` | `true` | Add a minimal `TechArticle` entity from the page's own title, description, language and modified date. Nothing is inferred. |

Three integration defaults differ under Starlight, and each yields to what you set in `aeo`:
`discovery.sitemap.mode` is `'external'` because Starlight registers `@astrojs/sitemap` itself,
`markdown.extraction.selectors` starts with `.sl-markdown-content`, and `/404` is added to
`pages.exclude`.

The page source travels through the same private marker as `<AeoPage>`: it is emitted only while
Astro-AEO collects a page, never on a visitor's request, and it is removed before anything is written or
served.

Versioned documentation uses an explicit configuration, including when another plugin such as
`starlight-versions` owns the routes:

```js
starlightAeo({
  versions: { current: 'v2', archived: ['v1', { version: 'v0', prefix: 'release-0' }] },
  links: {
    source: { baseUrl: 'https://github.com/example/docs/blob/main/' },
    versions: true,
  },
  aeo: { corpus: { manifest: { enabled: true } } },
});
```

Each archive string uses the same version label and prefix. An object separates the safe
single-segment label from its served prefix. Prefixes match public `starlightRoute.id`, not raw
source-directory names: configure the actual served slug if the content loader normalized it.
Only configured prefixes are interpreted, before or after the public locale prefix. Current
pages keep their routes. The plugin populates `aeo.corpus.versions.current` and defaults archive
order to the configured list; a conflicting explicit current value is rejected. It does not
discover upstream versions, install a versioning plugin, or rewrite source/project routes.

The public route's `isFallback` and `entryMeta` facts identify untranslated pages. Such pages
remain available as HTML and Markdown companions but are excluded from the requested locale's
corpus with `starlight-fallback-locale-excluded`. This also applies when an authored `<AeoPage>`
supplies the source. Authored content and metadata still win; missing route-version facts are
filled from the inferred marker. Source links use relative public `entry.filePath` values and
never expose an absolute local path. Version footers are rendered from known reciprocal
inventory, not guessed URLs. On-demand projects still need an explicit complete catalog for
live corpus paths; a direct companion without known peers omits version links.

These facts use only Starlight's [public route-data API](https://starlight.astro.build/reference/route-data/).
Held source bodies are content-hashed privately, including MDX; raw MDX is never published.
Configured version prefixes can mirror the upstream plugin's
[version slugs](https://starlight-versions.vercel.app/configuration/#slug) without private imports.
