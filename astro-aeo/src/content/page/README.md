# Pages: per-page options, sources and catalogs

Because Astro-AEO reads the rendered HTML, per-page control is a meta tag: one tag in a page's `<head>` keeps that page out of the generated files. A page can also hand over the Markdown it was written in, and a catalog (a module of yours that lists pages) tells Astro-AEO about pages the build cannot see.

A static site needs none of this: every page that can be indexed is picked up. Read this page to leave a page out, to publish your Markdown source exactly as you wrote it, or to cover routes that render on demand (pages the server renders per request).

<a id="per-page-options"></a>

## Example

Add one tag to the `<head>` of a page, here `src/pages/thanks.astro`:

```html
<meta name="aeo" content="no-llms" />
```

The page keeps its companion (the Markdown copy of the page, at the page's URL with `.md`), `dist/thanks.md`, but `llms.txt` and `llms-full.txt` leave it out. The [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) with that extra page builds this `llms.txt`:

```markdown
# Field Notes: A Blog About Static Sites

## Posts

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.

## Pages

- [Field Notes: A Blog About Static Sites](/index.md): Notes on building fast static sites.
```

The tag takes four values:

```html
<meta name="aeo" content="skip" />         <!-- exclude from everything -->
<meta name="aeo" content="no-dotmd" />     <!-- no .md companion -->
<meta name="aeo" content="no-llms" />      <!-- keep out of llms.txt and llms-full.txt -->
<meta name="aeo" content="no-llms-full" /> <!-- keep out of llms-full.txt only -->
```

## Check it works

```bash
astro build
cat dist/llms.txt
ls dist/thanks.md
```

`llms.txt` has no line for the page, and its companion is still in `dist`. With `skip` or `no-dotmd` the `.md` file is gone as well.

## Options

All of these sit under `pages` in the integration's options. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `include` | `['**']` | Path globs of the pages Astro-AEO reads |
| `exclude` | `[]` | Path globs of the pages it leaves out, for example `['/drafts/**']` |
| `respectNoindex` | `true` | Skips a page that carries `<meta name="robots" content="noindex">` |
| `stripTitleSuffix` | `false` | Removes a trailing brand such as `" \| Your Brand"` from page titles: a string, a list of strings or a regular expression |
| `devDynamicDiscovery` | `'startup'` | How `astro dev` finds the paths of prerendered dynamic routes: `'startup'`, `'hot'` (experimental) or `false` |
| `catalogs` | `[]` | Modules that list pages, each `{ module, revalidate? }` |

## How do I keep a page out of the generated files?

Pick the way that fits the page:

- **One page, from its template**: a `<meta name="aeo">` tag, as in the example. To give several values, separate them with spaces or commas: `content="no-dotmd, no-llms"`.
- **A page that search engines must not index**: nothing to do. Pages with `<meta name="robots" content="noindex">` are skipped automatically unless you set `respectNoindex: false`.
- **A whole folder**: a path glob in `pages.exclude`, such as `['/drafts/**']`.
- **A page that hands over its own source or comes from a catalog**: the `directives` field (`index`, `includeInLlms`, `includeInLlmsFull`, `generateMarkdown`). `includeInLlms: false`, `includeInLlmsFull: false` and `generateMarkdown: false` do what `no-llms`, `no-llms-full` and `no-dotmd` do.

What each value of the tag leaves in place:

| Value | Companion | Line in `llms.txt` | Text in `llms-full.txt` |
|---|---|---|---|
| `skip` | no | no | no |
| `no-dotmd` | no | no, unless `corpus.index.includeHtmlOnly` lists the page with a link to its HTML | yes |
| `no-llms` | yes | no | no |
| `no-llms-full` | yes | yes | no |

A `noindex` page, an excluded page and a redirect page (one with `<meta http-equiv="refresh">`) are treated like `skip`.

<a id="giving-a-page-its-own-source"></a>

## How do I give a page its own source?

Astro-AEO reads a page's content out of its rendered HTML. That is a good approximation, but only an approximation: a heading that was `##` in the source is an `<h2>` by the time it is served, and the exact wording of a code fence or a table is gone. When a page is built from Markdown, the page itself still has the original, and can hand it over:

```astro
---
import { defineAeoPage } from 'astro-aeo/page';
import { AeoPage } from 'astro-aeo/components';
import { getEntry, render } from 'astro:content';

const post = await getEntry('blog', Astro.params.slug);
if (!post) return Astro.redirect('/404');
const aeoPage = defineAeoPage({ source: post });
const { Content } = await render(post);
---
<AeoPage {...aeoPage} />
<Content />
```

The companion is then the body of the entry, as written. For an entry whose body holds a table with padded cells and an alignment row, a build writes:

```markdown
## The short answer

A static host serves a file. Nothing runs per request.

| Setup         | Time to first byte |
| :------------ | -----------------: |
| Static file   |              20 ms |
| Server render |             180 ms |

_Last modified: 2026-01-15_
```

Without `<AeoPage>`, the same page is extracted from its HTML: the table comes out as `| Setup | Time to first byte |` over `| --- | --- |`, and the `<h1>` the layout prints is on top.

What `defineAeoPage` takes:

- **`source`**, a content-collection entry. It reads the entry's `body`, `data.title`, `data.description`, `data.image`, the language (`data.language` or `data.lang`), `data.version`, `data.versionGroup` and the dates (`data.published` or `data.pubDate` as the publication date, `data.updatedDate` or `data.pubDate` as the last-modified date).
- **Explicit fields**, which win over the entry: authored Markdown (`markdown`), `title`, `description`, `image`, `language`, `version`, `versionGroup`, `alternates`, `published`, `lastModified`, the source kind and path (`sourceKind`, `sourcePath`), `authors`, Schema.org `entities` and `directives`.

Every field is optional; supplying none is the same as not using it at all, and extraction runs as usual. `<AeoPage>` takes the result as its props (`AeoPageProps`), and `astro check` checks them, whether spread from `defineAeoPage` or written on the component directly.

Two things to know about the body:

- **The body is published as it is.** If your layout prints the title as an `<h1>` and the body starts at `##`, as above, the companion has no top-level heading and `astro-aeo audit` reports `markdown-no-h1`. Pass the Markdown yourself to add it: ``defineAeoPage({ source: post, markdown: `# ${post.data.title}\n\n${post.body}` })``.
- **The `body` of an `.mdx` entry is never used as Markdown**, because it holds imports and JSX: a registered `astro-aeo/mdx` renderer converts it, and without one the page's rendered HTML is extracted. See [Markdown renderers](../renderers/README.md).

<a id="source-marker"></a>

### The source marker

`<AeoPage>` hands the source over inside the page: while Astro-AEO renders the page, the component writes one `<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>` element that holds the Markdown and the metadata. That element is the source marker. It is private transport between your page and Astro-AEO, never part of what you publish:

- **It is written only when Astro-AEO is the one rendering the page**: the build's prerender pass, or a request for the page's `.md` (or for a file a server builds on request, such as `llms.txt`). An ordinary page request never carries it.
- **It is removed from every page before anything is written or served**, so it never reaches a browser and never appears in a `.md` file. A build logs `astro-aeo: removed the source marker from 1 page(s)`. On a server, every response collected this way is stripped as well, error responses and opted-out pages included.
- **A browser could not run it.** The script type is one no browser executes, and the content is escaped the way the JSON-LD components escape theirs.

The [Starlight plugin](../../platforms/starlight/README.md) sends the source of Starlight pages through the same marker, under the same rules. A marker you write with `<AeoPage>` wins over the plugin's.

### Pages that are Markdown files

A standalone `.md` page route (a Markdown file in `src/pages/`) needs no marker: Astro-AEO reads its source directly and removes only the leading YAML frontmatter. When such a route renders on demand, its source is bundled into the server build, so the server can answer with it.

<a id="dynamic-routes-and-catalogs"></a>

## How do pages from dynamic routes get listed?

It depends on where the page is rendered:

| Kind of page | Who lists its paths |
|---|---|
| Prerendered dynamic route, in `astro build` | Astro. Nothing to set up |
| Prerendered dynamic route, in `astro dev` | `pages.devDynamicDiscovery`, on by default |
| On-demand route, a page that exists only in a CMS, a synthetic page | A catalog you write: see [How do I list pages Astro cannot enumerate?](#how-do-i-list-pages-astro-cannot-enumerate) |

Static builds already give Astro-AEO every concrete pathname returned by a prerendered route's `getStaticPaths()`. Those pages receive the same `.md`, `llms.txt`, `llms-full.txt`, schema corpus, and URL-map treatment as file-based pages without a catalog.

### In `astro dev`

In `astro dev`, `pages.devDynamicDiscovery` controls how the corpus (the `llms.txt` family of files), which the dev server builds on request, finds the paths of prerendered dynamic routes:

- **`'startup'`** (the default) remembers the dynamic route files present when the server starts. When a corpus file is requested, and only then, Astro-AEO imports those route modules and calls their `getStaticPaths()` functions. Changes to an existing route module or its content dependencies appear on the next corpus request. Adding or deleting an entire dynamic route file requires a restart.
- **`'hot'`** also tracks dynamic route files that are added or deleted. This mode is experimental because it relies on Astro's private `virtual:astro:routes` module, whose shape may change between Astro releases. If it becomes incompatible, switch back to `'startup'`.
- **`false`** lists only what your catalogs list. When a project has a dynamic page route and no `pages.catalogs` module, Astro-AEO warns that the development corpus is incomplete.

Discovery loads only page modules that Astro has resolved as project-owned, prerendered dynamic routes. Astro-AEO never crawls the site and never parses project content directories. Props returned with `getStaticPaths()` entries are discarded immediately and never enter the corpus. Keep `getStaticPaths()` deterministic and safe to evaluate during a corpus request.

### When two dynamic routes match the same path in `astro dev`

Finding a path is only half the job: the page still has to render. When two dynamic route patterns both match a path and the one Astro sorts first does not produce it, Astro's development server cannot reach the right route through an internal rewrite. A `src/pages/[category]/` route with no entries alongside `src/pages/[...slug].astro` is the common shape. Ordinary requests are unaffected, and so is the build.

- **Astro-AEO recovers in development** by requesting that one page again from the address the development server reported at startup, so the corpus and `.md` companions stay complete. This happens only in `astro dev`, never in a build or on a deployed server.
- **If that fallback is unavailable**, Astro-AEO names the incomplete corpus in the terminal and answers the affected `.md` request with the reason instead of an empty 404.
- **A catalog does not work around this**, because a catalog supplies pathnames and pathnames were never the missing piece.

## How do I list pages Astro cannot enumerate?

Write a catalog. Catalogs remain necessary for on-demand or SSR routes, external CMS-only inventory, synthetic pages, and any other request-time path that Astro cannot enumerate. They are also useful when an automatic pathname needs exact authored Markdown or metadata. A catalog descriptor overlays a matching concrete or automatically discovered path, so its authored source and metadata win:

```js
// astro.config.mjs
aeo({ pages: { catalogs: [{ module: './src/aeo-catalog.js' }] } })
```

```js
// src/aeo-catalog.js
export default {
  name: 'blog',
  async listPages(context) {
    const posts = await fetchPostsFromYourCms();
    return posts.map((p) => ({
      pathname: `/blog/${p.slug}`,
      rendering: 'on-demand',
      title: p.title,
      markdown: p.markdown,
      lastModified: p.updatedAt,
      sourcePath: `cms:${p.id}`,
    }));
  },
};
```

For example, a catalog that lists `/blog/first-post` with the title `Why static sites win`, its own `markdown` and `lastModified: '2026-03-01'` makes a build of the blog example write this companion in place of the extracted one, and `llms.txt` lists the page under the catalog's title:

```markdown
# Why static sites win

Ship plain files. A host serves them without running code.

_Last modified: 2026-03-01_
```

How catalogs run:

- **`context`** contains the command, site URL, base path, and trailing-slash policy.
- **Order.** Catalogs run in configured order both at build time and in server builds; the first descriptor wins when two catalogs name the same normalized path.
- **A failing catalog does not stop you.** A catalog that cannot resolve, import, evaluate, or run `listPages()` warns and contributes nothing rather than failing the build or server startup. The warning is also a finding, `catalog-load-failed`.
- **Types.** A descriptor is a `PageDescriptor`, a catalog a `PageCatalog` and the context a `CatalogContext`, all exported by `astro-aeo/page`.

### How often is a catalog listed?

A request-time server lists each catalog once per process. Give a catalog a `revalidate` window to list it again once that many seconds have passed since its last listing, so a CMS catalog picks up published entries without a restart:

```js
aeo({ pages: { catalogs: [{ module: './src/aeo-catalog.js', revalidate: 30 }] } })
```

- `0` lists on every use of the inventory, and `false` (or omitting it) keeps the first listing.
- If a revalidating catalog's first listing fails, it is retried on its next use instead of staying empty; if a later refresh fails, the last listing stays in place and the refresh is retried after another window.
- A refresh never holds up a request: the last inventory is served until the fresh one is ready.
- On Cloudflare the middleware hands that background refresh to `locals.cfContext.waitUntil`, because a Worker cancels work a finished request left running; the stock adapter and its `fetch` and `hono` handlers set `cfContext`.
- Development always lists afresh, and a build lists once.

### Which files can be a catalog?

Catalog entrypoints must be JavaScript that Node's native module loader can execute: `.js`, `.mjs`, or `.cjs`. This keeps the check before the build identical on every supported Node version. Catalog logic may be authored in TypeScript, but it must be compiled to a JavaScript entrypoint before Astro loads the integration. Source `.ts`, `.tsx`, `.mts`, `.cts`, `.jsx`, and `.astro` catalog entrypoints warn (`catalog-unsupported-module-format`) and contribute nothing. Node's built-in TypeScript support is not a portable substitute: it handles only erasable syntax and ignores `tsconfig.json` behavior. See the [Node TypeScript documentation](https://nodejs.org/api/typescript.html).

<a id="content-and-cms-helpers"></a>

## How do I build a catalog from content entries or a CMS?

`astro-aeo/content` removes the boilerplate above. Every helper is plain data in, plain data out, so a catalog built with them is still loadable by Node before Vite exists (a catalog module cannot import `astro:content`; read a JSON export, a file glob, or an index your project builds).

```js
// src/aeo-catalog.js
import { defineCmsAdapter } from 'astro-aeo/content';

export default defineCmsAdapter({
  name: 'sanity',
  async listPages() {
    const posts = await fetchPostsFromYourCms();
    return posts.map((p) => ({ id: p.id, pathname: `/blog/${p.slug}`, title: p.title, markdown: p.markdown }));
  },
});
```

- `contentPage(entry, overrides?)` returns `<AeoPage>` props from a content-collection entry. It is `defineAeoPage({ source: entry, ...overrides })`.
- `contentDescriptor(entry, { pathname, ...overrides })` returns a serializable catalog descriptor from an entry: title, description, image, language, version, dates, Markdown body, and source path. An `.mdx` body is carried as `source.body` for a registered renderer instead of as Markdown.
- `defineContentCatalog({ name?, entries, toPage })` builds a catalog. `entries(context)` loads your entries and `toPage(entry, context)` returns `{ pathname, ...overrides }`, or `null` to leave one out.
- `defineCmsAdapter({ name, listPages })` builds a catalog whose pages always carry `source.kind: 'cms'` and the source path `cms:<name>:<id>`, whatever the adapter reported. Fetching, credentials, and caching stay in your adapter; Astro-AEO adds no network access.

These catalogs load through the same failure isolation as a hand-written one: a catalog that throws warns, records `catalog-load-failed`, and contributes nothing.

<a id="emdash"></a>

## Good to know

- **EmDash.** EmDash sites use `emdashAeo()` instead of `aeo()`, with a catalog that lists every published entry. See [EmDash CMS](../../platforms/emdash/README.md).
- **One `<meta name="aeo">` tag per page.** Put every value in one tag: only the first such tag of a page is read.
- **A skipped page is recorded, not dropped silently.** Each page left out has a named reason (`excluded`, `redirect`, `noindex` or `skip-token`) in the build's private trace, `.astro/aeo-cache/trace-v1.json` (see [Build cache](../../base/cache/README.md)).
- **A page whose built HTML cannot be read** is skipped with a `page-html-unreadable` warning.
- **What the companion, `llms.txt` and the other files do with a page** is on their own pages: [Markdown companions](../markdown/README.md) and [llms.txt and llms-full.txt](../corpus/README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 6 under `pages`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 17 rule IDs start with `page-` or `catalog-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `page-model.js` | `buildPage`: the single normalization step from rendered HTML (plus an optional marker or authored source) to an `AeoPage` record or a named skip reason. Also the URL helpers (`urlPath`, `absoluteUrl`, `mdHrefFor`, `mdPathnameFor`, `pagePathForMdPath`). Edge-safe, used at build and request time. |
| `page-marker.js` | Reads and removes the `<AeoPage>` marker (`readMarker`, `removeMarkers`, `stripMarkersFromHtml`) and defines its selector, MIME type, the `inferred` variant and the private `COLLECT_FLAG` local. Edge-safe. |
| `page-meta.js` | Reads title, description, `aeo` tokens, noindex, modified time and redirect stubs from HTML with the quote-aware tag scanner, and builds the title-suffix stripper. Edge-safe. |
| `top-level-heading.js` | `hasTopLevelHeading`: whether Markdown has a `# ` heading outside fenced code, as `markdown-no-h1` reads it. `buildPage` and the Starlight marker use it to leave out a title heading the body already has. Edge-safe. |
| `page-identity.js` | The identity keys: `pageCatalogIdentity` (origin plus once-decoded pathname, for catalog overlays) and `corpusPageIdentity` (origin plus page id, for the corpus planner and manifest). Edge-safe. |
| `page-version.js` | `isPageVersion` (a version label that is one safe path segment) and `isVersionGroup`. Edge-safe. |
| `source-kind.js` | The source kinds (`markdown`, `mdx`, `astro`, `cms`, `rendered`, `custom`) and `sourceKindFor`, which infers one from a source path. Edge-safe. |
| `route-facts.js` | `routePatternFor`: the route pattern a pathname matches, from route mechanics only. Edge-safe. |
| `site-meta.js` | `resolveSiteMeta`: the site name and description for corpus headers (explicit `site`, then `site.profile`, then the home page title, then the hostname). Edge-safe, re-exported by `src/engine/config/config.js`. |
| `AeoPage.astro` | The `<AeoPage>` component. Emits the marker script only while the collection flag is set. Exported through `src/entries/components.js`. |
| `build/collect.js` | `collectPages`: reads each built page, resolves authored source (marker, Markdown route or catalog), reads git dates and calls `buildPage`, with the processing cache. Build time. |
| `build/catalogs.js` | Catalog preflight (`preloadCatalogModules`), specifier resolution, listing (`loadCatalogPages`) and the overlay merge with concrete routes (`mergeCatalogPages`). Build time. |
| `build/dist-html.js` | Where a page's HTML lands in the build output, and a reader for it. The filesystem half kept out of the edge-safe modules. Build time. |
| `build/git-mtime.js` | Last-modified date of a source file from git history, falling back to the file's mtime. Build time. |
| `src/entries/page.js` | Entry for `astro-aeo/page`: `defineAeoPage`. Declarations in `src/entries/page.d.ts`. |
| `src/entries/content.js` | Entry for `astro-aeo/content`: `contentPage`, `contentDescriptor`, `defineContentCatalog` and `defineCmsAdapter`. Declarations in `src/entries/content.d.ts`. |

### Allowed imports

`page` may import `cache`, `extract`, `renderers`, `schema` and `shared`. It is imported by almost
every later feature: `components`, `markdown`, `corpus`, `plugins`, `serving`, `analytics`,
`audit`, `reports`, `config`, `integration`, `starlight` and `emdash`. The folder is mixed. Its
root files, `AeoPage.astro` and both entries are edge-safe: they are built into the user's
server or edge function, so they may not import `node:` modules or any Node-zone file. `build/` is
in the Node zone and is the only part that may read the filesystem, run git, import `cache`
(which is wholly Node) or use the `Function` constructor for native imports. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `buildPage` in `page-model.js` performs the single normalization step for build and request
  time (`build/collect.js` and `src/request/serving/serve/page.js` both call it). It returns either
  `{ page }` or `{ skip }` with a named reason (`excluded`, `redirect`, `noindex`, `skip-token`).
  Every skip is reported, never silently dropped.
- `build/collect.js` normalizes rendered build output after concrete routes and catalog
  descriptors are merged. A page whose built HTML cannot be read is skipped with a
  `page-html-unreadable` warning, so the diagnostics manifest and IndexNow can tell it apart from
  a deletion.
- `<AeoPage>` lets a page provide exact authored Markdown and metadata from `defineAeoPage`. Its
  marker is emitted only while `Astro.locals.astroAeoCollect` (`COLLECT_FLAG`) is set: the build's
  prerender pass or a request-time rewrite. An ordinary page request never carries it. The payload
  goes through the same XSS-safe serializer as the JSON-LD components.
- Marker removal is an unconditional build-time pass, independent of generators
  (`src/engine/integration/strip-markers.js`). At request time, collected responses are also
  stripped before conversion or forwarding, including errors and opted-out pages (in
  `src/request/serving/`). Removal matches the attribute in any letter case; `readMarker` reads
  only the lowercase attribute the package writes, so another spelling is removed but never
  trusted as a source.
- `readMarker` prefers an authored marker over an `inferred` one. Inferred facts still fill a
  missing `version`, `versionGroup` or `versionLinks`, and an inferred `localeFallback` always
  survives.
- An MDX entry body (`sourceBody`) is never published as Markdown. Only a registered renderer such
  as `astro-aeo/mdx` may convert it; otherwise the rendered HTML is extracted.
- A marker whose plugin could not supply Markdown (`sourceFallback`, set by the Starlight plugin)
  gets the frame of a converted page around the renderer or extraction output: `# title` on top
  unless the output already has a top-level heading outside code fences, and the marker's
  `fallbackFooter` lines below. This happens in `buildPage`, after the extraction cache, so the
  build and request-time serving frame alike.
- Catalog modules are preflighted in `astro:config:done`, before Vite creates the server graph.
  A catalog that cannot load, or that is a `.ts`, `.tsx`, `.mts`, `.cts`, `.jsx` or `.astro` file,
  is omitted, warns and records a diagnostic instead of breaking the consumer build or server
  startup. A catalog that drops a page it listed marks the inventory incomplete.
- Static builds receive concrete prerendered `getStaticPaths()` paths from Astro. Catalogs remain
  necessary for on-demand, CMS-only, synthetic and other externally inventoried paths, and overlay
  matching concrete routes with exact source and metadata: the concrete route owns the page, the
  descriptor supplies facts. Astro-AEO never crawls the site or parses content directories to
  discover routes.
- In `astro dev`, `'startup'` discovery uses Astro's public route hook to remember the dynamic
  route modules present when the server starts, and imports them lazily, only when an aggregate
  corpus is requested; `'hot'` reads Astro's private `virtual:astro:routes` module. Props returned
  with `getStaticPaths()` entries are discarded immediately and are never placed in a virtual
  module or corpus.
- The development loopback (`src/request/serving/dev-loopback.js`) is the single exception to the
  request-time rule that no network destination is derived from a request: the destination is
  Astro's own bound address, never a header, the transport exists only in `astro dev`, and it is
  reached only after an in-process rewrite has already failed. Its rules are in the
  [serving README](../../request/serving/README.md#invariants).
- A standalone `.md` page route needs no marker: `build/collect.js` reads its source and removes
  only leading YAML frontmatter. On-demand sources are embedded through a Vite `?raw` registry in
  the server build (`src/request/serving/build/virtual-plugin.js`). The release gate's size check
  of the build output measures this cost.
- Build and runtime key catalog pages with the same `pageCatalogIdentity`, so a percent-encoded
  catalog path and Astro's decoded path are one page. `resolveCatalogSpecifier` resolves a catalog
  the same way for preflight, build collection and the runtime build, and trims surrounding
  whitespace like the other module resolvers.
- `build/catalogs.js` is deliberately not part of `astro-aeo/page`: that subpath stays
  `defineAeoPage` plus types. `src/entries/content.js` imports nothing from `astro:content`, so a
  catalog built with it loads in Node before Vite exists.
- `routePatternFor` carries route mechanics only, never props or module content.
- `build/git-mtime.js` runs git through `execFileSync` with no shell, so a path is never shell
  input.

### Tests

| Test | Covers |
| --- | --- |
| `page-model.test.js` | URL helpers and `buildPage`: skip reasons, marker, authored and catalog source precedence, renderer order, and the frame of a fallback page. |
| `page-marker.test.js` | `defineAeoPage`, `readMarker`, marker removal and `loadCatalogPages`. |
| `page-meta.test.js` | The HTML metadata readers and the title-suffix stripper. |
| `route-facts.test.js` | Route patterns without concrete slugs. |
| `content.test.js` | The `astro-aeo/content` helpers. |
| `build/collect.test.js` | `collectPages`: authored source resolution, processing cache use, dates and output-path confinement. |
| `build/catalogs.test.js` | Catalog preflight, specifier resolution, pathname validation and overlay merging. |
| `build/git-mtime.test.js` | The filesystem fallback of `getGitLastModified`. |
| `catalog-failure.e2e.test.js` | Builds `fixtures/sites/catalog-failures`: failed catalogs neither fail the build nor suppress healthy ones. |
| `marker-paths.e2e.test.js` | Builds `fixtures/sites/marker-paths`: markers are removed from file-format and status pages. |

The build-time marker pass and inferred markers are also covered by
`src/engine/integration/strip-markers.test.js` and `src/platforms/starlight/marker.test.js`. All of
these run in the `unit` project:

```bash
pnpm test src/content/page/
```
