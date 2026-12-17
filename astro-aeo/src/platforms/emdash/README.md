# EmDash CMS integration

[EmDash](https://emdashcms.com/) is a full-stack CMS built on Astro: content lives in a database, editors publish in an admin at `/_emdash/admin`, and every page renders on demand. Astro-AEO supports it with one line. `emdashAeo()` finds every published post, page, and project, serves a Markdown copy of each, lists them in `llms.txt` and `llms-full.txt`, and picks up new entries within seconds of publishing, with no rebuild.

Read this page if your site runs on EmDash. `emdashAeo()` needs no options, and it works with every EmDash template (Blog, Marketing, Portfolio, and Starter), with sites that mix them, and on Node and Cloudflare.

## Example

Install the package in your EmDash project, then add `emdashAeo()` next to `emdash()` instead of `aeo()`:

```bash
npm install astro-aeo   # not `astro add`, which would insert a plain aeo()
```

```js
// astro.config.mjs
import emdash, { local } from 'emdash/astro';
import { sqlite } from 'emdash/db';
import emdashAeo from 'astro-aeo/emdash';

export default defineConfig({
  site: 'https://www.example.com',
  security: { allowedDomains: [{ hostname: 'www.example.com' }] }, // Node adapter: see "Good to know"
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [
    react(),
    emdash({ database: sqlite({ url: 'file:./data.db' }), storage: local({ /* ... */ }) }),
    emdashAeo(),
  ],
});
```

Publish a post in the admin, and a few seconds later your site answers with it. This is the [emdash-blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/emdash-blog) with `emdashAeo()` and no options, seeded, built and started on a local machine (shortened):

```text
$ curl -H "Host: www.example.com" http://127.0.0.1:4321/llms.txt
# My Blog

## Home

- [My Blog](/index.md): Thoughts on building for the web.

## Pages

- [Posts](/posts.md): Every post on My Blog.
- [About](/pages/about.md)
- [Notes on Simplicity](/posts/notes-on-simplicity.md): Simplicity isn't the absence of complexity. It's the result of understanding a problem well enough to solve it cleanly.
- [The Case for Static](/posts/the-case-for-static.md): Static sites aren't a step backwards. They're what you get when you take performance and simplicity seriously.
...

$ curl http://127.0.0.1:4321/pages/about.md
# About

A place for writing about software, design, and the occasional stray thought. No posting schedule, no newsletter funnel. Just things I wanted to write down.

Built with Astro and EmDash. The source is open if you want to see how it works.

_Last modified: 2026-12-16_
```

The `Host` header stands in for the deployed address: a server answers `llms.txt` only for the configured `site`.

## Check it works

Build and start your server (`npm run build && npm start` in the examples), then ask for the index and for one entry as Markdown. Use your own host and one of your own pages:

```bash
curl -H "Host: www.example.com" http://127.0.0.1:4321/llms.txt
curl -H "Accept: text/markdown" http://127.0.0.1:4321/pages/about
```

The first lists your published entries, as above. The second answers with the entry's Markdown (`# About` and the text that follows) instead of its HTML.

## Options

`emdashAeo()` takes five options of its own. All are optional.

| Option | Default | What it changes |
|---|---|---|
| `collections` | every collection with a URL pattern, without a section of its own | Per collection: `{ section }` puts its pages under their own `llms.txt` heading, and `false` keeps the collection out of the corpus (the `llms.txt` family of files) |
| `taxonomies` | none | The archive routes to list, such as `{ category: '/category/{slug}' }` |
| `revalidate` | `10` | Seconds until EmDash is read again, so new entries appear without a restart; `0` reads on every request, `false` once per server process |
| `maxEntries` | `50000` | The most pages listed; it matches EmDash's sitemap limit |
| `aeo` | `{}` | Any Astro-AEO option (see the [configuration reference](../../engine/config/README.md)) |

```js
emdashAeo({
  collections: {
    posts: { section: 'Blog' },                          // an llms.txt heading; URLs from the seed urlPattern
    pages: { section: { title: 'Pages', match: ['/about', '/team'] } },
    legal: false,                                        // keep a collection out of the corpus
  },
  taxonomies: { category: '/category/{slug}', tag: '/tag/{slug}' }, // archive routes to list
  revalidate: 10,                                        // seconds; 0 = every request, false = once per process
  maxEntries: 50000,                                     // matches EmDash's sitemap limit
  aeo: { pages: { exclude: ['/search'] } },              // any Astro-AEO option
})
```

A string `section` takes its URLs from the collection's `urlPattern` in the seed file named by
`package.json` (`/posts/{slug}` matches `/posts/**`). A pattern that starts at the site root, such as
`/{slug}`, needs an explicit `match`. EmDash stores no URL for a taxonomy, so archive pages are listed
only when `taxonomies` names their route, and only for terms that have published entries.

With the `taxonomies` line above, the `llms.txt` of the same example gains one line per term (shortened):

```markdown
- [Development](/category/development.md): All posts in the Development category.
- [Design](/category/design.md): All posts in the Design category.
- [Web Development](/tag/webdev.md): All posts in the Web Development tag.
```

### What emdashAeo() sets for you

It registers Astro-AEO for you with these defaults. Anything you pass as `emdashAeo({ aeo: { ... } })`
wins, and your own `pages.exclude` and `pages.catalogs` entries come first:

| Option | Default under EmDash | Why |
|---|---|---|
| `pages.exclude` | adds `/_emdash/**` and `/404` | the admin, API, and 404 page are not content |
| `pages.catalogs` | adds the EmDash catalog, `revalidate: 10` | EmDash pages exist only at request time |
| `markdown.negotiation` | `'response'` | every EmDash page renders on demand |
| `discovery.robots.enabled` | `false` | EmDash serves its own `robots.txt` |
| `discovery.sitemap.mode` | `'disabled'` | EmDash serves its own sitemaps |

`markdown.negotiation: 'response'` turns on content negotiation: a request that asks for `text/markdown` at a page's own URL gets the Markdown (see [content negotiation](../../request/serving/README.md#content-negotiation)).

## Which entries are listed

The catalog (the module that lists a site's pages on request) lists every published entry of every collection that has a URL pattern, at the URL EmDash itself builds from that pattern (`{slug}`, `{id}`, and the date tokens `{year}` to `{second}`).

- **It follows EmDash's sitemap rules.** Collections with SEO turned off, drafts, deleted entries, entries without a slug, and entries marked noindex in the SEO panel are left out.
- **A collection without a URL pattern is skipped**, such as the Marketing template's `pages`, because fixed routes (`/`, `/pricing`) render it, and Astro-AEO already knows those.
- **It never opens a database itself.** The catalog reads EmDash through its public read API from your own `emdash` install, so it works with any EmDash database.
- **New entries need no restart.** Entries you publish appear within `revalidate` seconds.

## What each template gets

| EmDash template | Listed automatically | Options worth setting |
|---|---|---|
| Blog | `/posts/*`, `/pages/*` | `taxonomies` for `/category/*` and `/tag/*`; exclude `/search` |
| Marketing | `/`, `/pricing`, `/contact` (fixed routes) | none |
| Portfolio | `/work/*`, `/about` | none |
| Starter | `/posts/*`, root pages such as `/about` | `taxonomies` |
| Your own mix | every collection with a URL pattern | `collections` for `llms.txt` sections or to leave one out |

Each row has a complete, tested project under [`examples/`](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples): `emdash-blog`, `emdash-marketing`, `emdash-portfolio`, `emdash-starter`, the mixed `emdash` site, and `emdash-cloudflare`.

<a id="things-to-know"></a>

## Good to know

- **Use it instead of `aeo()`, together with `emdash()`.** `emdashAeo()` throws if `aeo()` is also registered, or if `emdash()` is missing. It accepts the current option names only.
- **IndexNow cannot be enabled.** The build has no page inventory for an EmDash site, so IndexNow would read every page as removed.
- **Translated entries.** With i18n enabled, the catalog lists the default locale only and warns once. Describe translated entries in a catalog of your own.
- **`llms.txt` answers for your own address only.** In production a deployed server answers `llms.txt` and the other corpus files for the configured `site` origin, not for arbitrary `Host` headers. On the Node adapter, the request's host counts only when Astro's `security.allowedDomains` lists it: without that the server sees a `localhost` origin, and `llms.txt` and `llms-full.txt` answer `404`.
- **Minimum versions.** Building `llms.txt` on request needs Astro 6.3 or newer (see [when the server answers 503](../../content/corpus/README.md#when-the-server-answers-503)), and EmDash needs Node 22.16 or newer.
- **Cloudflare.** The catalog reads D1 through EmDash's own per-request session, so the options are the same as on Node. [`emdash-cloudflare`](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/emdash-cloudflare) runs the mixed site in workerd on a local D1 database.

<!-- generated:numbers -->

## Numbers and proof

- **Needs:** EmDash 1.0.1 or newer.
- **Examples:** 6 EmDash example projects in the repository. Every release builds, audits and serves each one.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Paths are relative to this folder. Entry files in `src/entries/` are named from the package root.

| File | Role |
|---|---|
| `src/entries/emdash.js` | Entry for `astro-aeo/emdash`. Validates the options, reads collection URL patterns from the seed file that `package.json` names, registers `aeo()` with the EmDash defaults (`emdashDefaults`) and adds the Vite plugin that serves `virtual:astro-aeo/emdash`. Config time, Node zone. |
| `src/entries/emdash.d.ts` | Hand-written public types for `astro-aeo/emdash`. |
| `catalog.js` | Published as `astro-aeo/emdash/catalog`. The page catalog `emdashAeo()` registers: it imports the bridge lazily and lists pages through it. Request time, inside the server build (Node or workerd), edge-safe. |
| `inventory.js` | `listEmDashPages`: every published entry of each collection with a URL pattern, plus taxonomy archive pages, read through an injected reader with EmDash's sitemap rules applied. Pure, edge-safe. |
| `url-pattern.js` | Resolves EmDash URL patterns (`{slug}`, `{id}`, date tokens) to paths, parses EmDash dates, and turns a pattern into an `llms.txt` section glob. Pure, edge-safe. |

### Allowed imports

`emdash` may import `config`, `integration` and `page` (`ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)); no feature imports it. The
feature is mixed: `src/entries/emdash.js` is in the Node zone (it is one of `NODE_ENTRIES` and reads
files with `node:fs`), while every file in this folder is edge-safe, because `catalog.js` runs in
the consumer's server build, including workerd. Only `src/entries/emdash.js` imports `config` and
`integration`; `catalog.js` uses `defineCmsAdapter` from `src/entries/content.js`, an entry owned by
`page`. Enforced by `testing/checks/architecture.test.js`.

### Invariants

- The generated `virtual:astro-aeo/emdash` module is the only code that imports `emdash`
  (`emdash` and `emdash/runtime`); no file in this package imports it. The bridge's imports
  resolve from the project root, so the peer dependency stays optional and the catalog shares
  EmDash's own modules and database connection (on D1, its per-request binding).
- `catalog.js` imports the bridge lazily. Outside Vite, Node rejects the `virtual:` scheme
  (`ERR_UNSUPPORTED_ESM_URL_SCHEME`) and the catalog returns `[]`: the native build pass lists
  nothing, and the server owns the inventory. Every other failure is thrown, so the runtime warns
  and retries instead of caching an empty site.
- The catalog reads only EmDash's public read API (`getDb`, `createSchemaAccess`,
  `createContentAccess`, `getTaxonomyTerms`, `isI18nEnabled`, `getI18nConfig`) and never opens a
  database itself.
- `inventory.js` and `url-pattern.js` do no I/O: the reader is injected. They mirror EmDash's
  sitemap rules and URL pattern resolution, with one deliberate difference: a token without a
  value yields `null` instead of a literal `{year}` in a public URL.
- A collection without a URL pattern is skipped, never guessed at.
- The bridge module receives only JSON options: `collections` reduced to `false` or `{}`,
  `taxonomies` and `maxEntries`. Section titles and globs stay in the build-time configuration.
- Seed-file URL patterns are read at config time only to name `llms.txt` sections. The runtime
  catalog reads the live patterns from the database.
- `emdashDefaults` calls `assertNoRemovedKeys` before it merges its defaults, so a removed-key
  error names only the project's own options.

### Tests

| Test | Project | Covers |
|---|---|---|
| `emdash.test.js` | `unit` | Registration, the options passed to the bridge, defaults, seed-file sections and rejected setups. |
| `inventory.test.js` | `unit` | Inventory rules, and the catalog module: it lists nothing when Node cannot load the bridge and rethrows any other failure. |
| `url-pattern.test.js` | `unit` | Pattern interpolation, date parsing and globs. |
| `examples/emdash.test.js` (at the repository root) | `examples` | Builds each `emdash` and `emdash-<template>` example once, audits it, serves it and checks the request-time contract against its seeded database. |

The [EmDash examples](../../../../examples/) need a seeded database and a running server, so
`examples/examples.test.js` only checks that they exist and leaves them to `emdash.test.js`.
`emdash-cloudflare` runs in workerd through `astro preview`; the harness seeds Miniflare's local D1
file with EmDash's CLI after the first request creates it, then waits one `revalidate` window. The
example test skips below Node 22.16, which EmDash requires.
`fixtures/consumers/types-consumer/consumer.ts` checks the declarations.

```bash
pnpm test src/platforms/emdash
pnpm run test:examples examples/emdash.test.js
pnpm run test:types
```
