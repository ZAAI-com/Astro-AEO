# Request analytics

Analytics tells you which crawlers and AI agents ask your site for what. It records one small event per request for a page, a companion (the Markdown copy of a page, at the page's URL with `.md`) or a file such as `llms.txt`: the path, the status, and the crawler that the `User-Agent` header claims to be. It collects nothing that identifies a visitor and installs no browser script.

Analytics is off by default. Read this page to turn it on, to choose where the events go, or to observe a static site.

## Example

```js
// astro.config.mjs
aeo({ analytics: { enabled: true } });
```

With that, a server prints one line per recorded request. The [ssr example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/ssr) (the Node adapter, every page rendered on demand) printed these lines for a `.md` request, a page request that claims to be GPTBot, a request for `llms.txt` that claims to be ClaudeBot, and a request for Markdown at a page it does not list:

```text
astro-aeo:analytics-v1 {"version":1,"type":"request","timestamp":"2026-12-16T09:47:00.000Z","registryVersion":"2","method":"GET","status":200,"path":"/items/widget.md","pathKind":"artifact","crawler":{"identity":"unknown","classification":"unclassified"},"representation":"markdown","cache":"unknown","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
astro-aeo:analytics-v1 {"version":1,"type":"request","timestamp":"2026-12-16T09:47:00.000Z","registryVersion":"2","method":"GET","status":200,"path":"/items/widget","pathKind":"inventory","crawler":{"identity":"GPTBot","classification":"claimed"},"representation":"html","cache":"unknown","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
astro-aeo:analytics-v1 {"version":1,"type":"request","timestamp":"2026-12-16T09:47:00.000Z","registryVersion":"2","method":"GET","status":200,"path":"/llms.txt","pathKind":"artifact","crawler":{"identity":"ClaudeBot","classification":"claimed"},"representation":"artifact","cache":"unknown","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
astro-aeo:analytics-v1 {"version":1,"type":"request","timestamp":"2026-12-16T09:47:00.000Z","registryVersion":"2","method":"GET","status":200,"path":"/items/[slug]","pathKind":"pattern","crawler":{"identity":"unknown","classification":"unclassified"},"representation":"markdown","cache":"unknown","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
```

The last request asked for `/items/other/`, and the event holds the route pattern instead. Two requests from an ordinary browser, one of them with a query string, printed nothing: the default scope records agents only.

## Check it works

Build, start the server (here the Node adapter's standalone server), and send one request with a crawler's `User-Agent`:

```bash
astro build
node dist/server/entry.mjs
curl -s -o /dev/null -A 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)' http://localhost:4321/items/widget/
```

The terminal of the server prints a line that starts with `astro-aeo:analytics-v1 `. Development always uses the console, including when another adapter is configured.

To turn the events into a traffic report, see [Reports](../../commands/reports/README.md).

## Options

All of these sit under `analytics` in the integration's options (see the [configuration reference](../../engine/config/README.md)).

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `false` | Turns analytics on |
| `scope` | `'agents'` | `'agents'` records requests for Astro-AEO's files, Markdown responses, and HTML requests from claimed crawlers. `'all'` explicitly includes ordinary traffic |
| `sampleRate` | `1` | The share of matching requests to record, from `0` to `1` |
| `adapter` | `{ type: 'console' }` | Where the events go: `console`, `jsonl`, `webhook`, `opentelemetry` or `module` (see [How do I choose where the events go?](#how-do-i-choose-where-the-events-go)) |
| `strict` | `false` | Makes a delivery problem an error: a failed check of the adapter rejects the configuration, and a failed delivery is logged as an error instead of a warning |
| `privacy` | `{ ip: 'omit', query: 'omit', referrer: 'omit' }` | Each key accepts only `'omit'` |

## What does an event hold, and what is never collected?

An event is an `AnalyticsEventV1` (exported from `astro-aeo/analytics`, with the JSON schema `astro-aeo/analytics-event.schema.json`):

| Field | What it holds |
|---|---|
| `timestamp` | The time in UTC, rounded down to the minute |
| `registryVersion` | The version of the crawler list used to classify the request |
| `method`, `status` | `GET` or `HEAD`, and the response status |
| `path`, `pathKind` | A known page (`inventory`), one of Astro-AEO's files (`artifact`), a route pattern such as `/items/[slug]` (`pattern`), or `(unlisted)` (`unlisted`) |
| `crawler` | `{ identity, classification }`: the crawler the `User-Agent` names and `claimed`, or `unknown` and `unclassified` |
| `representation` | What was served: `html`, `markdown`, `artifact`, `redirect` or `other` |
| `cache` | `not-modified` for an HTTP `304`, otherwise `unknown` |
| `surface` | Where the request was observed: `development`, `preview`, `node`, `deno`, `astro`, `cloudflare`, `netlify` or `vercel` |
| `sampleRate`, `scope` | The configured values |
| `coverage` | Always `observable-only` |

The rules behind those fields:

- **Only public requests.** Only public `GET` and `HEAD` requests inside the site's `base` are observed. Requests that Astro-AEO makes itself are excluded: collection during a build, prerendering, the anonymous renders that build a corpus (the `llms.txt` family of files) on request, and the development loopback.
- **A crawler name is a claim.** `User-Agent` classifications are **claims, not verified identities**. They come from a versioned crawler registry (see [Crawler identity](../../discovery/README.md)).
- **Paths are bounded.** Known paths take priority over declared route patterns, then `(unlisted)`. Route parameter values and arbitrary requested paths are never logged.
- **No visitor data.** IP, query, referrer, cookies, authorization, raw request headers and response bodies are not collected. `User-Agent` is the only request header read.
- **No guessed cache results.** Cache outcomes are `not-modified` for HTTP `304` or `unknown`, never an inferred provider hit or miss.
- **Coarse time, honest rates.** Events use minute-rounded UTC and carry the configured inclusion rate.

## Which requests can analytics see?

Analytics sees only the requests that pass through code Astro-AEO runs. Such a place is called a surface, and there are two kinds:

- **The Astro middleware**, on a site with at least one page or endpoint that renders on demand (the server renders it per request). Enabling analytics is all it takes.
- **A static edge handler** that you hand an observer: see [How do I observe a static site?](#how-do-i-observe-a-static-site)

What follows from that:

- **Prerendered pages are invisible to the middleware.** Prerendered HTML served directly by an asset layer does not pass through Astro middleware.
- **A site with no surface is rejected.** Analytics with no observable on-demand route and no declared edge surface stops the build:

  ```text
  astro-aeo: enabled analytics requires an observable on-demand route middleware or an explicitly declared static edge surface. Integration configuration does not install deployment handlers.
  ```

- **This is not a host log.** Observers report only traffic reaching their declared surface, not whole-host logs or verified visitors.
- **Off means absent.** Disabled and omitted analytics have identical analytics-free server builds. No browser script is installed.

## How do I choose where the events go?

Set `analytics.adapter`:

```js
aeo({ analytics: { enabled: true, scope: 'agents', sampleRate: 1,
  adapter: { type: 'console' }, strict: false } })
```

| Adapter | Configuration and constraints |
| --- | --- |
| `console` | Default; marked one-event JSON lines. Console events start with `astro-aeo:analytics-v1 `. |
| `jsonl` | Node adapter, Node-based development or preview only (not workerd/Deno); default `.astro/aeo-analytics/events-v1.jsonl`, mode `0600`, serialized appends, no symlinks or paths escaping the project. The path is split into folders on the platform's separators only (`/` on macOS and Linux, `/` and `\` on Windows). |
| `webhook` | `{ type: 'webhook', url: 'https://events.example.test', headers: { Authorization: { env: 'EVENT_TOKEN', prefix: 'Bearer ' } } }`; secrets resolved at request time, one-event envelopes, redirects rejected, two-second timeout. The sink always sends `content-type: application/json`: a configured `content-type` header (any letter case) is never resolved or sent, and the configuration warns that it is ignored. |
| `opentelemetry` | An HTTPS `endpoint` for OTLP/HTTP JSON, or separately installed optional `@opentelemetry/api` peer. Counters have bounded attributes, never path attributes. Edge helpers can inject a meter-backed sink. |
| `module` | `{ type: 'module', module: './analytics.mjs', options: { ... } }`; strict JSON options and a default export `{ apiVersion: 1, createSink(options) }` returning a function `(event) => void | Promise<void>`. Setup is preflighted. |

With `{ type: 'jsonl' }`, the ssr example wrote these two lines to `.astro/aeo-analytics/events-v1.jsonl`, the second for a conditional request that was answered `304`:

```json
{"version":1,"type":"request","timestamp":"2026-12-16T10:00:00.000Z","registryVersion":"2","method":"GET","status":200,"path":"/items/widget","pathKind":"inventory","crawler":{"identity":"GPTBot","classification":"claimed"},"representation":"html","cache":"unknown","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
{"version":1,"type":"request","timestamp":"2026-12-16T10:00:00.000Z","registryVersion":"2","method":"GET","status":304,"path":"/items/widget.md","pathKind":"artifact","crawler":{"identity":"unknown","classification":"unclassified"},"representation":"artifact","cache":"not-modified","surface":"node","sampleRate":1,"scope":"agents","coverage":"observable-only"}
```

The `astro-aeo/analytics` export includes `AnalyticsEventV1` (and `astro-aeo/analytics-event.schema.json`), `AnalyticsAdapterModule`, `createAnalytics`, `createConsoleSink`, `createWebhookSink` and `createOpenTelemetrySink`.

## What happens when delivery fails?

A delivery problem never changes what a visitor receives.

- **When the configuration loads.** Astro-AEO checks the adapter before the build (the preflight). Strict preflight failures reject the configuration; non-strict failures disable delivery with sanitized advice.
- **On request.** Runtime failures are caught and reported once (strict: error; otherwise: warning), never propagated into HTTP.
- **After the response.** Supported provider request-lifetime callbacks (such as `waitUntil`) retain pending delivery. Without a callback, delivery is caught fire-and-forget and is best effort.
- **Module adapters.** Runtime module loading or setup failures disable delivery without preventing HTTP responses. Module sinks receive only sanitized events and are responsible for their own runtime portability.

## How do I observe a static site?

A static deployment must explicitly declare an edge plugin and inject the observer into its handler. Integration configuration **does not install deployment middleware**. For example, with the [Cloudflare edge plugin](../edge/README.md) already configured:

```js
import { createCloudflareHandler } from 'astro-aeo/edge/cloudflare';
import { createAnalytics, createWebhookSink } from 'astro-aeo/analytics';

const handlers = new WeakMap();
export default {
  fetch(request, env, context) {
    if (!handlers.has(env)) {
      const analytics = createAnalytics({ enabled: true, base: '/docs',
        inventory: ['/docs/guide'], artifacts: ['/docs/guide.md', '/docs/llms.txt'],
        sink: createWebhookSink({ url: 'https://events.example.test',
          headers: { Authorization: { env: 'EVENT_TOKEN', prefix: 'Bearer ' } },
          secret: (name) => env[name] }),
      });
      handlers.set(env, createCloudflareHandler({ base: '/docs', analytics }));
    }
    return handlers.get(env).fetch(request, env, context);
  },
};
```

- **Request lifetime.** Cloudflare Pages/Workers and Netlify use supplied context lifetimes; Vercel accepts `waitUntil` alongside its `next`/`rewrite` helpers.
- **Vercel sees its own answer only.** Vercel observations are routing-middleware responses, not the final origin status.
- **Tested locally.** Provider checks are local contracts, not deployed verification.

## How does the OpenTelemetry endpoint receive counts?

The OTLP endpoint receives one monotonic delta sum point, `astro_aeo.requests` with value 1, per event.

- **Streams.** Each attribute set is one delta stream, kept per sink (one per server instance).
- **Intervals.** A point's interval is taken when the sink handles the event: it starts at the end of the stream's previous point, the first at the time the sink was created, so the intervals are contiguous, never overlap and are never empty as generated. Two events on the same millisecond get times one nanosecond apart.
- **Order.** Each event is posted on its own, concurrently with the others, so points of one stream can reach the endpoint out of order. A collector that needs delta points in order (for example a delta-to-cumulative conversion) can drop a point that arrives late.
- **Loss.** A failed post loses its count and leaves a gap in the stream, which delta temporality allows.
- **Ordered, batched export.** Use a meter-backed sink instead: without an `endpoint`, the sink counts through the optional `@opentelemetry/api` peer, which an OpenTelemetry SDK meter provider with its own exporter aggregates and exports, and edge helpers can inject such a sink.

This follows the OpenTelemetry metrics data model; it has not been checked against a particular collector.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 14 under `analytics`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Crawlers:** 16 crawler and AI agents recognized by name.
- **JSON Schema:** `astro-aeo/analytics-event.schema.json`, exported from the package.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `src/entries/analytics.js` | Entry for `astro-aeo/analytics`: re-exports `createAnalytics` and `classifyCrawler` from `observe.js` and the sinks from `delivery.js`. Declarations in `src/entries/analytics.d.ts`. |
| `src/entries/analytics.d.ts` | Hand-written declarations, including `AnalyticsEventV1`, `AnalyticsSink`, `AnalyticsAdapterModule` and `AnalyticsSurface`. |
| `observe.js` | `createAnalytics`: turns one request and its response into at most one bounded `AnalyticsEventV1` and hands it to a sink, returning the response unchanged. Also `classifyCrawler`. Edge-safe. |
| `delivery.js` | The sinks: `createConsoleSink` (marked JSON lines), `createWebhookSink` and `createOpenTelemetrySink` (an injected meter or an OTLP/HTTP endpoint). Edge-safe. |
| `analytics-middleware.js` | `createAnalyticsMiddleware`: wraps the Astro-AEO middleware, builds the known paths and artifact patterns from the runtime snapshot, and observes each response. Edge-safe, request time. |
| `build/analytics-plugin.js` | `analyticsSurface`, `validateAnalyticsSurface`, `preloadAnalytics` (preflight of the configured adapter) and `analyticsMiddlewarePlugin`, the Vite plugin that generates the enabled middleware module. Build time. |
| `node/jsonl-sink.js` | `createJsonlSink`: private, serialized appends to a JSON Lines file inside the project. Node only, reached only from the generated module. |

### Allowed imports

`analytics` may import `corpus`, `discovery`, `page`, `serving` and `shared`. It is imported only by
`integration`. The folder is mixed. Its root files and `src/entries/analytics.js` are edge-safe:
they are built into the user's server or edge function, so they may not import `node:` modules or
any Node-zone file. `build/` and `node/` are in the Node zone. The generated module crosses that
line on purpose, so its targets are pinned (see below). Enforced by `testing/checks/architecture.test.js`
(rules and allow table in [`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `src/entries/analytics.js` is the node-free public observation and delivery API.
- Enabled analytics generates a separate middleware module, `astro-aeo:analytics-middleware`:
  `analyticsMiddlewarePlugin` resolves `astro-aeo/middleware` to it, and
  `src/engine/integration/hooks/config-setup.js` adds the plugin only when analytics is enabled
  (and, with a static edge plugin, only in development). The ordinary runtime projection
  (`runtimeConfigProjection` in `src/request/serving/build/serialize.js`) drops the `analytics`
  configuration, so omitted and disabled analytics produce the same analytics-free server build.
- The generated module imports shipped files by absolute path. Its targets and their zones are
  pinned in `GENERATED` (rule R12): `src/entries/middleware.js`,
  `src/request/serving/runtime-config.js`, `analytics-middleware.js` and `delivery.js` are
  edge-safe, `node/jsonl-sink.js` is Node. A new target fails the guard until it is pinned.
- `node/jsonl-sink.js` enters only generated Node, development and preview modules, never an
  edge-safe import closure. `validateAnalyticsSurface` rejects the `jsonl` adapter on any other
  surface.
- The JSONL symlink refusal is best effort. Before each append, `lstat` checks every ancestor
  folder and `open()` uses `O_NOFOLLOW`, so a symlink or non-folder that already exists on the path,
  and a symlink at the file itself, are refused. `O_NOFOLLOW` covers only the last path component,
  so a folder swapped for a symlink between its check and the `open()` is followed. Node cannot open
  a path relative to an already checked directory handle (`openat`) without native code, so this
  race stays open; exploiting it needs write access to the project directory while the server runs.
- Only public `GET` and `HEAD` responses are observed, and `User-Agent` is the only request header
  read. Internal rewrite, collection and loopback state stays owned by the original middleware:
  the wrapper receives `isInternalAeoRequest` and records request facts before calling it.
- Observation never reads a visitor response body and returns the same `Response` object. Sink
  failures are caught and reported once (`error` when `strict`, otherwise `warning`) and never
  reach HTTP. A sink that fails to set up at run time is replaced by a no-op.
- The observer never waits for a catalog listing still in flight: it uses a listing only once it
  has settled, so it cannot delay the visitor's response.
- For the webhook and OpenTelemetry sinks, generated code holds secret names, never secret values:
  each value is read per delivery through `secret(name)` (from `process.env`, the
  `cloudflare:workers` `env` or `Deno.env`). A `content-type` header is skipped, never read: the
  sink sets its own.
- Static edge handlers accept an observer explicitly (`src/request/edge/runtime/observation.js`).
  The integration never installs a deployment handler.
- `build/analytics-plugin.js` loads adapter modules with a `Function`-built `import()`. That is
  allowed only in the Node zone; rule R14 forbids it in edge-safe files.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `observe.test.js` | `unit` | Response identity, the bounded event, the request headers read, scope and sampling. |
| `delivery.test.js` | `unit` | The console marker, webhook secrets (a `content-type` header skipped), envelopes and timeout, OpenTelemetry counters without path attributes, contiguous and strictly ordered OTLP delta intervals per attribute set. |
| `analytics-middleware.test.js` | `unit` | The wrapper: facts captured before a rewrite, provider lifetimes, development console, artifact identities. |
| `build/analytics-plugin.test.js` | `unit` | Identical projection when absent or disabled, surface mapping, rejection of unobservable builds. |
| `node/jsonl-sink.test.js` | `unit` | Private serialized appends, refusal of symlinks, recovery after failure, a backslash kept as a name character on POSIX. |
| `analytics.ssr.test.js` | `ssr` | Builds `fixtures/sites/analytics-node`: absent and disabled builds are byte-identical and analytics-free, and the real middleware records bounded observations once. |
| `analytics.dev.test.js` | `dev` | `astro dev` on the same fixture: console output alongside a configured module, collection and loopback re-entries excluded. |
| `src/request/edge/runtime/observation.test.js` | `unit` | Observers injected into the static edge handlers. |

```bash
pnpm test src/request/analytics src/request/edge/runtime/observation.test.js
pnpm run test:ssr src/request/analytics
pnpm run test:dev src/request/analytics
```
