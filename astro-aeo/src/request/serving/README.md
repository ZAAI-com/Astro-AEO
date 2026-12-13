# Serving: .md companions and content negotiation

## Serving .md companions

On a project with an adapter, `.md` requests are served by Astro-AEO's own middleware,
which sets the content type itself and re-enters your routing, so your own middleware
and its authentication apply to a `.md` request exactly as they do to the HTML.

Configuring an adapter authorizes Astro-AEO to inject on-demand fallback routes for catch-all
`.md` requests and every enabled runtime artifact. This can turn an otherwise static adapter
build into server or hybrid output. That promotion does not move the corpus: `llms.txt` and
`llms-full.txt` are still emitted at build time unless one of your own page routes renders on
demand. The endpoints return `404` when pre-middleware declines and
exist so provider routing reaches that middleware before a custom-404 fallback. Literal project
`.md` routes retain ownership unless their exact served pathname is listed in
`artifacts.replace`.

`astro dev` receives the same routes, adapter or not, when the project routes its own `/404` to a
redirect (`redirects: { '/404/': '/error/' }`). Astro resolves a redirect route in its routing
layer, before middleware runs, so such a project would otherwise answer `llms.txt`, `robots.txt`,
`/.well-known/domain-profile.json`, and every `.md` companion with that redirect instead of letting
Astro-AEO respond. Two consequences apply to those development servers only: an unclaimed `.md`
path returns a bodyless `404` rather than reaching the 404 route, and companions of prerendered
pages are rendered through a loopback request to the development server, which the terminal log
shows. Any other `/404`, including none at all, dispatches middleware on its own, so nothing is
injected and nothing changes. Build output is never affected: a build without an adapter still
injects nothing.

One combination stays out of reach on Astro 6 and older: a project that sets
`trailingSlash: 'always'` and redirects its own `/404`. Those Astro versions derive a dynamic
route's trailing-slash pattern from the project configuration alone, so the injected `.md`
catch-all matches `/about.md/` but not `/about.md`, and the redirect answers the slashless
spelling. The exact artifact paths (`llms.txt`, `llms-full.txt`, `robots.txt`,
`/.well-known/domain-profile.json`, `/llms/manifest.json`) are unaffected on every supported
Astro, because a static endpoint path carrying a file extension is already exempt. Astro 7 extends
that exemption to dynamic endpoint patterns, so companions work there too.

Release gates build Node, Cloudflare, Deno, Vercel, and Netlify fixtures. The full request
contract runs locally for Node, Cloudflare in workerd, Deno, and Bun (serving the Node adapter's
standalone build, since Astro has no official Bun adapter). The emitted Vercel and Netlify
handlers run in process against a smaller set: `.md` `GET`, `HEAD` and `304`, the runtime
artifacts, `robots.txt` passthrough, and the Markdown `404` for an unknown `.md`. Separate
assertions verify that Vercel routes runtime artifacts to `_render` before its catch-all 404 fallback
and that Netlify does not short-circuit `.md` through custom-404 content in the build output.

The stock `@astrojs/cloudflare()` adapter needs no extra wiring. If you replace its worker
entrypoint with a hand-written `astro/fetch` handler, wrap the app response in
`finalize(state, response)` from `@astrojs/cloudflare/fetch` (Astro 7.3 and newer). Without it
cookies set during the request, including the ones Astro-AEO merges when it rewrites a direct
`.md` request into your route, may never reach the client. The `@astrojs/cloudflare/hono`
middleware applies those headers already.

Origin-scoped runtime artifacts (`llms.txt`, `llms-full.txt`, the corpus paths, and
`/.well-known/domain-profile.json`) are served only when the request origin matches the configured
`site` or one of the configured i18n domains. `astro dev` and `astro preview` additionally accept
their loopback origin; a deployed server does not, so a spoofed `Host: localhost` cannot claim the
configured site. On Astro 6, and again from Astro 7.4, the Node adapter rewrites the request host to
`localhost` unless the domain is allowed, so those projects need Astro's own host trust for the
artifacts to be reachable:

```js
export default defineConfig({
  site: 'https://example.com',
  security: { allowedDomains: [{ hostname: 'example.com' }] },
});
```

List every i18n domain too. A Node build whose corpus is served at request time warns and names
each missing hostname. Astro 7.0 through 7.3 keep the request `Host` header without the setting.
Allowed domains also let Astro trust matching `X-Forwarded-Host` values, so list only hosts your
proxy actually serves.

On static hosting the companions are plain files, and many hosts serve unknown
extensions as `text/plain`, `application/octet-stream`, or a download. To keep answer
engines consuming them as Markdown, set `Content-Type: text/markdown; charset=utf-8`
for `*.md`:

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

## Content negotiation

`markdown.negotiation` lets a client ask for Markdown at a page's own URL instead of
its `.md` path. `'response'` returns Markdown at the original URL; `'redirect'` sends
a 303 to the `.md` URL. Default is `'off'`.

Markdown has to be asked for explicitly and outrank HTML strictly. A wildcard
(`*/*`), a tie, a missing header, and a malformed one all resolve to HTML, so
browsers, curl, and crawlers that send `*/*` are unaffected. Media parameters must
match the emitted `text/markdown; charset=utf-8` representation. The legacy
`text/x-markdown` type is distinct and does not opt a client into `text/markdown`.

Negotiated responses inherit the page's cache policy unless `markdown.cacheControl`
explicitly overrides it. The override also applies to generated direct companions and
known static companions served through the edge helpers; application HTML, redirects and
unlisted assets keep their own policy. It replaces the policy of successful (`2xx`) and
`304` responses only: Markdown rendered from an error page keeps that page's policy. Omission preserves inherited behavior. Vercel's
helper performs an anonymous, bounded companion HEAD before a rewrite or negotiation
redirect and falls back to HTML if the asset is missing or unavailable. These helpers
are tested locally, not as deployed-provider verification.

Negotiated responses merge `Vary: Accept`, use a
full SHA-256 ETag, and support `HEAD` and `If-None-Match`. A `304` avoids response
bytes but currently still calculates the Markdown representation. A source `304` is
re-evaluated with a sanitized GET only when Markdown is strictly preferred; otherwise
it passes through unchanged. Redirects, API responses, negotiated error pages, and
`204`/`205` responses retain the application's original behavior.
Astro 7.3's `memoryCache()` skips caching a response that carries `Vary: Cookie` or
`Vary: *`. Negotiated responses vary on `Accept`, so they stay cacheable; a drop in
hit rate comes from cookie-varying responses your own site emits, not from
content negotiation.
An explicit `.md` request may convert an HTML error body while preserving its status.
Encoded and partial (`206`) HTML responses are not transformed.

**This applies to on-demand routes only.** Astro does not expose request headers to
a prerendered route, deliberately: those pages become static files, so honouring a
request header would work in `astro dev` and then silently stop working once
deployed. A project with no adapter prerenders everything and cannot negotiate
anywhere, and Astro-AEO warns if you configure it there. The `.md` companions are
unaffected and work on any hosting. A fully static site can still negotiate in its host's
edge layer: see [Static edge negotiation](../edge/README.md).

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

The Accept table is `ACCEPT_CONTRACT` in `src/base/shared/http/accept-contract.js`. The middleware's
negotiation (`src/base/shared/http/negotiate.test.js`) and the static edge handlers are tested
against it, importing it directly.

```bash
pnpm test src/request/serving
pnpm run test:ssr src/request/serving
pnpm run test:dev src/request/serving
pnpm run test:adapters
```
