# Starlight plugin

`starlightAeo()` adds Astro-AEO to a [Starlight](https://starlight.astro.build/) docs site. Each docs page publishes the Markdown you wrote, not a conversion of the rendered HTML, and takes its place in `llms.txt` and `llms-full.txt`.

Read this page if your site uses Starlight 0.32 or newer. The plugin works with no options; the sections below cover the links it can append, versioned docs and untranslated pages.

## Example

```js
// astro.config.mjs
import starlight from '@astrojs/starlight';
import starlightAeo from 'astro-aeo/starlight';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [
    starlight({
      title: 'Example Docs',
      plugins: [starlightAeo()],
    }),
  ],
});
```

`starlightAeo()` is a Starlight plugin (Starlight 0.32 or newer). It registers the Astro-AEO integration itself, so do not also add `aeo()` to `integrations`: that is rejected with an error. Pass the integration's options as `aeo`, for example `starlightAeo({ aeo: { discovery: { robots: { enabled: true } } } })`.

In the [starlight example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/starlight), the page `src/content/docs/index.md` is:

```markdown
---
title: Example Docs Home
description: Where the example documentation starts.
---

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

:::tip[Start here]
Read the [install guide](/guides/install/).
:::
```

`astro build` writes its companion (the Markdown copy of the page, at the page's URL with `.md`) as `dist/index.md`:

```markdown
# Example Docs Home

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

> **Tip: Start here**
>
> Read the [install guide](/guides/install/).

---

- Next: [Install the Example](/guides/install/)
```

The title became the heading, the aside became a labeled blockquote, and Starlight's link to the next page was appended.

## Check it works

```bash
astro build
cat dist/index.md
npx astro-aeo audit
```

The companion holds the Markdown you wrote, as above. `audit` ends with a line such as this one, from the example (shortened):

```text
astro-aeo audit: 0 error(s), 12 warning(s), 0 note(s) across 3 page(s) in dist
```

The warnings there are about metadata that a bare Starlight site does not emit (`og:image`, a robots meta tag), the example's short descriptions, and its 404 page.

## Options

| Option | Default | What it changes |
|---|---|---|
| `aeo` | `{}` | Options for the Astro-AEO integration (see the [configuration reference](../../engine/config/README.md)). |
| `links.pagination` | `true` | Append Starlight's previous and next page links to each companion. Parentheses in a link are percent-encoded, and a hand-written link that is already percent-encoded keeps its escapes. |
| `links.edit` | `false` | Append the "edit this page" URL when Starlight resolved one. |
| `links.source` | unset | Append a repository source-view URL using an explicit `{ baseUrl }` ending in `/`. Independent of edit links. Source links use relative public `entry.filePath` values and never expose an absolute local path. |
| `links.versions` | `false` | Append known same-locale version links to companions and corpus text. |
| `versions` | unset | Explicit `{ current, archived }` version labels and served route prefixes. |
| `techArticle` | `true` | Add a minimal `TechArticle` entity from the page's own title, description, language and modified date. Nothing is inferred. |

Three integration defaults differ under Starlight, and each yields to what you set in `aeo`:
`discovery.sitemap.mode` is `'external'` because Starlight registers `@astrojs/sitemap` itself,
`markdown.extraction.selectors` starts with `.sl-markdown-content`, and `/404` is added to
`pages.exclude`.

## How is a docs page turned into Markdown?

Each docs page publishes its authored Markdown, not a conversion of the rendered HTML:

- The page title becomes the top-level heading (unless the body already has one), and `:::note`,
  `:::tip`, `:::caution` and `:::danger` asides become labeled blockquotes
  (`> **Caution: Back up first**`).
- In MDX, `<Tabs>` and `<TabItem label="...">` become labeled sections, `<Aside>`, `<Card>` and
  `<LinkCard>` are converted, and `import` lines are dropped. Code fences are never touched.
- A page that renders a value (an expression, an `export`, any other component, or an attribute computed
  at run time) is not guessed at. It falls back to extracting the rendered `.sl-markdown-content` region
  and records the `authored-source-fallback` diagnostic. Its companion is framed like a converted page:
  the page title as the top-level heading (unless the rendered content already has one) and the same
  footer links. The anchor link Starlight puts after each heading, with its hidden label ("Section
  titled …"), is dropped (see [Extraction](../../content/extract/README.md)).
- An explicit `<AeoPage>` on a page always wins over what the plugin infers.

## How do I set up versioned docs?

Versioned documentation uses an explicit configuration, including when another plugin such as `starlight-versions` owns the routes:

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

1. **Name the current version.** `versions.current` labels every page that is not under an archive prefix. Current pages keep their routes.
2. **List the archived versions.** Each archive string uses the same version label and prefix: `'v1'` is the version `v1`, served under `/v1/`. An object separates the safe single-segment label from its served prefix: `{ version: 'v0', prefix: 'release-0' }` is the version `v0`, served under the prefix `release-0`.
3. **Use the prefix of the served route.** Prefixes match public `starlightRoute.id`, not raw source-directory names: configure the actual served slug if the content loader normalized it. Only configured prefixes are interpreted, before or after the public locale prefix. Configured version prefixes can mirror the upstream plugin's [version slugs](https://starlight-versions.vercel.app/configuration/#slug) without private imports.
4. **Leave `aeo.corpus.versions` to the plugin.** The plugin populates `aeo.corpus.versions.current` and defaults archive order to the configured list; a conflicting explicit current value is rejected. Each archived version then gets its own `llms.txt` family (see [how versions are kept apart](../../content/corpus/README.md#page-versions)).
5. **Turn on version links if you want them.** `links.versions: true` appends a link to the same page in each other version. Version footers are rendered from known reciprocal inventory, not guessed URLs, and a direct companion without known peers omits version links.

A site with `versions: { current: 'v2', archived: ['v1'] }` and `links: { versions: true }` builds a second set of corpus files for the archive (shortened to those files):

```text
dist/llms.txt
dist/llms-full.txt
dist/v1/llms.txt
dist/v1/llms-full.txt
```

and the companion of `/guides/install/` ends with a link to its `v1` counterpart:

```markdown
---

- Version v1: <https://www.example.com/v1/guides/install/>
```

What the plugin does not do:

- It does not discover upstream versions, install a versioning plugin, or rewrite source or project routes.
- It does not list the pages of a project that renders on demand: on-demand projects still need an explicit complete catalog for live corpus paths.

## How are untranslated pages handled?

When a page has no translation, Starlight shows the default language's content at the other locale's URL. The public route's `isFallback` and `entryMeta` facts identify untranslated pages. Such pages remain available as HTML and Markdown companions but are excluded from the requested locale's corpus (the `llms.txt` family of files) with `starlight-fallback-locale-excluded`. This also applies when an authored `<AeoPage>` supplies the source.

## Good to know

- **The page source stays private.** It travels through the same private marker as `<AeoPage>`, which never reaches a visitor (see [the source marker](../../content/page/README.md#source-marker)). Held source bodies are content-hashed privately, including MDX; raw MDX is never published.
- **`<AeoPage>` on a docs page.** The content and metadata you wrote there still win. Version facts it does not give are filled in from what the plugin infers from the route.
- **Only Starlight's public API.** Everything the plugin knows about a page (its title, language, fallback, version and links) comes from Starlight's [public route-data API](https://starlight.astro.build/reference/route-data/).

<!-- generated:numbers -->

## Numbers and proof

- **Needs:** Starlight 0.32.0 or newer.
- **Rules:** 1 rule ID starts with `starlight-`: what the build and the audit report about this feature. It is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Examples:** 1 Starlight example project in the repository. Every release builds and audits it.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Paths are relative to this folder. Entry files in `src/entries/` are named from the package root.

| File | Role |
|---|---|
| `src/entries/starlight.js` | Entry for `astro-aeo/starlight`. The Starlight plugin: validates its options, registers `aeo()` with the Starlight defaults (`starlightDefaults`), declares the `/[...slug]` content route, serves the options module and adds the route middleware. Config time, Node zone. |
| `src/entries/starlight.d.ts` | Hand-written public types for `astro-aeo/starlight`. |
| `route-data.js` | Published as `astro-aeo/starlight/route-data`. Starlight route middleware that adds the inferred source marker to the page head while Astro-AEO collects the page. Request time, edge-safe. |
| `marker.js` | Builds the inferred marker for one route from `Astro.locals.starlightRoute`: title, description, language, version, locale fallback, Markdown or a fallback reason with the footer lines, link footer and an optional `TechArticle`. Edge-safe. |
| `markdown.js` | Converts Starlight Markdown or MDX source to portable Markdown, line by line (asides, tabs, cards), or returns a fallback reason. Edge-safe, imports nothing. |
| `versions.js` | Reads a page's version and version group from the public `route.id` and the configured prefixes. Edge-safe. |

### Allowed imports

`starlight` may import `config`, `integration`, `page`, `schema` and `shared` (`ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)); no feature imports it. The
feature is mixed: `src/entries/starlight.js` is in the Node zone (it is one of `NODE_ENTRIES`),
while every file in this folder is edge-safe, because `route-data.js` is built into the consumer's
SSR output. An edge-safe file may reach only edge-safe files, so only `src/entries/starlight.js`
imports `config` and `integration`; the files in this folder use `page`, `schema` and `shared`.
Enforced by `testing/checks/architecture.test.js`.

### Invariants

- No file imports `@astrojs/starlight`. The plugin uses only Starlight's public plugin API
  (`config:setup`, `addIntegration`, `addRouteMiddleware`) and public route data
  (`Astro.locals.starlightRoute`), so the peer dependency stays optional.
- `route-data.js` adds a marker only when the collection flag (`COLLECT_FLAG` from
  `src/content/page/page-marker.js`) is set on `locals`, so a visitor's response never carries page
  source. The marker is tagged `data-astro-aeo-marker="inferred"`, and the same pass that removes
  authored markers removes it.
- `route-data.js` gets its options only from `virtual:astro-aeo/starlight-options`, which
  `src/entries/starlight.js` serves as a JSON literal. Runtime options must stay JSON-serializable.
- An authored marker wins. `readMarker` (`src/content/page/page-marker.js`) prefers it over an
  inferred one, copies only a missing `version`, `versionGroup` or `versionLinks` from the inferred
  marker, and always keeps the inferred `localeFallback`.
- `markdown.js` never evaluates anything. For a construct it cannot represent it returns
  `{ fallback }`, never partial Markdown; `marker.js` stores that as `sourceFallback`, with the
  footer lines a converted page would get as `fallbackFooter`, and the page falls back to rendered
  extraction. `buildPage` (`src/content/page/page-model.js`) puts the title above the rendered
  output as its top-level heading, unless the output already has one outside code fences, and
  appends the footer, so both kinds of companion have the same frame at build and request time.
  Both paths decide the heading with `hasTopLevelHeading` (`src/content/page/top-level-heading.js`),
  so a page keeps one top-level heading whichever path it takes.
- `src/entries/starlight.js` declares the `/[...slug]` route shape through `declareContentRoutes`
  (`src/engine/integration/content-routes.js`). Starlight's external page routes then count as
  content routes for corpus ownership, and no other integration's routes are opted in.
- Versions come only from explicit configuration. `versions.js` matches configured prefixes
  against the public `route.id`, before or after the locale segment, and reads no upstream plugin
  state and no source directory.
- An untranslated fallback page (`route.isFallback`) keeps its companion but leaves the requested
  locale's corpus; `src/base/shared/locale.js` reports `starlight-fallback-locale-excluded`.
- `starlightDefaults` calls `assertNoRemovedKeys` before it merges its defaults, so a removed-key
  error names only the project's own options.

### Tests

| Test | Project | Covers |
|---|---|---|
| `markdown.test.js` | `unit` | Conversion rules, code fences and fallbacks. |
| `marker.test.js` | `unit` | Marker facts, source links, pagination link encoding, the fallback footer, and marker precedence through `readMarker`. |
| `starlight.test.js` | `unit` | Registration, the options module, version prefixes, defaults and rejected setups. |
| `starlight.e2e.test.js` | `unit` | `astro build` of `fixtures/sites/starlight-static`, including the exact companion of a page that falls back. |
| `starlight-versions.e2e.test.js` | `unit` | Multilingual versioned build of `sites/starlight-versions-static`. |
| `starlight.ssr.test.js` | `ssr` | Builds and serves `sites/starlight-node`, including the exact companion of a page that falls back. |
| `starlight-versions.ssr.test.js` | `ssr` | Builds and serves `sites/starlight-versions-node`. |

The four fixtures need Astro 7, because the pinned Starlight requires it; the two e2e files skip
themselves on Astro 6. Each fixture declares its own `astro` and `@astrojs/starlight` dependencies
so Vite compiles Starlight into the build. The
[`starlight` example](../../../../examples/starlight/) is built and audited by
`examples/examples.test.js`, and `fixtures/consumers/types-consumer/consumer.ts`
checks the declarations.

```bash
pnpm test src/platforms/starlight            # unit and e2e
pnpm run test:ssr src/platforms/starlight    # on-demand builds
pnpm run test:examples examples/examples.test.js
pnpm run test:types
```
