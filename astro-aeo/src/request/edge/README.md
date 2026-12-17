# Static edge negotiation on Cloudflare, Netlify and Vercel

A site with no adapter is only files, so Astro cannot negotiate for it. To negotiate is to answer a request that asks for `text/markdown` at a page's own URL with the page's companion (the Markdown copy of the page, at the page's URL with `.md`) instead of its HTML. On Cloudflare, Netlify, and Vercel the host's edge layer can do that.

This is opt-in and has two halves: a plugin that makes the build emit a manifest (a list of your pages and their companions), and a small handler you deploy. Read this page when your site is static. A site with an adapter needs none of it, because there the Astro middleware negotiates: see [content negotiation](../serving/README.md#content-negotiation).

## Example

Add the plugin of your host and turn negotiation on:

```js
// astro.config.mjs
import aeo from 'astro-aeo';
import { cloudflareEdge } from 'astro-aeo/edge/cloudflare'; // or netlifyEdge, vercelEdge

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [aeo({ markdown: { negotiation: 'response' }, plugins: [cloudflareEdge()] })],
});
```

Then deploy the handler of the same host:

```js
// Cloudflare Pages: functions/_middleware.js
import { createCloudflareHandler } from 'astro-aeo/edge/cloudflare';
export const onRequest = createCloudflareHandler().onRequest;
// A Worker with a static assets binding instead: export default { fetch: createCloudflareHandler().fetch };
```

```js
// Netlify: netlify/edge-functions/aeo.js
import { createNetlifyHandler } from 'astro-aeo/edge/netlify';
export default createNetlifyHandler();
export const config = { path: '/*' };
```

```js
// Vercel: middleware.js (Routing Middleware). The platform helpers are yours to install.
import { next, rewrite } from '@vercel/functions';
import { createVercelHandler } from 'astro-aeo/edge/vercel';
export default createVercelHandler({ next, rewrite });
```

Pass `{ base: '/docs' }` to a handler when the site sets Astro's `base`.

The build writes the manifest at `/.well-known/astro-aeo-edge-v1.json`. The [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog), built with `cloudflareEdge()` and `negotiation: 'response'`, produces:

```json
{"version":1,"provider":"cloudflare","mode":"response","base":"/","routes":[{"html":"/","markdown":"/index.md"},{"html":"/blog/first-post/","markdown":"/blog/first-post.md"}]}
```

- `routes` is sorted and lists only the companions the build really emitted. A companion that a project route or a `public/` file displaced is never advertised.
- `mode` is your `markdown.negotiation`.
- A `cacheControl` field is added when you set `markdown.cacheControl`.

## Check it works

After a build, `astro-aeo doctor` tells you whether the manifest and the handler file are both in place:

```bash
npx astro-aeo doctor
```

```text
  ?? negotiation    unverified   cloudflare edge handler and a manifest of 2 route(s) are in place
                                 local configuration only; pass --url to verify the deployment
```

(Shortened to the check this page is about.)

The Cloudflare handler is tested in real workerd and all three against the shared contract locally. None of them has been verified on a deployed provider yet, so treat a first deployment as your own check: `curl -H 'Accept: text/markdown' https://yoursite.com/` should answer `text/markdown`.

## Options

Two integration options matter here (see the [configuration reference](../../engine/config/README.md)):

| Option | Default | What it changes |
|---|---|---|
| `markdown.negotiation` | `'off'` | `'response'` makes a handler answer with the companion, `'redirect'` with a `303` to the `.md` URL. The plugin needs one of the two |
| `markdown.cacheControl` | not set | A `Cache-Control` value the handlers set on the companions the manifest lists |

Each handler takes its own options:

| Option | Default | What it changes |
|---|---|---|
| `base` | not set | The Astro `base`, when the site is not served from the root |
| `analytics` | not set | An observer that records requests. Nothing installs it for you: see [Request analytics](../analytics/README.md) |
| `assetsBinding` (Cloudflare) | `'ASSETS'` | The name of the static assets binding the handler reads files through |
| `next`, `rewrite` (Vercel) | required | The helpers from `@vercel/functions` |
| `waitUntil` (Vercel) | not set | Vercel's `waitUntil`, so the delivery of an analytics event can finish after the response |
| `fetch` (Vercel) | the global `fetch` | The `fetch` the handler uses to read the manifest and to check a companion |

## How does a handler answer a request?

The handlers follow the Astro middleware's rules exactly, and one shared contract table tests both:

- `GET` and `HEAD` only.
- Exact manifest routes only (with or without a trailing slash).
- Markdown only when the `Accept` header ranks it strictly above HTML. The rules are the middleware's: see [content negotiation](../serving/README.md#content-negotiation).
- `303` with the query preserved in `'redirect'` mode.
- `Vary: Accept` on every listed route, whether the answer is the HTML or the Markdown.

A handler answers with the unmodified HTML response when the manifest is missing, malformed, or from a future version. How it serves a companion depends on the host:

- **Cloudflare and Netlify.** The handler serves the companion itself as `text/markdown; charset=utf-8` with the asset's `ETag` and cache policy, `304` for a matching `If-None-Match`, and no body for `HEAD`. It also falls back to the HTML when a stale manifest lists a companion that is gone.
- **Vercel.** Vercel middleware cannot read a response, so there the handler rewrites to the companion and the platform serves it. Before it rewrites or redirects, it checks the companion with an anonymous `HEAD` request (no caller credentials, a two-second timeout). When that does not answer `200`, as for a companion that a stale manifest lists but that is gone, the negotiated request falls back to the HTML with `Vary: Accept`.

## When the build rejects the plugin

The plugin is rejected with an error in three cases:

- The project configures an adapter. The Astro middleware already negotiates there.
- A page renders on demand (the server renders it per request).
- `markdown.negotiation` is `'off'`.

Without the plugin nothing changes: no manifest is written and no output byte differs.

<!-- generated:numbers -->

## Numbers and proof

- **Hosts:** 3 (Cloudflare, Netlify and Vercel), each with its own handler.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `src/entries/edge.js` | Entry for `astro-aeo/edge`: re-exports the provider-neutral pieces of `runtime/handler.js` (`EDGE_MANIFEST_PATHNAME`, `readEdgeManifest`, `decideEdgeRepresentation`, `createEdgeNegotiator`, `withVaryAccept`). Declarations in `src/entries/edge.d.ts`. |
| `src/entries/edge.d.ts` | Declarations for `astro-aeo/edge`, including `StaticEdgeManifestV1` and `EdgeHandlerOptions`. |
| `cloudflare.js`, `netlify.js`, `vercel.js` | The three provider entries (`astro-aeo/edge/<provider>`): each exports its plugin factory (`cloudflareEdge`, `netlifyEdge`, `vercelEdge`) and re-exports its handler. Edge-safe. |
| `cloudflare.d.ts`, `netlify.d.ts`, `vercel.d.ts` | Hand-written declarations for the three provider entries. |
| `plugin.js` | `createEdgePlugin` (a plugin with no hooks, marked by its `astroAeoEdge` field) and `edgeProviderOf`, which finds at most one such plugin in the configured list. Edge-safe. |
| `runtime/handler.js` | The one decision function: `readEdgeManifest`, `decideEdgeRepresentation`, `createEdgeNegotiator`, `withVaryAccept` and `isEdgeSubrequest`. Edge-safe. |
| `runtime/cloudflare-handler.js` | `createCloudflareHandler`: Pages Functions middleware (`onRequest`) and Worker (`fetch`) adapters that read assets through the static assets binding. Edge-safe. |
| `runtime/netlify-handler.js` | `createNetlifyHandler`: an Edge Function that reads assets with `context.next(request)`. Edge-safe. |
| `runtime/vercel-handler.js` | `createVercelHandler`: Routing Middleware that answers with the injected `next` and `rewrite` helpers, because it cannot read the origin response. Edge-safe. |
| `runtime/observation.js` | `observeEdge`: passes a response to an injected analytics observer, if any. Edge-safe. |
| `build/edge-manifest.js` | `serializeEdgeManifest`: the manifest body, listing only companions the build really emitted, sorted. Build time. |

### Allowed imports

`edge` may import only `output` and `shared`. It is imported by `integration` (the plugin and
the manifest) and `doctor` (which reads the manifest with `readEdgeManifest`). The folder is mixed. Everything outside
`build/` is edge-safe: it is built into the host's edge runtime, so it may not import `node:`
modules or any Node-zone file. `build/` is in the Node zone. Analytics observers are referenced by
type only, so a provider's build output never contains analytics code. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- Static edge negotiation is for sites with no adapter. `runtime/handler.js` is the one decision
  function, and the three provider handlers only adapt a host to it.
- Each provider entry's import closure is pinned (rule R4): it must contain `runtime/handler.js`,
  have fewer than 12 files (each costs cold-start time), stay within `edge`, `output` and `shared`,
  and never reach a Node-zone file, `dev-loopback.js`, `rewrite-diagnostics.js` or any
  `middleware.js`. Today each closure has 9 files.
- The edge plugin registers no hook. `src/engine/integration/hooks/config-setup.js` finds it with
  `edgeProviderOf` and rejects it when the project's raw `astroConfig.adapter` is set (never
  `serverOutput`, which Astro-AEO's own fallback routes turn on for any adapter) or when
  `markdown.negotiation` is `'off'`. `src/engine/integration/hooks/routes-resolved.js` rejects it
  when a page renders on demand (`hasOnDemandProjectPage`).
- `src/engine/integration/build-done.js` writes the manifest as the core artifact `edgeManifest`.
  Its body comes from a `produce` callback that the deferred writer runs after ownership resolution
  and before anything hashes it, so a displaced companion is never listed. `produce` is a core-only
  facility: plugin envelopes keep a string body.
- The handlers fail closed to the unmodified HTML response for a missing, malformed or
  future-version manifest. Only a valid manifest is cached, so a deploy that fixes a bad one takes
  effect.
- A handler never inspects a manifest for its own subrequests (the manifest and `.md` paths,
  `isEdgeSubrequest`), which would otherwise recurse on hosts where an asset fetch passes back
  through the edge layer. The Vercel handler's own subrequests carry only a reserved internal
  User-Agent, never the visitor's headers.
- Provider subpaths declare only the runtime exports they actually provide.
- `src/base/shared/http/accept-contract.js` is the single Accept table for the middleware, these
  handlers and the workerd suite, which import it directly.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `runtime/handler.test.js` | `unit` | The shared negotiator and all three provider handlers against `ACCEPT_CONTRACT`. |
| `runtime/observation.test.js` | `unit` | Injected observers: provider lifetimes, failing observers never changing HTTP, Vercel subrequests excluded. |
| `edge.e2e.test.js` | `unit` | Runs `astro build` on `fixtures/sites/edge-static` and checks the emitted manifest. |
| `cloudflare-workerd.edge.test.js` | `edge` | The Cloudflare handler in real workerd (through Wrangler) in front of the same fixture's build, against the Accept table. |
| `testing/checks/architecture.test.js` | `unit` | The provider closures (rule R4). |

```bash
pnpm test src/request/edge testing/checks/architecture.test.js
pnpm run test:edge
```
