# How It Works

Astro-AEO hooks into Astro's standard integration lifecycle. Build and runtime processing share the
same staged discovery, extraction, normalization, metadata, graph, validation, and artifact logic.
On `astro build`, generated files and targeted HTML enrichments are buffered until validation and
ownership checks finish, then committed atomically. No separate package build step, external
service, or network self-fetch is required. Redirect stubs and non-HTML outputs are skipped.

In `astro dev`, a middleware serves `robots.txt`, `domain-profile.json`, and `.md` companions live, and renders the aggregate corpora on request. `pages.devDynamicDiscovery` defaults to `'startup'`, so prerendered dynamic routes are enumerated in development as well; see [Dynamic routes and catalogs](../../content/page/README.md#dynamic-routes-and-catalogs) for what each mode does, when a restart is needed, and how overlapping dynamic route patterns are handled. On-demand, CMS-only, and other externally inventoried paths still need a `pages.catalogs` module, and the build output remains the source of truth. If your project redirects its own `/404`, those paths are matched by development-only injected routes so the redirect cannot intercept them; see [Serving .md companions](../../request/serving/README.md#serving-md-companions).

Last-modified dates come from `<meta property="article:modified_time">` when present, otherwise from the git commit history of a static route's source file. Emit `article:modified_time` for precise dates on content-collection pages.

## Working on this code

This folder is the Astro integration itself: the hooks `aeo()` registers and the build-time
orchestration that runs in `astro:build:done`. The work each stage calls lives in the other
features; this folder decides the order and owns the state between hooks.

### File map

Paths are relative to this folder. Entry files in `src/entries/` are named from the package root.

| File | Role |
|---|---|
| `src/entries/index.js` | Entry for `astro-aeo`. `aeo()` creates one state object, wires the five Astro hooks, and attaches the IndexNow prepare provider as a non-enumerable property. |
| `src/entries/index.d.ts` | Hand-written public types for `astro-aeo`, including the configuration, diagnostic, finding and report types other features reference. |
| `state.js` | `createIntegrationState`: the one flat object an `aeo()` instance keeps between hooks, documented field by field with the hook that writes it. |
| `hooks/config-setup.js` | `astro:config:setup`: resolves the configuration, creates the plugin dispatcher, plans the sitemap, checks the edge and analytics setup, injects the fallback routes, registers the sitemap finalizer and the Vite plugins, and adds the `pre` middleware. |
| `hooks/config-done.js` | `astro:config:done`: records the site facts, preflights catalog modules, Markdown renderers, the analytics module and the corpus tokenizer, injects the `App.Locals` type, and runs the `allowedDomains` check. |
| `hooks/routes-resolved.js` | `astro:routes:resolved`: resets the per-build route state, classifies every route (ownership, content page, on demand, dynamic), and captures the dynamic routes for development. |
| `hooks/astro-build-done.js` | `astro:build:done`: adds the route diagnostics, merges them with the preflight diagnostics into the build's diagnostics array, collects runtime canonical URLs, calls `onBuildDone` and keeps the returned writer. |
| `runtime-snapshot.js` | What the runtime Vite plugin serves (runtime snapshot, Markdown source entries, dynamic route configuration, development loopback), `runtimeOwnsCorpus`, and `onServerStart` for `astro:server:start`. |
| `build-done.js` | `onBuildDone`: runs every build stage around one deferred artifact writer, and releases the processing cache and IndexNow locks. Build time. |
| `build-stages/context.js` | `createBuildContext`: configuration, environment, logger, the shared diagnostics array, processing cache, trace, and the cached plugin stage runner. |
| `build-stages/catalogs.js` | Loads the catalog pages for the build and drops each descriptor it may not publish, with a warning. |
| `build-stages/pages.js` | Merges Astro's pages with catalog descriptors and runs `page:discovered`; collects the pages and runs `page:extract`, `page:transform` and `page:metadata`; resolves locales and versions. |
| `build-stages/writer.js` | `createBuildWriter`: the build's one deferred artifact writer, plus the staged deployment facts and diagnostics manifest. |
| `build-stages/semantic.js` | Builds each page's semantic graph and managed head, and registers the HTML transform the writer replays at commit. |
| `build-stages/schema-corpus.js` | Validates the collected page graphs, and writes the schema corpus graph and map or reserves them for request time. |
| `build-stages/plugin-artifacts.js` | Runs `artifact:generate` and `artifact:validate` for plugin artifact claims, and the `build:complete` stage. A runtime claim must return a representation the request handler accepts (`isRepresentation`), or the build reports `plugin-artifact-missing`. |
| `build-stages/indexnow.js` | Stages the IndexNow public and private state in the same transaction, without resolving a secret or sending a request. |
| `strip-markers.js` | Removes every private source marker from the built HTML. Build time. |
| `uncommitted-builds.js` | The one `process.on('exit')` listener that aborts the writer of a build that never committed, so a build that fails after `onBuildDone` still strips its markers and releases its locks. |
| `sitemap-finalizer.js` | The `astro-aeo/sitemap-finalizer` integration: finalizes the sitemap outputs in its own `astro:build:done` and commits the retained writer, or its own when the main hook never ran. |
| `fallback-routes.js` | Injects the runtime fallback routes (entry `src/request/serving/fallback.js`) for artifact paths, skips a path the project routes itself, and recognizes those routes later. |
| `content-routes.js` | `declareContentRoutes` and `contentRoutesFor`: route patterns an ecosystem integration declares as content (Starlight declares `/[...slug]`), keyed by the integration object. |
| `route-paths.js` | Path helpers: runtime pathnames of `public/` files, normalization, canonical runtime paths. |
| `allowed-domains.js` | Finds the configured origins that the Node adapter's `security.allowedDomains` does not allow, and words the warning. |
| `indexnow-provider.js` | The config-mode IndexNow prepare input, which `astro-aeo indexnow prepare --source config` reads from the integration. When the loaded Astro config has a usable `site`, it recomputes the eligible origins with the build's rule (`eligibleIndexNowOrigins`) and keeps only those origins; otherwise it retains the cached eligibility. |

### Allowed imports

`integration` may import `analytics`, `audit`, `cache`, `config`, `corpus`, `discovery`, `edge`,
`markdown`, `output`, `page`, `plugins`, `renderers`, `semantic`, `serving` and `shared` (`ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)). `starlight` and `emdash`
import it, through their Node-zone entries `src/entries/starlight.js` and `src/entries/emdash.js`.
The whole folder and `src/entries/index.js` are in the Node zone, so no edge-safe file may import
them; code that must run at request time reaches the runtime through the Vite plugin and the
middleware, not through an import. `hooks` and `build-stages` are declared sub-areas. Enforced by
`testing/checks/architecture.test.js`.

### Invariants

Hooks and state:

- `src/entries/index.js` wires exactly five hooks: `astro:config:setup`, `astro:server:start`,
  `astro:config:done`, `astro:routes:resolved` and `astro:build:done`. `astro:server:start`
  (`onServerStart` in `runtime-snapshot.js`) exists only to record the development server's bound
  address for the development loopback; outside `astro dev` it clears it. The loopback origin is
  never derived from a request header.
- Each `aeo()` call creates one state object (`state.js`). Its collections are cleared in place
  (`.clear()`, `.length = 0`), never replaced, because the sitemap finalizer and the Vite plugin
  hold references to them. `activeDiagnostics` is the one field reassigned on purpose, so callbacks
  read it through `state` when they run.
- The middleware entry stays the bare specifier `astro-aeo/middleware`, registered with
  `order: 'pre'` in `hooks/config-setup.js`. Vite resolves it, and `addMiddleware` itself must not
  introduce an adapter requirement.
- Catalog modules are preflighted in `astro:config:done`, before Vite creates the server graph.
  Their diagnostics and the renderer diagnostics are merged into the build in `astro:build:done`,
  after preflight is certain to have run, so the result does not depend on whether Astro calls
  `astro:config:done` or `astro:routes:resolved` first.
- The `allowedDomains` check runs in both `astro:config:done` and `astro:routes:resolved`, because
  route facts can arrive before or after the configuration; `allowedDomainsWarned` keeps it to one
  warning.
- The integration never crawls the site or parses content directories to discover routes. Route
  facts come from `astro:routes:resolved`; the only filesystem check is
  `projectRoutesExactPathname`, which tests a few exact file names.
- `astro:routes:resolved` leaves Astro-AEO's own fallback routes and Astro's internal routes out of
  route ownership. Every other route, including one another integration adds, wins over Astro-AEO
  at runtime. An external route counts as a content page only when it is declared through
  `content-routes.js`, and those declarations live in a `WeakMap` keyed by the integration object,
  never in consumer configuration or a runtime module.
- A development dynamic route is recorded as `entrypoint`, `pattern`, `params` and `segments`
  only, frozen at the first development resolution.
- Request-time middleware owns the corpus only when a project page route renders on demand or more
  than one origin is configured (`runtimeOwnsCorpus`). Adapter presence alone does not transfer
  ownership: Astro-AEO's own fallback routes render on demand and promote the build to server
  output.

Fallback routes (`fallback-routes.js`, called from `hooks/config-setup.js`):

- Astro exposes `injectRoute` only in `astro:config:setup` and has no `removeRoute`, so the injected
  fallback routes are a superset of what a build turns out to need. The one case injection rules
  out is an exact artifact path the project routes itself: its page file exists, and a second
  route there would make Astro warn about a duplicate static route and could hand the request to
  the fallback's 404.
- Fallback routes are injected whenever the project configures an adapter. In `astro dev` they
  are also injected, adapter or not, when the project routes its own `/404` to a redirect
  (`redirectOwnsNotFound`), because Astro resolves a redirect route before middleware dispatch.
  Without an adapter, anything else at `/404` dispatches middleware, so nothing is injected and
  development keeps its in-process rewrites. Keep that development gate separate from
  `adapterFallbacks`, which also promotes a build to server output.
- In development every exact artifact path is prerendered, because Astro forbids an on-demand
  route from rewriting to a prerendered page. A dynamic pattern stays on demand, or Astro never
  dispatches it. A build keeps every fallback on demand.

Static edge negotiation:

- The edge plugin registers no hook. `hooks/config-setup.js` finds it through `edgeProviderOf`
  and throws when the project configures an adapter, reading the raw `astroConfig.adapter` and
  never `serverOutput`, which any adapter turns on. `hooks/routes-resolved.js` throws as soon as a
  page renders on demand (`hasOnDemandProjectPage`). `build-done.js` writes the edge manifest as
  the core artifact `edgeManifest`, whose body comes from a `produce` callback that the writer runs
  after ownership resolution and before anything hashes it, so it lists only companions that are
  really emitted.

Build orchestration (`build-done.js` and `build-stages/`):

- One diagnostics array, shared by identity. `hooks/astro-build-done.js` builds it, stores it as
  `state.activeDiagnostics` and passes it as `env.diagnostics`. `onBuildDone` uses that array (or
  creates one and stores it on `env`), `createBuildContext` hands the same array to every stage as
  `ctx.diagnostics`, `createBuildWriter` gives it to the artifact writer, and the sitemap finalizer
  pushes into it through `state.activeDiagnostics`. Stages append to it and never replace or copy
  it.
- The position of `createBuildWriter` decides which diagnostics can block a build. The deferred
  writer records how many diagnostics exist when it is created, and under
  `validation.onBuild: 'artifacts'` only the ones appended after that point can block the commit.
  Today the writer is created after catalog loading, page collection and the page stages, so
  their diagnostics never block, while semantic, schema corpus, plugin artifact, Markdown, corpus
  and later diagnostics can. Moving the call changes the build's failure behavior.
- The page list is reassigned. `localizeAndVersionPages` returns a new array after the writer
  exists, and `stageSemanticGraphs` updates pages in place. The writer's `getPages`, its manifest
  callback and the edge manifest `produce` callback read the `pages` variable when they run, at
  commit. Pass a getter or read late; never capture the array when a callback is created.
- Source marker removal (`strip-markers.js`) is an unconditional pass, independent of every
  generator, so it also covers pages every generator skipped. It covers every page Astro reported:
  `markerDescriptors` is taken before `page:discovered` can isolate a page.
- `onBuildDone` does not commit. It returns the deferred writer, `hooks/astro-build-done.js` keeps
  it as `state.artifactWriter`, and the sitemap finalizer commits it with `writer.report()` in its
  own `astro:build:done`. When the finalizer throws before or inside `report()`, it calls
  `writer.abort(error)` on that writer, which applies only the staged marker redactions and
  releases the locks, and then rethrows the original error. A writer that already committed or
  failed in `report()` has settled, so `abort` changes nothing there.
- When setup or a stage throws, `onBuildDone` removes the source markers straight from the built
  HTML (the pages discovery found, or Astro's pages when discovery never ran) and releases the
  processing cache and IndexNow locks before it rethrows the original error; its writer is never
  returned, so the redactions it staged never commit. A page whose markers cannot be removed is
  reported as `artifact-redaction-failed` and never replaces that error. Otherwise the writer's
  `onSettled` releases the locks after the commit. Release
  rewrites the diagnostics manifest when diagnostics were added after its last write (a
  lock-release failure, or a marker redaction failure while a validation failure stops the
  commit), so the manifest on disk is whole.
- When the inventory is incomplete (a catalog failed or a descriptor was refused, a page's HTML was
  unreadable, or a plugin lost a page), the writer withholds stale deletion and the processing
  cache does not sweep.

### When a build fails

Nothing is written until the sitemap finalizer commits the writer, and Astro runs the
`astro:build:done` hooks one after another, stopping at the first that throws. The private source
markers (`data-astro-aeo-marker`, `data-astro-aeo-head`) are still in the built HTML until then,
and the processing cache and IndexNow locks are held. Each way a build can fail after Astro-AEO's
step is cleaned up:

- **A stage inside `onBuildDone` throws.** Its catch removes the markers straight from the built
  HTML and releases the locks, then rethrows the original error.
- **The sitemap finalizer throws** before or inside `report()`. It calls `writer.abort(error)`,
  which applies only the staged redactions and settles the writer (releasing the locks), then
  rethrows the original error.
- **An integration listed after `aeo()` throws** (a project's own, or the sitemap integration
  Astro-AEO adds), so the finalizer never runs. `onBuildDone` arms `uncommitted-builds.js` once its
  writer exists, only from `hooks/astro-build-done.js` (never in `astro dev` or `astro preview`).
  The Astro CLI then ends with `process.exit(1)`, and the `'exit'` listener aborts every writer
  that has not settled. The whole abort path is synchronous (file reads and writes, lock release,
  the manifest rewrite), because an `'exit'` listener cannot wait. A writer that settles (it
  committed, failed in its commit, or was aborted) disarms itself through `onSettled`. Nothing
  drains the set at the next `astro:config:setup`, because two builds may run in one process.

What cannot be covered:

- An integration or adapter that fails before Astro-AEO's step runs. Nothing was staged, so
  Astro-AEO has nothing to clean up, and the markers stay in the failed output.
- A process that is killed by a signal. No code runs. The locks free themselves, because a later
  build reclaims a lock whose process is gone; the markers stay in the failed output until the
  next build replaces it.
- A host program that catches the build error and keeps running (for example a script that calls
  Astro's `build()` and continues). The cleanup then happens only when that process exits.

### Tests

| Test | Project | Covers |
|---|---|---|
| `integration-lifecycle.test.js` | `unit` | Characterization of `aeo()` across its hooks: generated virtual modules, the development loopback address, `astro:config:done` without setup, the `allowedDomains` latch, and the sitemap finalizer, including one that throws. |
| `integration-hooks.test.js` | `unit` | Fallback route injection, route ownership, corpus ownership, deferred route diagnostics, development warnings, and the `allowedDomains` warning. |
| `build-done.test.js` | `unit` | The staged plugin pipeline, catalog origins, lock release, and the build stage order, including the shared diagnostics array and the writer position. |
| `build-stages/plugin-artifacts.test.js` | `unit` | Plugin artifact claims: a runtime claim whose generated or validated content type the request handler would refuse is reported, a build-only claim is left to the artifact writer. |
| `edge.test.js` | `unit` | Static edge plugin gating, the edge manifest and the deployment facts. |
| `index-config.test.js` | `unit` | Runtime configuration projection warnings and the config-mode IndexNow provider, including the origins it leaves out. |
| `allowed-domains.test.js` | `unit` | Origin matching against `security.allowedDomains`. |
| `strip-markers.test.js` | `unit` | Source marker removal from built HTML. |
| `route-paths.test.js` | `unit` | Runtime pathnames of `public/` files, sorted by code unit whatever order the filesystem lists them in. |
| `uncommitted-builds.test.js` | `unit` | The exit drain, called directly: each armed callback runs once, a throwing one does not stop the others, release, and a single `'exit'` listener. |
| `build-failure.e2e.test.js` | `unit` | Builds `fixtures/sites/marker-failure`, where an integration after `aeo()` throws: the build fails, and no marker and no lock remain. |
| `demo-site.e2e.test.js` | `unit` | Builds `fixtures/sites/demo` (a real site) and checks its artifacts, `validate`, the sitemap and the tab panels. |
| `golden-output.e2e.test.js` | `unit` | Builds `fixtures/golden/golden-1.0`: byte identity with the actual 1.0 release. |
| `config-compat.e2e.test.js` | `unit` | Builds `fixtures/golden/config-compat`: a 1.0-spelled configuration is rejected, and a canonical one matches the bytes of 1.6.1. |
| `golden-1.2.e2e.test.js` | `unit` | Builds `fixtures/golden/golden-1.2`: the default managed graph and the six pre-1.2 component payloads. |
| `representations-1.2.e2e.test.js` | `unit` | Builds `fixtures/sites/representations-1.2`: authored Markdown representations are preserved. |

The last five sit here because this feature runs the build; each owns its fixture root, so the
`unit` files can run in parallel. `src/request/serving/fallback-routes.dev.test.js` (`dev` project) runs `astro dev` against a project
whose `/404` redirects.

Frozen files: never regenerate these from the current implementation.

- `fixtures/golden/config-compat/expected-1.6.json` is what the published 1.6.1 release built.
  The fixture proves that its 1.0-spelled configuration fails and names every key, and that its
  canonical build is byte-identical to this file. Keep both configurations aligned.
- `fixtures/golden/golden-1.0/expected.json` is output of the actual 1.0 release, built now
  from a configuration translated into canonical keys. Its test protects the artifact set across
  Astro majors and byte identity on the Astro major that produced it.
- `fixtures/golden/golden-1.2/expected.json` is frozen bytes too (see `.gitattributes`).

```bash
pnpm test src/engine/integration
pnpm run test:dev src/request/serving/fallback-routes.dev.test.js
pnpm run test:types
```
