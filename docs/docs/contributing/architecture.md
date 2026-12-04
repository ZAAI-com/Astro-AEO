# Architecture

This page is the cross-feature picture of `astro-aeo` for someone who knows JavaScript and Astro
but not this codebase. Each of the 23 feature folders under `src/` has its own README for the
detail of that feature; [`src/README.md`](../../../packages/astro-aeo/src/README.md) lists them. Testing and releasing
have their own pages: [testing](../../../packages/astro-aeo/test/README.md) and [releasing](../../../packages/astro-aeo/kit/scripts/release/README.md).

The repository is a pnpm workspace. The published package lives in `packages/astro-aeo/`, and
the example projects in `recipes/` are workspace members that link it from the working tree.
**Paths on this page and in the other contributor pages that start with `src/`, `schema/`,
`test/` or `kit/scripts/` (and `kit/benchmarks/`) are relative to `packages/astro-aeo/`.**
`docs/`, `recipes/`, `.github/`, `.changeset/`, `action.yml` and the shared `kit/config/` bases
are at the repository root.

## What the package does

At build time, Astro-AEO reads the HTML Astro rendered and turns eligible pages into Markdown
companions (`/about.md` next to `/about/`). It can also emit `llms.txt`, `llms-full.txt`,
`robots.txt`, `/.well-known/domain-profile.json`, a URL map, a schema corpus and a sitemap alias.
Everything it writes goes through one output writer, which checks ownership and commits all files
in one transaction.

At request time, a middleware that runs before the project's own middleware (a "pre-middleware")
serves `.md` companions, content negotiation (Markdown for a client whose `Accept` header prefers
it) and the text artifacts. When a project page renders on demand, the build cannot see every
page, so this middleware owns the corpus paths and renders them live. A static site with no
adapter receives ordinary files and, optionally, an edge function in front of them.

Two words recur below:

- **Corpus**: the aggregate text artifacts built from many pages (`llms.txt`, `llms-full.txt`, the
  schema graph and map).
- **In-process rewrite**: Astro's `context.rewrite()`, which renders another route inside the same
  request without a network round trip.

## The build flow

`src/index.js` creates one state object per `aeo()` call (`src/integration/state.js`) and wires
five Astro hooks to modules in `src/integration/hooks/` and `src/integration/runtime-snapshot.js`.
Astro decides the call order. In a build, `astro:config:setup` comes first and
`astro:build:done` last; `astro:routes:resolved` and `astro:config:done` may arrive in either
order, and the code is written not to depend on which comes first. In `astro dev`,
`astro:routes:resolved` runs again when routes change and `astro:server:start` runs once the
server listens.

```mermaid
flowchart TD
  setup["astro:config:setup<br/>config, plugins, Vite plugins, middleware, fallback routes"]
  routes["astro:routes:resolved<br/>route facts and ownership flags"]
  done["astro:config:done<br/>site facts and module preflight"]
  start["astro:server:start (dev only)<br/>loopback address"]
  build["astro:build:done (astro-aeo)<br/>collect pages, stage every artifact as a claim"]
  final["astro:build:done (astro-aeo/sitemap-finalizer)<br/>robots.txt, sitemap alias, commit"]
  setup --> routes
  setup --> done
  routes --> build
  done --> build
  done --> start
  build --> final
```

1. **`astro:config:setup`** (`hooks/config-setup.js`) resolves the configuration (`src/config/`),
   warns about options that are functions and so cannot reach request time, and creates the
   plugin dispatcher with the internal semantic plugin. It decides whether to register
   `@astrojs/sitemap`, rejects a static edge plugin on a project with an adapter, and injects the
   fallback routes (`fallback-routes.js`) when an adapter is configured, or in `astro dev` when the
   project's own `/404` is a redirect. It then calls `updateConfig` to add the sitemap finalizer
   integration and the Vite plugins (the runtime-config plugin, and the analytics plugin when
   analytics is enabled), and registers the middleware with
   `addMiddleware({ order: 'pre', entrypoint: 'astro-aeo/middleware' })`.
2. **`astro:routes:resolved`** (`hooks/routes-resolved.js`) rebuilds the route facts on every
   call: concrete route paths and dynamic matchers (used for collision checks), page route
   patterns, and flags such as "a project page renders on demand" and "a dynamic page route
   exists". It skips Astro-AEO's own fallback routes. In development it captures the dynamic
   routes once, for startup discovery.
3. **`astro:config:done`** (`hooks/config-done.js`) records site facts (site URL, base, trailing
   slash, build format, locales, public paths) and preflights the modules a configuration names:
   catalogs, Markdown renderers, the analytics module and the corpus tokenizer. A module that
   fails to load becomes a warning and a diagnostic rather than a broken build. It also injects
   the `App.Locals.astroAeoCollect` type.
4. **`astro:server:start`** (`runtime-snapshot.js`, `onServerStart`) runs only in `astro dev`. It
   records the address Astro reports and a random nonce for the
   [development loopback](#the-development-loopback). This is the only reason the hook exists.
5. **`astro:build:done`** (`hooks/astro-build-done.js`) decides who owns the corpus. The runtime
   owns it when a project page renders on demand or the site has more than one configured origin
   (`runtimeOwnsCorpus`). Adapter presence alone is not evidence, because the injected fallback
   routes themselves promote the build to server output. The hook merges the catalog, renderer
   and route diagnostics into one array and calls `onBuildDone` in `src/integration/build-done.js`,
   which returns the writer. The hook keeps that writer in the state object.

`onBuildDone` opens the processing cache (`src/cache/`) and the IndexNow private state, then runs
these stages in order (modules under `src/integration/build-stages/` unless named otherwise):

1. Load catalogs and keep the descriptors this build may publish (`catalogs.js`).
2. Merge Astro's concrete pages with the catalog descriptors and run the `page:discovered` plugin
   stage (`pages.js`). The list of pages that may carry a source marker is taken before that stage.
3. Collect the built HTML and run `page:extract`, `page:transform` and `page:metadata`
   (`pages.js`, through `src/page/build/collect.js`).
4. Create the build's one writer and stage the private deployment facts and diagnostics manifest
   (`writer.js`).
5. Build each page's semantic graph and managed head (`semantic.js`).
6. Resolve locales, alternates and versions (`pages.js`).
7. Validate graphs across pages and stage the schema corpus (`schema-corpus.js`).
8. Stage plugin artifacts (`plugin-artifacts.js`).
9. Stage `.md` companions (`src/markdown/build/dotmd.js`), then the edge manifest when a static edge
   provider is configured.
10. Stage `llms.txt`, `llms-full.txt` and RAG records (`src/corpus/build/emit-corpus.js`), or
    reserve their paths for the middleware when the runtime owns the corpus.
11. Stage the domain profile (`src/discovery/build/emit-domain-profile.js`).
12. Strip the source marker from every page that had one (`src/integration/strip-markers.js`).
    This runs unconditionally, after every generator, so it also covers pages all generators
    skipped.
13. Stage the URL map (`src/discovery/build/url-map.js`).
14. Withhold stale-file deletion when the page inventory is incomplete.
15. Stage IndexNow (`indexnow.js`), run the plugins' build-complete stage, and stage build
    evidence, private RAG records and the processing cache.
16. Write the diagnostics manifest.

**The output writer.** `src/output/build/artifacts.js` is the single writer for everything the
build emits. In a build it runs in deferred mode: `write()` records a claim and touches no file.
Nothing reaches the disk until `commit()`, which resolves ownership between generators, plugins,
project routes, `public/` files and existing destinations, applies the validation thresholds, then
writes through `commitFileTransaction`: every write is staged before any destination is moved, and
a caught error rolls back. See [`src/output/README.md`](../../../packages/astro-aeo/src/output/README.md).

**The sitemap finalizer.** `src/integration/sitemap-finalizer.js` is a second integration,
`astro-aeo/sitemap-finalizer`, which `astro:config:setup` appends to the project's integration
list, so Astro runs its `astro:build:done` after Astro-AEO's own. It takes the retained writer,
stages `robots.txt` and the sitemap alias and validates the sitemap
(`src/discovery/sitemap/build/sitemap-finalize.js`), then calls `writer.report()`, which commits
the transaction. The commit therefore happens once, at the end of the build, after every sitemap
file exists.

## The request flow

The middleware entry is `src/middleware.js`, which re-exports `src/serving/middleware.js`. It reads
its configuration from `src/serving/runtime-config.js`, the one importer of the virtual module
`astro-aeo:runtime-config` (see [below](#things-that-cross-module-boundaries-without-an-import)).

```mermaid
flowchart TD
  req["onRequest"] --> pre{"prerendering in astro build?"}
  pre -- yes --> collect["render with the collection flag"]
  pre -- no --> internal{"an Astro-AEO in-process rewrite?"}
  internal -- yes --> isolate["render, isolate the response"]
  internal -- no --> scope{"GET or HEAD inside the base path?"}
  scope -- no --> pass["next(), markers redacted"]
  scope -- yes --> plugin["servePluginTarget"]
  plugin -- "not handled" --> owned["serveOwnedArtifact"]
  owned -- "not handled" --> companion["serveCompanion"]
  companion -- "not handled" --> negotiate["negotiateHtml"]
```

1. `onRequest` calls the dispatcher and, when it finishes, hands any background catalog refresh
   to `locals.cfContext.waitUntil` when the platform provides it.
2. While `astro build` prerenders a page, the middleware sets the collection flag on `locals` so
   an `AeoPage` component emits its source marker for the build to collect.
3. A request that Astro-AEO itself issued through an in-process rewrite is recognized by a
   `WeakMap` keyed on `locals` (`src/serving/internal-state.js`), never by a request header. It is
   rendered with the collection flag it asked for, and the response is isolated.
4. A method other than `GET` or `HEAD`, or a path outside the configured base, passes to `next()`
   with markers redacted. An undecodable path answers `400`. In development, a path currently
   being re-requested over the loopback is rendered with the collection flag.
5. Otherwise `createRequestFacts` classifies the request once and four handlers run in order. The
   first that returns a response wins.
   1. `servePluginTarget` (`artifact-handlers.js`): an exact runtime plugin artifact claim.
   2. `serveOwnedArtifact` (`artifact-handlers.js`): `robots.txt` and the domain profile, which
      are pure functions of configuration and always answered; the schema graph and map,
      `llms.txt`, `llms-full.txt` and corpus paths, which are either declined to `next()` when
      the build owns their bytes or rendered live.
   3. `serveCompanion` (`page-handlers.js`): a direct `.md` request for an eligible page. It is
      answered by an in-process rewrite into the project route and never falls through once
      available.
   4. `negotiateHtml` (`page-handlers.js`): every other request. The project's response, converted
      to Markdown when the `Accept` header prefers it, with markers redacted and the semantic graph
      added.

Astro blanks request headers and query strings for prerendered routes, so content negotiation
works only on routes rendered on demand. Direct `.md` requests do not depend on headers and work
on static projects. See [`src/serving/README.md`](../../../packages/astro-aeo/src/serving/README.md).

### In-process rewrites

`htmlFetcher` in `src/serving/html-fetcher.js` loads one page's HTML for a companion, a corpus or
a plugin page handle. It calls `context.rewrite()` (on Astro 6.0 to 6.2 it uses that version's
pipeline through `next()`), and runs one load at a time per fetcher. Every use of Astro's private
request state is confined to `src/serving/fresh-state.js`.

### Live corpora

When the runtime owns the corpus, `serveOwnedArtifact` renders each page serially through
in-process rewrites, in a disposable request state with the caller's credentials removed. These
are anonymous fan-out requests bounded by `corpus.runtime.maxPages`. They need the disposable
request state Astro exposes from 6.3; on Astro 6.0 to 6.2 the corpus answers `503`, while build
corpora and direct `.md` requests keep working. The inventory merges concrete paths, development
dynamic-route discovery, then catalog overlays (`src/serving/serve/inventory.js`). Outside
development a failed page render makes the corpus answer `503` rather than publish an incomplete
list.

When the build owns the corpus and a dynamic page route exists, the runtime declines the
inventory-derived artifacts instead of shadowing the emitted bytes with a shorter live render
(`buildOwnsInventoryArtifact` in `src/serving/request-facts.js`). Without a dynamic page route
both answers agree, so the runtime still answers.

### The development loopback

Astro's `findRouteToRewrite` takes the first route whose pattern matches. A build can reject a
wrong candidate through `route.distURL`; a development server cannot. Overlapping dynamic route
patterns therefore break some in-process rewrites in `astro dev`, although the page renders fine
over HTTP. For that case, development re-requests the page from the address Astro reported at
`astro:server:start` (`src/serving/dev-loopback.js`), never from the `Host` header or any other
caller input. The request is anonymous and carries the startup nonce.

The loopback is used only in `astro dev` and only after an in-process rewrite threw. A corpus
render uses it after any recorded failure. A direct `.md` request uses it only when the render was
anonymous anyway: request headers were unavailable, the error was Astro's "no matching static
path" error, or Astro refused an on-demand route rewriting to a prerendered one.
`src/serving/rewrite-diagnostics.js` names the failure when the loopback cannot help.

### Static edge negotiation

A site with no adapter has no middleware at request time. The optional edge plugin emits an edge
manifest at build time, and a provider function (Cloudflare, Netlify or Vercel) in front of the
static output calls the one decision function in `src/edge/runtime/handler.js`. See
[`src/edge/README.md`](../../../packages/astro-aeo/src/edge/README.md).

## Where code may run

Parts of `src/` are bundled into the user's server output and edge functions. A `node:` import
there does not fail in this repository's tests; it fails later, in the user's build or at the
edge. So every file under `src/` has a **zone**, set by its path in
[`test/repo/architecture.config.js`](../../../packages/astro-aeo/test/repo/architecture.config.js):

| Zone | Files | May use |
| --- | --- | --- |
| Node | Features `audit`, `cache`, `cli`, `config`, `doctor`, `integration`, `reports`; any file below a folder named `build/`, `cli/` or `node/` inside a feature; the entries `src/index.js`, `src/emdash.js`, `src/starlight.js` | Anything, including `node:` modules |
| Edge-safe | Every other file under `src/` | Only edge-safe files and an allowlist of bare imports |

The folder convention follows: put build-time code of an otherwise edge-safe feature in its
`build/` folder, Node-only helpers in `node/`, command code in `cli/`, and code for edge or server
bundles in the feature folder itself or in `runtime/` or `components/`.

A violation fails `test/repo/architecture.test.js` with one line per offender, in the form
`<rule> <file> -> <target> (<detail>)`. For example, an edge-safe file importing `node:fs` and
another reaching a build module would read:

```text
R1 src/markdown/example.js -> node:fs (static)
R2 src/serving/example.js -> src/serving/build/serialize.js (static, node)
```

## Which feature may import which

`ALLOW` in `architecture.config.js` lists, for each unit, the units it may import at run time.
Type-only references are exempt. The table is listed in dependency order (a unit names only
units above it), must stay acyclic, and every allowance must be used.

| Unit | May import |
| --- | --- |
| `shared` | (nothing) |
| `cli` | (nothing) |
| `cache` | `shared` |
| `extract` | `shared` |
| `output` | `shared` |
| `schema` | `shared` |
| `renderers` | `extract`, `shared` |
| `page` | `cache`, `extract`, `renderers`, `schema`, `shared` |
| `semantic` | `schema`, `shared` |
| `components` | `page`, `schema`, `semantic` |
| `markdown` | `page`, `shared` |
| `corpus` | `cache`, `markdown`, `page`, `shared` |
| `discovery` | `cache`, `output`, `shared` |
| `edge` | `output`, `shared` |
| `plugins` | `output`, `page`, `schema`, `shared` |
| `serving` | `corpus`, `discovery`, `extract`, `markdown`, `output`, `page`, `plugins`, `renderers`, `semantic`, `shared` |
| `analytics` | `corpus`, `discovery`, `page`, `serving`, `shared` |
| `audit` | `cache`, `cli`, `corpus`, `discovery`, `markdown`, `output`, `page`, `schema`, `shared` |
| `reports` | `cache`, `cli`, `corpus`, `output`, `page`, `shared` |
| `doctor` | `audit`, `cache`, `edge`, `output`, `shared` |
| `bin` | `audit`, `discovery`, `doctor`, `reports`, `shared` |
| `config` | `discovery`, `extract`, `output`, `page`, `shared` |
| `integration` | `analytics`, `audit`, `cache`, `config`, `corpus`, `discovery`, `edge`, `markdown`, `output`, `page`, `plugins`, `renderers`, `semantic`, `serving`, `shared` |
| `starlight` | `config`, `integration`, `page`, `schema`, `shared` |
| `emdash` | `config`, `integration`, `page` |

`shared` and `schema` are leaves. `shared` imports nothing, and `schema` leaves its feature only
through one pinned edge (`src/schema/json.js` to `src/shared/html/canonical.js`), so the schema
code could become a package of its own with one helper copied. `integration` sits near the top
because it wires every feature into Astro; only `starlight` and `emdash`, which register `aeo()`
themselves, sit above it.

Two units are single files. `src/components.js` (unit `components`) re-exports `AeoPage` from
`page`, `AeoHead` from `semantic` and the JSON-LD components from `schema`; owned by any one of
those it would either close a cycle or let that feature import the other two. The bin entry
`src/cli/astro-aeo.js` (unit `bin`) dispatches to every command, while the `cli` feature holds
helpers that import nothing and that `audit` uses; one `cli` unit would be a cycle. Each other
root entry belongs to the feature that owns its subpath (`ENTRY_OWNERS`).

## Things that cross module boundaries without an import

Some references are invisible to a plain import graph. Each is pinned by a test.

| Mechanism | What it carries | Pinned by |
| --- | --- | --- |
| Virtual module `astro-aeo:runtime-config`, served by `src/serving/build/virtual-plugin.js` and read only by `src/serving/runtime-config.js` | The runtime snapshot (`runtimeSnapshot` in `src/integration/runtime-snapshot.js`: the serializable configuration projection, site facts, route facts, ownership flags), lazy loaders for catalogs, Markdown renderers, runtime plugins and the corpus tokenizer, the standalone Markdown sources (imported with `?raw`, leading frontmatter stripped), and the two development sources below, or `null` | `src/serving/build/virtual-plugin.test.js`; R3 allows `astro-aeo:` imports in edge-safe code |
| Virtual module `astro-aeo:dynamic-routes` | Development only: lazy imports of prerendered dynamic route modules, as a startup list or, for `devDynamicDiscovery: 'hot'`, through Astro's `virtual:astro:routes` | `test/adapters/build.test.js` asserts its sentinels are absent from every adapter bundle |
| Virtual module `astro-aeo:dev-loopback` | Development only: the loopback origin and nonce, and an import of `src/serving/dev-loopback.js` by absolute path | `test/adapters/build.test.js` (sentinels absent); R5 (no static importer of the loopback) |
| Virtual module `astro-aeo:analytics-middleware`, from `src/analytics/build/analytics-plugin.js` | Generated only when analytics is enabled (outside `astro dev`, not when a static edge plugin is configured). Its plugin also resolves `astro-aeo/middleware`, so the registered middleware becomes this module. It imports shipped files by absolute path: `src/middleware.js`, `src/serving/runtime-config.js`, `src/analytics/analytics-middleware.js`, `src/analytics/delivery.js` and, for the JSONL sink, `src/analytics/node/jsonl-sink.js` | R12 pins exactly those targets and their zones; `src/analytics/build/analytics-plugin.test.js` |
| Virtual modules `virtual:astro-aeo/starlight-options` and `virtual:astro-aeo/emdash` | The Starlight plugin's options for its route middleware; the EmDash bridge, the only module that imports `emdash`, resolved from the project root | `src/starlight/starlight.test.js`, `src/emdash/emdash.test.js` |
| `new URL('<path>', import.meta.url)` | Files read or imported by path: the fallback route entry `src/serving/fallback.js` (from `src/integration/fallback-routes.js`), `package.json`, the schemas `src/reports/contracts.js` reads by name, and the generated-module targets above | R12 (every such URL resolves; a computed one must match a tracked file); the tarball check requires every target to ship |
| Bare self-specifiers | `astro-aeo/middleware` (registered by `astro:config:setup`), `astro-aeo/starlight/route-data` (Starlight route middleware, order `post`), `astro-aeo/emdash/catalog` (the EmDash catalog module) | `src/analytics/build/analytics-plugin.test.js`, `src/starlight/starlight.test.js`, `src/emdash/emdash.test.js`; `kit/scripts/release/package-smoke.mjs` resolves `astro-aeo/middleware` in an installed consumer |
| Non-enumerable property on the integration object | `Symbol.for('astro-aeo.indexnow.prepare-input')`, defined in `src/index.js`, which the `indexnow prepare` command reads from the loaded Astro configuration | `src/integration/index-config.test.js` |

## The guard

[`test/repo/architecture.test.js`](../../../packages/astro-aeo/test/repo/architecture.test.js) parses every production
file under `src/` with the TypeScript parser, builds the import graph and runs the rules in
`architecture.rules.js` on it. Each rule also runs on small synthetic graphs in the same file, so
a rule that silently stopped matching fails there. In plain terms:

- **Zones** (R1, R2, R3, R14). An edge-safe file never references a `node:` module or a Node
  builtin, reaches only edge-safe files at run time, imports bare packages only from an allowlist
  (`turndown`, `linkedom/worker`, `astro:*`, `astro-aeo:*`, `virtual:astro-aeo/*`, plus each
  optional renderer entry's own peer), and never evaluates code or calls `import()` with a
  computed specifier. `yaml` is imported by exactly one file, dynamically.
- **Bundles** (R4, R5). Each edge provider entry reaches the shared handler, reaches fewer than
  12 files, stays inside `edge`, `output` and `shared`, and reaches no Node-zone file, middleware or
  development module. The development loopback has no static importer, and rewrite diagnostics has
  exactly its four pinned importers.
- **Features** (R6, R7, R8, R11). Run-time imports between features follow `ALLOW`, every file
  belongs to a feature, `schema` leaves its feature only through its pinned edge, every relative
  type reference names a tracked file, and a feature's `cli/` folder is imported only by the bin
  entry and files in that folder.
- **Layout and package** (R9, R10, R12, R13). The `src/` root holds only `package.json` export
  targets plus `README.md` and `tsconfig.json`. Every other file sits in a feature folder, in a
  subfolder that is a zone name or a declared sub-area, and is `.js`, `.astro`, `README.md`, or a
  `.d.ts` beside a nested entry. Old top-level folder names may not return. Module-relative URLs
  resolve, and the generated-code targets match their pins. Every `exports`, `bin` and `files`
  target exists, and the bin is executable and contains a `Usage:` block.
- **Collector sanity.** Floors on the number of files, edges and edge-safe files, and on the size
  of the middleware's closure, keep a collector that finds nothing from passing. A plain regex and
  the parser must agree on which files reference `node:`.

To change the structure on purpose, edit `architecture.config.js`: add a feature to `FEATURES`
and `ALLOW` at its place in the order, declare a subfolder in `SUB_AREAS`, or remove an allowance
that is no longer used (the guard fails on unused ones). Raise a floor when the tree grows; lower
one only when code was removed on purpose. Never loosen a pin (the closure limit, the bare-import
allowlist, the pinned importers or edges, the generated targets) just to make a change pass: each
pin protects a consumer bundle or an extraction boundary.

## Invariants that span features

- **Runtime configuration is serializable.** Middleware cannot close over integration state, so
  the configuration crosses into the server bundle as source text (`toSource` in
  `src/serving/build/serialize.js`). `runtimeConfigProjection` drops `plugins` and `analytics`
  and empties the inline renderers and sitemap options. Options that are functions still apply
  during `astro build`, and `astro:config:setup` warns that they are skipped at request time.
  Analytics configuration reaches only its generated entry.
- **Development-only code never reaches a production or adapter bundle.** The loopback transport
  and the dynamic-route loaders are reachable only through virtual modules the plugin emits in
  `astro dev`; elsewhere their sources are `null`. R4 and R5 check the source tree, and the
  adapter build test checks the built bundles for their sentinels.
- **Development dynamic-route records carry only route mechanics and lazy imports.** Never route
  props, content bodies, exception details, environment values or secrets.
- **The middleware entry is the bare specifier `astro-aeo/middleware`, registered with
  `order: 'pre'`.** Vite resolves it, and registering it must not require an adapter.
- **One diagnostics array per build, shared by identity.** `astro:build:done` creates it and keeps
  it as `state.activeDiagnostics`; `onBuildDone` receives it as `env.diagnostics`, the build
  context shares it as `ctx.diagnostics`, and the writer and the sitemap finalizer push into it.
  Stages append and never replace it. The other collections in the integration state are cleared
  in place (`.clear()`, `.length = 0`) because the finalizer and the Vite plugin hold references
  to them.
- **A direct `.md` request rewrites into the project route.** The project's middleware and
  authentication therefore apply exactly as they do to the HTML. The response keeps the project's
  status, redirects, cookies and relevant representation headers, and the middleware never falls
  through after a direct rewrite.
- **The source marker is private transport.** `AeoPage` (feature `page`) emits it only while the
  middleware's collection flag is set. The build strips it from every page unconditionally, and
  request-time responses are redacted before they are converted or forwarded, errors and opted-out
  pages included. A build that fails after Astro-AEO's step still strips it before the process
  ends ([When a build fails](../../../packages/astro-aeo/src/integration/README.md#when-a-build-fails)).
- **The build and the runtime agree on who owns the corpus.** The build decides with
  `runtimeOwnsCorpus` in `src/integration/runtime-snapshot.js`, and the runtime snapshot carries
  the facts the middleware needs (`buildOwnsCorpora`, `dynamicPagesUnreachable`), so the
  middleware declines rather than shadow emitted corpus bytes with a shorter live render.
  `robots.txt` and the domain profile depend only on configuration and are never declined.

Rules that belong to one feature live in that feature's README, for example catalogs and their
revalidation in [`src/page/README.md`](../../../packages/astro-aeo/src/page/README.md), the fallback routes in
[`src/serving/README.md`](../../../packages/astro-aeo/src/serving/README.md), and analytics delivery in
[`src/analytics/README.md`](../../../packages/astro-aeo/src/analytics/README.md).
