# Privacy-first request analytics

Analytics is disabled by default. On an observable on-demand Astro middleware surface:

```js
aeo({ analytics: { enabled: true, scope: 'agents', sampleRate: 1,
  adapter: { type: 'console' }, strict: false } })
```

Only public in-base GET/HEAD requests are observed. Collection, prerendering, anonymous
corpus fan-out and development loopback requests are excluded. `agents` includes AEO
artifact requests and claimed crawler HTML requests; `all` explicitly includes ordinary
traffic. Events use minute-rounded UTC, configured inclusion rates and the versioned
crawler registry. User-Agent classifications are **claims, not verified identities**.
Known paths take priority over declared route patterns, then `(unlisted)`; route parameter
values and arbitrary requested paths are never logged. IP, query, referrer, cookies,
authorization, raw request headers and response bodies are not collected. Cache outcomes
are `not-modified` for HTTP 304 or `unknown`, never an inferred provider hit/miss.

The `astro-aeo/analytics` export includes `AnalyticsEventV1` (and `astro-aeo/analytics-event.schema.json`), `AnalyticsAdapterModule`,
`createAnalytics`, `createConsoleSink`, `createWebhookSink` and `createOpenTelemetrySink`.
Console events start with `astro-aeo:analytics-v1 `. Development always uses console,
including when another sink is configured. Disabled and omitted analytics have identical
analytics-free server builds. No browser script is installed.

Delivery options:

| Adapter | Configuration and constraints |
| --- | --- |
| `console` | Default; marked one-event JSON lines. |
| `jsonl` | Node adapter, Node-based development or preview only (not workerd/Deno); default `.astro/aeo-analytics/events-v1.jsonl`, mode `0600`, serialized appends, no symlinks or paths escaping the project. The path is split into folders on the platform's separators only (`/` on macOS and Linux, `/` and `\` on Windows). |
| `webhook` | `{ type: 'webhook', url: 'https://events.example.test', headers: { Authorization: { env: 'EVENT_TOKEN', prefix: 'Bearer ' } } }`; secrets resolved at request time, one-event envelopes, redirects rejected, two-second timeout. The sink always sends `content-type: application/json`: a configured `content-type` header (any letter case) is never resolved or sent, and the configuration warns that it is ignored. |
| `opentelemetry` | An HTTPS `endpoint` for OTLP/HTTP JSON, or separately installed optional `@opentelemetry/api` peer. Counters have bounded attributes, never path attributes. Edge helpers can inject a meter-backed sink. |
| `module` | `{ type: 'module', module: './analytics.mjs', options: { ... } }`; strict JSON options and a default export `{ apiVersion: 1, createSink(options) }` returning a function `(event) => void | Promise<void>`. Setup is preflighted. |

The OTLP endpoint receives one monotonic delta sum point, `astro_aeo.requests` with value 1, per
event. Each attribute set is one delta stream, kept per sink (one per server instance). A point's
interval is taken when the sink handles the event: it starts at the end of the stream's previous
point, the first at the time the sink was created, so the intervals are contiguous, never overlap
and are never empty as generated. Two events on the same millisecond get times one nanosecond
apart. Each event is posted on its own, concurrently with the others, so points of one stream can
reach the endpoint out of order. A failed post loses its count and leaves a gap in the stream,
which delta temporality allows. A collector that needs delta points in order (for example a
delta-to-cumulative conversion) can drop a point that arrives late. For ordered, batched export,
use a meter-backed sink instead: without an `endpoint`, the sink counts through the optional
`@opentelemetry/api` peer, which an OpenTelemetry SDK meter provider with its own exporter
aggregates and exports, and edge helpers can inject such a sink. This follows the OpenTelemetry
metrics data model; it has not been checked against a particular collector.

Strict preflight failures reject configuration; non-strict failures disable delivery with
sanitized advice. Runtime failures are caught and reported once (strict: error; otherwise:
warning), never propagated into HTTP. Supported provider request-lifetime callbacks retain
pending delivery. Without a callback, delivery is caught fire-and-forget and is best effort.
Runtime module loading/setup failures disable delivery without preventing HTTP responses.
Module sinks receive only sanitized events and are responsible for their own runtime portability.

A static deployment must explicitly declare an edge plugin and inject the observer into its
handler. Integration configuration **does not install deployment middleware**. For example,
with the Cloudflare edge plugin already configured:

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

Cloudflare Pages/Workers and Netlify use supplied context lifetimes; Vercel accepts
`waitUntil` alongside its `next`/`rewrite` helpers. These observers report only traffic
reaching their declared surface, not whole-host logs or verified visitors. Vercel observations
are routing-middleware responses, not the final origin status. Prerendered HTML served directly
by an asset layer does not pass through Astro middleware. Provider checks are local contracts,
not deployed verification. Analytics with no observable on-demand route and no declared edge
surface is rejected.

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
