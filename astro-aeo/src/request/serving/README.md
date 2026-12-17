# Serving .md companions and content negotiation

Every eligible page (a page that can be indexed and has not opted out) gets a companion: the Markdown copy of the page, at the page's URL with `.md`. This page is about how a companion reaches the client that asks for it, and about content negotiation: answering a request that asks for `text/markdown` at the page's own URL.

Companions need no setup. On a static host they are files in the build folder (the folder `astro build` writes, `dist`), and with an adapter the server answers `.md` requests itself. Read this page to make a static host send them as Markdown, to turn on content negotiation, or when a server does not answer a `.md` path or `llms.txt` the way you expect.

## Example

A build with no adapter writes each companion as a file beside its page. The [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) builds:

```text
dist/blog/first-post.md
dist/blog/first-post/index.html
dist/index.html
dist/index.md
dist/llms-full.txt
dist/llms.txt
```

Any static host serves these files as they are. Some hosts need one header rule to send the Markdown content type: see [How do I make a static host serve .md as Markdown?](#serving-md-companions)

With an adapter, the server answers a `.md` request and sets the content type itself. A page that renders on demand (a page the server renders per request) has no file at all. The [ssr example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/ssr) uses the Node adapter and renders every page on demand. Built and started on your machine, it answers:

```bash
curl -i http://localhost:4321/index.md
```

```text
HTTP/1.1 200 OK
content-type: text/markdown; charset=utf-8
etag: "43bbe3826257a9f8619c7a4b917b3eeb61234dc5772e4d1579d1f84a595431f4"
link: <https://www.example.com/>; rel="canonical"

# Ledger: Live Inventory for Small Warehouses

This example page carries enough plain prose for a useful Markdown companion. ...

[The widget](https://www.example.com/items/widget/)
```

(Shortened: the `Date` and connection headers and most of the paragraph are left out.)

## Check it works

Ask your deployed site for a companion and look at the content type:

```bash
curl -sI https://yoursite.com/index.md | grep -i content-type
```

```text
content-type: text/markdown; charset=utf-8
```

`astro-aeo doctor` makes the same request for you. With content negotiation on, it also tries every `Accept` case:

```bash
npx astro-aeo doctor --url https://yoursite.com/
```

```text
  ok markdown-mime  configured   /index.md is served as text/markdown; charset=utf-8
  ok negotiation    configured   the deployment matches all 26 Accept cases for negotiation "response"
```

(Shortened to the two checks this page is about. The rest is in [Doctor and fix](../../commands/doctor/README.md).)

In `astro dev` the companions are served live at the same URLs.

## Options

These sit in the integration's options. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `markdown.negotiation` | `'off'` | Content negotiation on pages that render on demand: `'response'` answers with Markdown at the page's own URL, `'redirect'` answers with a `303` to the `.md` URL |
| `markdown.cacheControl` | not set | The `Cache-Control` value of Markdown responses. Not set, they keep the policy they inherit |
| `artifacts.replace` | `[]` | Exact served pathnames that Astro-AEO may take over from your project, such as a literal `.md` route |

<a id="serving-md-companions"></a>

## How do I make a static host serve .md as Markdown?

On a static host the companions are plain files, and many hosts send a file with an unknown extension as `text/plain`, as `application/octet-stream`, or as a download. To keep answer engines reading them as Markdown, set `Content-Type: text/markdown; charset=utf-8` for `*.md`:

**Render** (`render.yaml`):

```yaml
headers:
  - path: /*.md
    name: Content-Type
    value: text/markdown; charset=utf-8
  - path: /**/*.md
    name: Content-Type
    value: text/markdown; charset=utf-8
```

Render matches root and nested files separately. Both rules are needed, as described
in its [header matching documentation](https://render.com/docs/static-site-headers).

**Netlify / Cloudflare Pages** (`public/_headers`):

```text
/*.md
  Content-Type: text/markdown; charset=utf-8
```

**Vercel** (`vercel.json`):

```json
{
  "headers": [
    {
      "source": "/(.*)\\.md",
      "headers": [{ "key": "Content-Type", "value": "text/markdown; charset=utf-8" }]
    }
  ]
}
```

**nginx**:

```nginx
location ~ \.md$ {
    default_type text/markdown;
    charset utf-8;
    charset_types text/markdown;
}
```

`npx astro-aeo fix` can make the Render, Netlify, Cloudflare Pages and Vercel edit for you. It shows the change first and writes only when you pass `--write`: see [Doctor and fix](../../commands/doctor/README.md).

<a id="content-negotiation"></a>

## How do I serve Markdown at a page's own URL?

Set `markdown.negotiation`. It lets a client ask for Markdown at a page's own URL instead of its `.md` path. `'response'` returns Markdown at the original URL; `'redirect'` sends a `303` to the `.md` URL. The default is `'off'`.

```js
// astro.config.mjs
aeo({ markdown: { negotiation: 'response' } });
```

The ssr example has it on. A request that asks for `text/markdown` gets the companion at the page's URL:

```bash
curl -i -H 'Accept: text/markdown' http://localhost:4321/
```

```text
HTTP/1.1 200 OK
content-type: text/markdown; charset=utf-8
etag: "43bbe3826257a9f8619c7a4b917b3eeb61234dc5772e4d1579d1f84a595431f4"
link: <https://www.example.com/>; rel="canonical"
vary: Accept

# Ledger: Live Inventory for Small Warehouses
```

(Shortened: the `Date` and connection headers and the rest of the body are left out.)

With `'redirect'`, the same kind of request for `/items/widget/?ref=a` is answered with a redirect to the `.md` URL, and the query is kept (shortened the same way):

```text
HTTP/1.1 303 See Other
link: <https://www.example.com/items/widget/>; rel="canonical"
location: /items/widget.md?ref=a
vary: Accept
```

The `Accept` header decides. Markdown has to be asked for explicitly, and it has to outrank HTML strictly:

- **Anything less resolves to HTML.** A wildcard (`*/*` or `text/*`), a tie, a missing header, and a malformed one all resolve to HTML, so browsers, curl, and crawlers that send `*/*` are unaffected.
- **Media parameters must match.** They are compared with the `text/markdown; charset=utf-8` that the server sends. Another charset, or a parameter the server does not know, is not a match.
- **`text/x-markdown` is another type.** The legacy type is distinct and does not opt a client into `text/markdown`.

| `Accept` header | Answer |
|---|---|
| `text/markdown` | Markdown |
| `text/markdown, text/html;q=0.5` | Markdown |
| `text/markdown;charset=UTF-8, text/html;q=0.5` | Markdown |
| `text/markdown, text/html` (a tie) | HTML |
| `text/html, text/markdown;q=0.8` | HTML |
| `*/*`, `text/*`, or no header | HTML |
| `text/markdown;q=0` (a refusal) | HTML |
| `text/markdown;q=notanumber` (malformed) | HTML |
| `text/markdown;charset=iso-8859-1, text/html;q=0.5` | HTML |
| `text/markdown;q=0.5, application/xhtml+xml;q=0.9` (XHTML counts as HTML) | HTML |
| `text/x-markdown` | HTML |

## Why does a prerendered page not negotiate?

Content negotiation applies to on-demand routes only. Astro does not expose request headers to a prerendered route, deliberately: those pages become static files, so honouring a request header would work in `astro dev` and then silently stop working once deployed.

- **A project with no adapter cannot negotiate anywhere.** It prerenders everything, and Astro-AEO warns if you configure negotiation there:

  ```text
  [WARN] [astro-aeo] astro-aeo: markdown.negotiation is "response" but this project has no adapter, so every route is prerendered and none can negotiate. Astro does not expose request headers to a prerendered route. Add an adapter and mark the routes that should negotiate with `export const prerender = false`, or set markdown.negotiation to "off". The .md companions are unaffected.
  ```

- **The `.md` companions are unaffected** and work on any hosting.
- **A fully static site can still negotiate** in its host's edge layer: see [Static edge negotiation](../edge/README.md).

## How do I set the cache policy of Markdown responses?

Negotiated responses inherit the page's cache policy. To override it, set `markdown.cacheControl` to a `Cache-Control` value:

```js
aeo({ markdown: { negotiation: 'response', cacheControl: 'public, max-age=300' } });
```

- The override also applies to the companions a server generates for a direct `.md` request, and to known static companions served through the [edge helpers](../edge/README.md). Application HTML, redirects and unlisted assets keep their own policy.
- It replaces the policy of successful (`2xx`) and `304` responses only: Markdown rendered from an error page keeps that page's policy.
- Leaving the option out preserves the inherited behavior.

## What does an adapter change?

With an adapter, Astro-AEO's pre-middleware (middleware that runs before the project's own) answers `.md` requests. It sets the content type itself and sends the request back through your routing, so your own middleware and its authentication apply to a `.md` request exactly as they do to the HTML.

- **Fallback routes.** Configuring an adapter authorizes Astro-AEO to inject on-demand fallback routes: a catch-all for `.md` requests, and one for every enabled file it serves on request. These endpoints exist so the host's routing reaches the pre-middleware before a custom 404 page does. They return `404` when the pre-middleware declines the request.
- **Output mode.** The fallback routes can turn an otherwise static adapter build into server or hybrid output. That does not move the corpus (the `llms.txt` family of files): `llms.txt` and `llms-full.txt` are still written at build time unless one of your own page routes renders on demand (see [How does this work on a server-rendered site?](../../content/corpus/README.md#request-time-corpora)).
- **Your own `.md` routes.** A literal `.md` route of your project keeps its path unless its exact served pathname is listed in `artifacts.replace`.
- **Cloudflare.** The stock `@astrojs/cloudflare()` adapter needs no extra wiring. If you replace its worker entrypoint with a hand-written `astro/fetch` handler, wrap the app response in `finalize(state, response)` from `@astrojs/cloudflare/fetch` (Astro 7.3 and newer). Without it, cookies set during the request may never reach the client, including the ones Astro-AEO merges when it sends a direct `.md` request through your route. The `@astrojs/cloudflare/hono` middleware applies those headers already.

## Why does my server answer 404 for llms.txt?

Some files belong to one origin: `llms.txt`, `llms-full.txt`, the other corpus paths, and the domain profile (the identity file at `/.well-known/domain-profile.json`). A server answers them only when the origin of the request matches the configured `site` or one of the configured i18n domains.

`astro dev` and `astro preview` also accept their loopback origin. A deployed server does not, so a spoofed `Host: localhost` cannot claim the configured site. The built server of the ssr example, started locally, shows the rule. It answers `404` for the loopback origin and `200` for the site's host name:

```bash
curl -i http://localhost:4321/llms.txt
```

```text
HTTP/1.1 404 Not Found
cache-control: no-store
```

```bash
curl -i -H 'Host: www.example.com' http://localhost:4321/llms.txt
```

```text
HTTP/1.1 200 OK
content-type: text/plain; charset=utf-8
etag: "bf0253370f64d1ddf1940228c5d6472d01b10b281c83e56c02e5fa8ab85b730a"

# Ledger: Live Inventory for Small Warehouses

## Home

- [Ledger: Live Inventory for Small Warehouses](/index.md): Ledger shows live stock levels.

## Pages

- [Ledger Inventory Item Detail and Stock Page](/items/widget.md): Live stock for one item.
```

(Shortened: the `Date` and connection headers are left out.)

On Astro 6, and again from Astro 7.4, the Node adapter rewrites the request host to `localhost` unless the domain is allowed, so those projects need Astro's own host trust for these files to be reachable:

```js
export default defineConfig({
  site: 'https://www.example.com',
  security: { allowedDomains: [{ hostname: 'www.example.com' }] },
});
```

- List every i18n domain too. A Node build whose corpus is served on request warns and names each missing hostname.
- Astro 7.0 through 7.3 keep the request `Host` header without the setting.
- Allowed domains also let Astro trust matching `X-Forwarded-Host` values, so list only hosts your proxy actually serves.

A `503` for these files has other causes: see [When the server answers 503](../../content/corpus/README.md#when-the-server-answers-503).

## What changes in astro dev when my project redirects its own /404?

`astro dev` receives the same fallback routes, adapter or not, when the project routes its own `/404` to a redirect (`redirects: { '/404/': '/error/' }`). Astro resolves a redirect route in its routing layer, before middleware runs, so such a project would otherwise answer `llms.txt`, `robots.txt`, `/.well-known/domain-profile.json`, and every `.md` companion with that redirect instead of letting Astro-AEO respond.

Two consequences apply to those development servers only:

- An unclaimed `.md` path returns a bodyless `404` rather than reaching the 404 route.
- Companions of prerendered pages are rendered through a loopback request to the development server, which the terminal log shows.

Any other `/404`, including none at all, dispatches middleware on its own, so nothing is injected and nothing changes. Build output is never affected: a build without an adapter still injects nothing.

One combination stays out of reach on Astro 6 and older: a project that sets `trailingSlash: 'always'` and redirects its own `/404`. Those Astro versions derive a dynamic route's trailing-slash pattern from the project configuration alone, so the injected `.md` catch-all matches `/about.md/` but not `/about.md`, and the redirect answers the slashless spelling. The exact artifact paths (`llms.txt`, `llms-full.txt`, `robots.txt`, `/.well-known/domain-profile.json`, `/llms/manifest.json`) are unaffected on every supported Astro, because a static endpoint path carrying a file extension is already exempt. Astro 7 extends that exemption to dynamic endpoint patterns, so companions work there too.

## Good to know

- **Negotiated responses can be cached and revalidated.** They merge `Vary: Accept`, use a full SHA-256 `ETag`, and support `HEAD` and `If-None-Match`. A `304` avoids response bytes but currently still calculates the Markdown.
- **A `304` from your own page.** It is re-evaluated with a sanitized GET only when Markdown is strictly preferred; otherwise it passes through unchanged.
- **What negotiation leaves alone.** Redirects, API responses, negotiated error pages, and `204`/`205` responses retain the application's original behavior. Encoded and partial (`206`) HTML responses are not transformed.
- **Error pages.** An explicit `.md` request may convert an HTML error body while preserving its status. An unknown `.md` path answers a Markdown `404`.
- **Astro's `memoryCache()`.** Astro 7.3's `memoryCache()` skips caching a response that carries `Vary: Cookie` or `Vary: *`. Negotiated responses vary on `Accept`, so they stay cacheable; a drop in hit rate comes from cookie-varying responses your own site emits, not from content negotiation.
- **Vercel's edge helper.** It performs an anonymous, bounded `HEAD` request for the companion before a rewrite or negotiation redirect, and falls back to HTML if the asset is missing or unavailable.
- **Adapters.** The behavior on this page is tested with the Node, Cloudflare, Deno, Vercel and Netlify adapters, and on Bun through the Node adapter's standalone build (Astro has no official Bun adapter). The edge helpers are tested locally, not as deployed-provider verification.

<!-- generated:numbers -->

## Numbers and proof

- **Adapters:** 5 (Node, Cloudflare, Netlify, Vercel and Deno). Every release builds a test site with each one and checks its answers locally, not on the hosts themselves.
- **Performance:** a release fails if a request for a Markdown copy takes more than 10 ms longer than the same page as HTML (95th percentile).
- **Follows:** standard HTTP semantics for negotiation, `HEAD` and validators ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `src/entries/middleware.js` | Entry for `astro-aeo/middleware`: re-exports `middleware.js` below. Declarations in `src/entries/middleware.d.ts`. |
| `src/entries/middleware.d.ts` | Declares `onRequest`. |
| `middleware.js` | `onRequest`, the pre-middleware. Handles build-time collection and internal re-entries, then sends a public `GET` or `HEAD` to plugin artifacts, owned artifacts, `.md` companions and finally negotiation. Also `isInternalAeoRequest`. |
| `request-facts.js` | `createRequestFacts`: who owns the path, which artifact it names, and its memoized Markdown companion. Also `buildOwnsInventoryArtifact`. |
| `artifact-handlers.js` | `servePluginTarget` (runtime plugin artifacts), `serveOwnedArtifact` (robots, domain profile, `llms.txt`, `llms-full.txt`, corpus files, schema graph and map) and `runtimePluginPageHandles`. |
| `page-handlers.js` | `serveCompanion` (a direct `.md` request) and `negotiateHtml` (content negotiation and semantic enrichment for every other page). |
| `html-response.js` | Page eligibility (`isMarkdownEligible`, `isSemanticEligible`), HTML and Markdown response headers, `forwardSourceResponse` and `redactAeoHeadMarkers`. |
| `html-fetcher.js` | `htmlFetcher`: loads one page's HTML through an in-process rewrite, for a companion, a corpus or a probe, and falls back to the development loopback through its generated loader. |
| `fresh-state.js` | Every use of Astro's private request state: the disposable per-page state for anonymous corpus renders (with a fresh session and cache), the Astro 6.0 to 6.2 pipeline symbol, and the locals snapshot that restores a direct rewrite. |
| `internal-state.js` | Request-scoped state the middleware modules share: the in-process rewrite registry, the collection flag scope, development loopback paths, internal header names and pathname encoding. |
| `response-isolation.js` | Isolates internal rewrite responses: strips private headers, buffers lazy bodies while collecting, keeps marker-bearing corpus sources out of shared caches, restores request state once. |
| `rewrite-diagnostics.js` | The request-local failure sink for in-process rewrites (corpus completeness uses it in every mode) and the once-per-process terminal warnings that name the failure in `astro dev`. |
| `dev-loopback.js` | Development-only transport: re-requests one page over the development server's own address after an in-process rewrite threw. |
| `dynamic-routes.js` | `discoverRuntimeDynamicPaths`: in development only, evaluates `getStaticPaths()` of dynamic page routes through lazy loaders so an aggregate corpus can include their paths. |
| `owned-artifacts.js` | `isOwnedArtifactPath`: whether a pathname is an artifact path Astro-AEO serves under the current configuration. |
| `fallback.js` | The endpoint behind the injected fallback routes (`src/engine/integration/fallback-routes.js`): `404` with `no-store`. Reaching it means the middleware declined. |
| `runtime-config.js` | Imports the generated `astro-aeo:runtime-config` module and re-exports its values with types: `RUNTIME`, the catalog, renderer, plugin and tokenizer loaders, and the dynamic-route and loopback sources. |
| `serve.js` | The public surface of `serve/` and the shared typedefs (`Runtime`, `HtmlLoad`, the loader types). Importers and their test mocks use this module. |
| `serve/site.js` | Base, origin, locale-snapshot and path helpers. |
| `serve/standalone.js` | `artifactFor` (which artifact a path names) and `renderStandaloneArtifact` (robots and the domain profile, from configuration). |
| `serve/catalogs.js` | Runtime catalog listing, `revalidate` windows and merging. Owns the listing caches and exposes `pendingRuntimeCatalogRefresh`. |
| `serve/inventory.js` | `buildRuntimePageInventory`: the one request-time page inventory for corpora and plugin page handles, bounded by `corpus.runtime.maxPages`. |
| `serve/page.js` | One request-time page: `pageFromHtml`, its plugin hooks, and `enrichRuntimePageGraph` through the internal semantic plugin. |
| `serve/markdown.js` | `serveMarkdown`: the body of one direct `.md` companion. |
| `serve/corpus.js` | Live corpora: `llms.txt`, `llms-full.txt`, other corpus files and the schema corpus, rendered page by page. |
| `serve/errors.js` | The request-time error classes, defined once each because callers use `instanceof`. |
| `build/virtual-plugin.js` | `aeoRuntimeConfigPlugin`: the Vite plugin that generates `astro-aeo:runtime-config`, `astro-aeo:dynamic-routes` and `astro-aeo:dev-loopback`. Build time. |
| `build/serialize.js` | `runtimeConfigProjection` (the configuration the runtime may see), `findNonSerializable`, `nonSerializableWarning` and `toSource`. Build time. |

Everything outside `build/` runs at request time. `onRequest` also runs during the build's
prerender pass, where it only turns on collection and buffers the page.

### Allowed imports

`serving` may import `corpus`, `discovery`, `extract`, `markdown`, `output`, `page`, `plugins`,
`renderers`, `semantic` and `shared`. It is imported by `analytics` and `integration`. The folder
is mixed. Its root files, `serve/` and `src/entries/middleware.js` are edge-safe: they are built
into the user's server or edge function, so they may not import `node:` modules or any Node-zone
file, and their bare imports must come from `BARE_ALLOW` (rule R3). `build/` is in the Node zone and
runs inside Vite during `astro dev` and `astro build`. Enforced by `testing/checks/architecture.test.js`
(rules and allow table in [`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

Request handling:

- The entry stays the bare specifier `astro-aeo/middleware`, registered with `order: 'pre'` in
  `src/engine/integration/hooks/config-setup.js`, and Vite resolves it. `addMiddleware` itself must
  not introduce an adapter requirement. When analytics is enabled,
  `src/request/analytics/build/analytics-plugin.js` resolves the same specifier to its generated
  wrapper.
- Astro blanks request headers and query strings for prerendered routes. Content negotiation is
  therefore on-demand only (`requestHeadersAvailable` is false on a prerendered route, and blank
  headers are never read). Direct `.md` requests are handled separately and work on static
  projects.
- A direct `.md` request rewrites into the underlying project route, so application middleware and
  authentication apply as they do to HTML. Preserve the project's status, redirects, cookies and
  relevant representation headers, and never fall through after a direct rewrite.
- When the build owns the corpus, the middleware declines the inventory-derived artifacts
  (`llms.txt`, `llms-full.txt`, the corpus paths, and the schema graph and map) instead of
  shadowing the emitted bytes with a shorter live render. It declines only when a dynamic page
  route exists (`buildOwnsInventoryArtifact`), because otherwise both answers agree and declining
  would only cost a working response. `robots.txt` and the domain profile are never declined.

Live corpora:

- Live corpora render known pages serially through trusted in-process rewrites with caller
  credentials removed. They are anonymous fan-out requests, bounded by `corpus.runtime.maxPages`
  (`503` past the limit), and need Astro 6.3 or newer for disposable per-page request state. On
  Astro 6.0 to 6.2 they fail closed with `503`; build corpora and direct authenticated `.md`
  requests stay supported there.
- Every use of Astro's private request state stays in `fresh-state.js`. Its probe sees only the
  state's shape, so it must not assert which Astro version is running.
- The shared inventory (`serve/inventory.js`) merges concrete paths, automatically discovered
  development paths, then catalog overlays. Dynamic discovery is aggregate-corpus-only, never
  cached between development requests, and discards `getStaticPaths()` props immediately.
- Outside development a server lists each catalog once per process, unless the catalog sets
  `revalidate`. `runtimeCatalogPagesFor` then keeps one listing per loader, shares a listing in
  flight, and re-merges (and re-warns) only when a listing changed. A revalidating catalog whose
  first listing fails retries on its next use; one whose refresh fails keeps its last listing and
  retries after another window. Refreshing a listing that once succeeded never blocks a request:
  the last inventory is served until the fresh one merges. The middleware hands
  `pendingRuntimeCatalogRefresh` to `locals.cfContext.waitUntil`, because workerd cancels a
  finished request's leftover work and the refresh would never settle. Keep the one-entry,
  last-origin cache for catalogs without `revalidate`.
- Expected corpus failures (the page limit, an incomplete collection, an invalid plan or site
  graph, failed dynamic-route discovery) answer a short plain-text no-store `500` or `503` that
  names no page content. Any other error is rethrown, for the text and the schema corpora alike,
  so Astro logs it and renders the project's error page (the error overlay in `astro dev`).
  `serveSchemaCorpus` turns an invalid site graph into `RuntimeSchemaCorpusError` through
  `isSchemaGraphError`, because `serving` may not import `schema`.

The generated modules:

- `build/virtual-plugin.js` transports the runtime snapshot because middleware cannot close over
  integration state. It creates lazy catalog and development dynamic-route loaders plus a `?raw`
  registry that carries standalone Markdown source into server builds after stripping only
  leading frontmatter. Startup discovery uses the public route snapshot; experimental hot discovery
  uses Astro's private route module (`virtual:astro:routes`) and must never enter production or
  adapter builds.
- Runtime configuration must remain serializable. Function options apply during builds but cannot
  cross the virtual-module boundary: `runtimeConfigProjection` drops plugins, analytics, inline
  renderer functions and sitemap options, and `findNonSerializable` with `nonSerializableWarning`
  keep the remaining losses explicit.
- Development dynamic-route records carry only route mechanics and lazy module imports. Never
  serialize route props, content bodies, exception details, environment values or secrets.
  `getStaticPaths()` evaluation must remain deterministic, path-safe, and isolated from ordinary
  HTML, direct `.md`, robots and domain-profile requests.
- Unit tests replace `runtime-config.js` with `vi.mock`, because `astro-aeo:runtime-config` exists
  only inside Vite.

The development rewrite fallback:

- Astro's `findRouteToRewrite` commits to the first route whose pattern matches and can only
  reject a wrong candidate through `route.distURL`, which a build populates and a development
  server does not. Overlapping dynamic route patterns therefore break in-process rewrites in
  `astro dev`. `dev-loopback.js` re-requests the affected page from the address Astro reported at
  `astro:server:start`, and `rewrite-diagnostics.js` names the failure when that is unavailable.
  The same loopback answers the rewrite Astro forbids from an on-demand route to a prerendered page
  (`isForbiddenPrerenderedRewriteError`).
- The loopback destination is never taken from the Host header or any other caller input.
- `dev-loopback.js` has no static importer (rule R5). It is reached only through the
  `astro-aeo:dev-loopback` module, which `build/virtual-plugin.js` references only in development
  (`DEV_LOOPBACK_SOURCE` is `null` everywhere else). `adapter-build.adapters.test.js` asserts that its
  sentinels and the dynamic-route loader's are absent from every adapter build.
- `rewrite-diagnostics.js` is imported only by `artifact-handlers.js`, `html-fetcher.js`,
  `page-handlers.js` and `request-facts.js` (rule R5). It does ship in production builds: its
  failure sink feeds aggregate completeness checks there, while its terminal warnings fire only
  when the command is `dev`.
- No static edge provider closure may reach `dev-loopback.js`, `rewrite-diagnostics.js` or any
  `middleware.js` (rule R4).

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `middleware-*.test.js` (14 files) | `unit` | The middleware with a mocked runtime: build collection and branches, build-owned corpora, catalog refresh, corpus authentication, completeness, failures and limits, dynamic routes, head enrichment, runtime plugins, project route ownership, redirects, the schema corpus, and the `404` for a public RAG file with no record and for a manifest with no eligible page. |
| `serve.test.js` | `unit` | The `serve/` modules: standalone artifacts, renderers, breadcrumbs, plugin page lifecycle, corpus limits, completeness, manifest, locales, schema corpus, `serveMarkdown` and the page inventory. |
| `dynamic-routes.test.js`, `owned-artifacts.test.js`, `rewrite-diagnostics.test.js`, `fallback.test.js` | `unit` | The module of the same name. |
| `build/serialize.test.js`, `build/virtual-plugin.test.js` | `unit` | `toSource`, `findNonSerializable` and the generated virtual modules. |
| `middleware.ssr.test.js` | `ssr` | On-demand `.md` companions and the source marker on `fixtures/sites/ssr-node`, with `testing/contracts/tab-panels.js`. |
| `middleware-mixed.ssr.test.js` | `ssr` | Mixed prerendered and on-demand output on `fixtures/sites/ssr-mixed`. |
| `static-adapter-corpus.ssr.test.js` | `ssr` | Static output with an adapter on `fixtures/sites/static-adapter`. |
| `middleware.dev.test.js` | `dev` | `astro dev` endpoints and parity with the build on `fixtures/sites/demo`, with `testing/contracts/tab-panels.js`. |
| `dynamic-routes.dev.test.js`, `fallback-routes.dev.test.js`, `rewrite-fallback.dev.test.js` | `dev` | Development dynamic-route discovery, artifacts behind a redirect-owned `/404`, and the rewrite fallback for overlapping dynamic routes. Each writes its own temporary project under `.astro/` in the package root. |
| `adapter-build.adapters.test.js` | `adapters-build` | Builds the Node, Cloudflare, Deno, Vercel, Netlify and static Cloudflare fixtures: no development sentinels, and the provider artifacts. |
| `adapter-runtime.adapters.test.js` | `adapters-runtime` | The request contract on Node, workerd, Deno and Bun. |
| `static-cloudflare.adapters.test.js` | `adapters-runtime` | A static build with the Cloudflare adapter in workerd, when `cloudflare` is among the selected runtimes. |

Release gates build Node, Cloudflare, Deno, Vercel, and Netlify fixtures. The full request
contract runs locally for Node, Cloudflare in workerd, Deno, and Bun (serving the Node adapter's
standalone build, since Astro has no official Bun adapter). The emitted Vercel and Netlify
handlers run in process against a smaller set: `.md` `GET`, `HEAD` and `304`, the runtime
artifacts, `robots.txt` passthrough, and the Markdown `404` for an unknown `.md`. Separate
assertions verify that Vercel routes runtime artifacts to `_render` before its catch-all 404 fallback
and that Netlify does not short-circuit `.md` through custom-404 content in the build output.

The Accept table is `ACCEPT_CONTRACT` in `src/base/shared/http/accept-contract.js`. The middleware's
negotiation (`src/base/shared/http/negotiate.test.js`) and the static edge handlers are tested
against it, importing it directly.

```bash
pnpm test src/request/serving
pnpm run test:ssr src/request/serving
pnpm run test:dev src/request/serving
pnpm run test:adapters
```
