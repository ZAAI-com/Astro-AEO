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
and that Netlify does not short-circuit `.md` through bundled custom-404 content.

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
