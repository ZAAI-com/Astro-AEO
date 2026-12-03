# Pages: per-page options, sources and catalogs

## Per-Page Options

Because Astro-AEO reads the rendered HTML, per-page control is a meta tag. Add one to any page's `<head>`:

```html
<meta name="aeo" content="skip" />         <!-- exclude from everything -->
<meta name="aeo" content="no-dotmd" />     <!-- no .md companion -->
<meta name="aeo" content="no-llms" />      <!-- keep out of llms.txt and llms-full.txt -->
<meta name="aeo" content="no-llms-full" /> <!-- keep out of llms-full.txt only -->
```

Pages with `<meta name="robots" content="noindex">` are skipped automatically unless you set `respectNoindex: false`.

## Giving a page its own source

Astro-AEO reads a page's content out of its rendered HTML. That is a good
approximation, but only an approximation: a heading that was `##` in the source is
an `<h2>` by the time it is served, and the exact wording of a code fence or a
table is gone. When a page is built from Markdown, the page itself still has the
original, and can hand it over:

```astro
---
import { defineAeoPage } from 'astro-aeo/page';
import { AeoPage } from 'astro-aeo/components';
import { getEntry, render } from 'astro:content';

const post = await getEntry('blog', Astro.params.slug);
const aeoPage = defineAeoPage({ source: post });
const { Content } = await render(post);
---
<AeoPage {...aeoPage} />
<Content />
```

`defineAeoPage` reads `body`, `data.title`, `data.description`, image, language, version, and dates from a
content-collection entry, or accepts explicit authored Markdown/MDX, source kind/path, authors,
Schema.org entities, and directive hints. Every field is optional; supplying none is the same as
not using it at all, and extraction runs as usual. The `body` of an `.mdx` entry is never used as
Markdown, because it holds imports and JSX: a registered `astro-aeo/mdx` renderer converts it, and
without one the page's rendered HTML is extracted.

The marker the component emits is internal. It is written only when Astro-AEO is
the one rendering the page (the build's prerender pass, or a request for the `.md`),
and it is removed from every page before anything is written or served, so it never
reaches a browser and never appears in a `.md` file.

Standalone `.md` page routes need no marker: Astro-AEO reads their source directly,
removes only leading YAML frontmatter, and embeds on-demand sources through a Vite
`?raw` registry in the server bundle. The release bundle-size gate measures this cost.

## Dynamic routes and catalogs

Static builds already give Astro-AEO every concrete pathname returned by a prerendered
route's `getStaticPaths()`. Those pages receive the same `.md`, `llms.txt`,
`llms-full.txt`, schema corpus, and URL-map treatment as file-based pages without a
catalog.

In `astro dev`, `pages.devDynamicDiscovery` controls how aggregate live corpora find
prerendered dynamic paths:

- `'startup'` (default) uses Astro's public route hook to remember the dynamic route
  modules present when the server starts. Astro-AEO imports those modules lazily only
  when an aggregate corpus is requested, then calls their `getStaticPaths()` functions.
  Changes to an existing route module or its content dependencies appear on the next
  corpus request. Adding or deleting an entire dynamic route file requires a restart.
- `'hot'` also tracks dynamic route-file additions and deletions. This mode is
  experimental because it relies on Astro's private `virtual:astro:routes` module,
  whose shape may change between Astro releases. If it becomes incompatible, switch
  back to `'startup'`.
- `false` preserves catalog-only development enumeration. When a project has a dynamic
  page route and no `pages.catalogs` module, Astro-AEO warns that the development corpus
  is incomplete.

Enumeration is only half the job: a discovered path still has to render. When two dynamic
route patterns both match a path and the one Astro sorts first does not produce it,
Astro's development server cannot reach the right route through an internal rewrite. A
`src/pages/[category]/` route with no entries alongside `src/pages/[...slug].astro` is the
common shape. Ordinary requests are unaffected, and so is the build.

Astro-AEO recovers in development by re-requesting that one page from the address the
development server reported at startup, so the corpus and `.md` companions stay complete.
This is the single exception to the request-time rule that no network destination is
derived from a request: the destination is Astro's own bound address, never a header, the
transport exists only in `astro dev`, and it is reached only after an in-process rewrite
has already failed. If the fallback is unavailable, Astro-AEO names the incomplete corpus
in the terminal and answers the affected `.md` request with the reason instead of an empty
404. Catalogs do not work around this, because a catalog supplies pathnames and pathnames
were never the missing piece.

Discovery loads only page modules that Astro has resolved as project-owned,
prerendered dynamic routes. Astro-AEO never crawls the site and never parses project
content directories. Props returned with `getStaticPaths()` entries are discarded
immediately and are never placed in a virtual module or corpus. Keep
`getStaticPaths()` deterministic and safe to evaluate during an aggregate corpus
request.

Catalogs remain necessary for on-demand or SSR routes, external CMS-only inventory,
synthetic pages, and any other request-time path that Astro cannot enumerate. They are
also useful when an automatic pathname needs exact authored Markdown or metadata. A
catalog descriptor overlays a matching concrete or automatically discovered path, so
its authored source and metadata win:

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

A catalog that cannot resolve, import, evaluate, or run `listPages()` warns and
contributes nothing rather than failing the build or server startup. Catalogs run in
configured order in both builds and server bundles; the first descriptor wins when
two catalogs name the same normalized path. `context` contains the command, site URL,
base path, and trailing-slash policy.

A request-time server lists each catalog once per process. Give a catalog a `revalidate` window to
list it again once that many seconds have passed since its last listing, so a CMS catalog picks up
published entries without a restart: `{ module: './src/aeo-catalog.js', revalidate: 30 }`. `0` lists
on every use of the inventory, and `false` (or omitting it) keeps the first listing. If a revalidating
catalog's first listing fails, it is retried on its next use instead of staying empty; if a later
refresh fails, the last listing stays in place and the refresh is retried after another window.
A refresh never holds up a request: the last inventory is served until the fresh one is ready.
On Cloudflare the middleware hands that background refresh to `locals.cfContext.waitUntil`, because
a Worker cancels work a finished request left running; the stock adapter and its `fetch` and `hono`
handlers set `cfContext`.
Development always lists afresh, and a build lists once.

Catalog entrypoints must be JavaScript that Node's native module loader can execute:
`.js`, `.mjs`, or `.cjs`. This keeps build preflight identical on every supported Node
version. Catalog logic may be authored in TypeScript, but it must be compiled to a
JavaScript entrypoint before Astro loads the integration. Source `.ts`, `.tsx`, `.mts`,
`.cts`, `.jsx`, and `.astro` catalog entrypoints warn and contribute nothing. Node's
built-in TypeScript support is not a portable substitute: it handles only erasable syntax
and ignores `tsconfig.json` behavior. See the
[Node TypeScript documentation](https://nodejs.org/api/typescript.html).

## Content and CMS helpers

`astro-aeo/content` removes the boilerplate above. Every helper is plain data in, plain data out, so a
catalog built with them is still loadable by Node before Vite exists (a catalog module cannot import
`astro:content`; read a JSON export, a file glob, or an index your project builds).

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

- `contentPage(entry, overrides?)` returns `<AeoPage>` props from a content-collection entry. It is
  `defineAeoPage({ source: entry, ...overrides })`.
- `contentDescriptor(entry, { pathname, ...overrides })` returns a serializable catalog descriptor from
  an entry: title, description, image, language, version, dates, Markdown body, and source path. An
  `.mdx` body is carried as `source.body` for a registered renderer instead of as Markdown.
- `defineContentCatalog({ name?, entries, toPage })` builds a catalog. `entries(context)` loads your
  entries and `toPage(entry, context)` returns `{ pathname, ...overrides }`, or `null` to leave one out.
- `defineCmsAdapter({ name, listPages })` builds a catalog whose pages always carry
  `source.kind: 'cms'` and the source path `cms:<name>:<id>`, whatever the adapter reported. Fetching,
  credentials, and caching stay in your adapter; Astro-AEO adds no network access.

These catalogs load through the same failure isolation as a hand-written one: a catalog that throws
warns, records `catalog-load-failed`, and contributes nothing.

## EmDash

EmDash sites use `emdashAeo()` instead of `aeo()`, with a catalog that lists every published entry.
See [EmDash CMS](../emdash/README.md).
