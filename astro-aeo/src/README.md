# Source map

`src/` is the shipped code. It holds one folder per feature, grouped into areas, and `entries/`, the
files `package.json` exports that belong in no feature folder; its root holds only this README and
`tsconfig.json`. A feature sits in `src/<area>/<feature>/` (`src/base/output/`), or directly in
`src/` when it is an area of its own (`src/discovery/`). This page is the cross-feature picture of
`astro-aeo` for someone who knows JavaScript and Astro but not this codebase. Each of the 23 feature
folders has its own README for the detail of that feature; [Features](#features) lists them. Testing
and releasing have their own pages: the [test README](../testing/README.md) and the
[release guide](../release/README.md). User documentation starts at the repository
[README](../../README.md).

A feature README has two halves. The first is the feature's documentation page for users, and
every one opens the same way: what the feature does, `## Example` with real output,
`## Check it works`, `## Options`, task sections named as questions, `## Good to know`. It holds
the code the repository README links to, because that README shows none. The second half starts
at `## Working on this code` (file map, allowed imports, invariants, tests) and is for
maintainers. The [docs site](../../bundles/docs-site/README.md) is built from the first halves
and stops at that heading, so its text is fixed.

The layout is data in [`testing/checks/architecture.config.js`](../testing/checks/architecture.config.js),
and [`testing/checks/architecture.test.js`](../testing/checks/architecture.test.js) enforces its zone,
import and layout rules (see [the guard](#the-guard)).

The repository is a pnpm workspace. The published package lives in `astro-aeo/` at the root, and
the example projects in `examples/` are workspace members that link it from the working tree.
**Paths on this page that start with `src/`, `schema/`, `fixtures/`, `release/`, `benchmarks/`,
`testing/` or `ops/` are relative to `astro-aeo/`.** `docs/`, `examples/`, `.github/`,
`.changeset/`, `action.yml` and the shared `kit/config/` bases are at the repository root.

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

`src/entries/index.js` creates one state object per `aeo()` call (`src/engine/integration/state.js`)
and wires five Astro hooks to modules in `src/engine/integration/hooks/` and
`src/engine/integration/runtime-snapshot.js`.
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

1. **`astro:config:setup`** (`hooks/config-setup.js`) resolves the configuration
   (`src/engine/config/`), warns about options that are functions and so cannot reach request time,
   and creates the plugin dispatcher with the internal semantic plugin. It decides whether to
   register `@astrojs/sitemap`, rejects a static edge plugin on a project with an adapter, and
   injects the fallback routes (`fallback-routes.js`) when an adapter is configured, or in
   `astro dev` when the project's own `/404` is a redirect. It then calls `updateConfig` to add the
   sitemap finalizer integration and the Vite plugins (the runtime-config plugin, and the analytics
   plugin when analytics is enabled), and registers the middleware with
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
   routes themselves promote the build to server output. The hook merges the catalog, renderer and
   route diagnostics into one array and calls `onBuildDone` in
   `src/engine/integration/build-done.js`, which returns the writer. The hook keeps that writer in
   the state object.

`onBuildDone` opens the processing cache (`src/base/cache/`) and the IndexNow private state, then
runs these stages in order (modules under `src/engine/integration/build-stages/` unless named
otherwise):

1. Load catalogs and keep the descriptors this build may publish (`catalogs.js`).
2. Merge Astro's concrete pages with the catalog descriptors and run the `page:discovered` plugin
   stage (`pages.js`). The list of pages that may carry a source marker is taken before that stage.
3. Collect the built HTML and run `page:extract`, `page:transform` and `page:metadata`
   (`pages.js`, through `src/content/page/build/collect.js`).
4. Create the build's one writer and stage the private deployment facts and diagnostics manifest
   (`writer.js`).
5. Build each page's semantic graph and managed head (`semantic.js`).
6. Resolve locales, alternates and versions (`pages.js`).
7. Validate graphs across pages and stage the schema corpus (`schema-corpus.js`).
8. Stage plugin artifacts (`plugin-artifacts.js`).
9. Stage `.md` companions (`src/content/markdown/build/dotmd.js`), then the edge manifest when a
   static edge provider is configured.
10. Stage `llms.txt`, `llms-full.txt` and RAG records (`src/content/corpus/build/emit-corpus.js`),
    or reserve their paths for the middleware when the runtime owns the corpus.
11. Stage the domain profile (`src/discovery/build/emit-domain-profile.js`).
12. Strip the source marker from every page that had one
    (`src/engine/integration/strip-markers.js`). This runs unconditionally, after every generator,
    so it also covers pages all generators skipped.
13. Stage the URL map (`src/discovery/build/url-map.js`).
14. Withhold stale-file deletion when the page inventory is incomplete.
15. Stage IndexNow (`indexnow.js`), run the plugins' build-complete stage, and stage build
    evidence, private RAG records and the processing cache.
16. Write the diagnostics manifest.

**The output writer.** `src/base/output/build/artifacts.js` is the single writer for everything the
build emits. In a build it runs in deferred mode: `write()` records a claim and touches no file.
Nothing reaches the disk until `commit()`, which resolves ownership between generators, plugins,
project routes, `public/` files and existing destinations, applies the validation thresholds, then
writes through `commitFileTransaction`: every write is staged before any destination is moved, and
a caught error rolls back. See [`src/base/output/README.md`](base/output/README.md).

**The sitemap finalizer.** `src/engine/integration/sitemap-finalizer.js` is a second integration,
`astro-aeo/sitemap-finalizer`, which `astro:config:setup` appends to the project's integration
list, so Astro runs its `astro:build:done` after Astro-AEO's own. It takes the retained writer,
stages `robots.txt` and the sitemap alias and validates the sitemap
(`src/discovery/sitemap/build/sitemap-finalize.js`), then calls `writer.report()`, which commits
the transaction. The commit therefore happens once, at the end of the build, after every sitemap
file exists.

## The request flow

The middleware entry is `src/entries/middleware.js`, which re-exports
`src/request/serving/middleware.js`. It reads its configuration from
`src/request/serving/runtime-config.js`, the one importer of the virtual module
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
3. A request that Astro-AEO itself issued through an in-process rewrite is recognized by a `WeakMap`
   keyed on `locals` (`src/request/serving/internal-state.js`), never by a request header. It is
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
on static projects. See [`src/request/serving/README.md`](request/serving/README.md).

### In-process rewrites

`htmlFetcher` in `src/request/serving/html-fetcher.js` loads one page's HTML for a companion, a
corpus or a plugin page handle. It calls `context.rewrite()` (on Astro 6.0 to 6.2 it uses that
version's pipeline through `next()`), and runs one load at a time per fetcher. Every use of Astro's
private request state is confined to `src/request/serving/fresh-state.js`.

### Live corpora

When the runtime owns the corpus, `serveOwnedArtifact` renders each page serially through
in-process rewrites, in a disposable request state with the caller's credentials removed. These
are anonymous fan-out requests bounded by `corpus.runtime.maxPages`. They need the disposable
request state Astro exposes from 6.3; on Astro 6.0 to 6.2 the corpus answers `503`, while build
corpora and direct `.md` requests keep working. The inventory merges concrete paths, development
dynamic-route discovery, then catalog overlays (`src/request/serving/serve/inventory.js`). Outside
development a failed page render makes the corpus answer `503` rather than publish an incomplete
list.

When the build owns the corpus and a dynamic page route exists, the runtime declines the
inventory-derived artifacts instead of shadowing the emitted bytes with a shorter live render
(`buildOwnsInventoryArtifact` in `src/request/serving/request-facts.js`). Without a dynamic page
route both answers agree, so the runtime still answers.

### The development loopback

Astro's `findRouteToRewrite` takes the first route whose pattern matches. A build can reject a wrong
candidate through `route.distURL`; a development server cannot. Overlapping dynamic route patterns
therefore break some in-process rewrites in `astro dev`, although the page renders fine over HTTP.
For that case, development re-requests the page from the address Astro reported at
`astro:server:start` (`src/request/serving/dev-loopback.js`), never from the `Host` header or any
other caller input. The request is anonymous and carries the startup nonce.

The loopback is used only in `astro dev` and only after an in-process rewrite threw. A corpus
render uses it after any recorded failure. A direct `.md` request uses it only when the render was
anonymous anyway: request headers were unavailable, the error was Astro's "no matching static
path" error, or Astro refused an on-demand route rewriting to a prerendered one.
`src/request/serving/rewrite-diagnostics.js` names the failure when the loopback cannot help.

### Static edge negotiation

A site with no adapter has no middleware at request time. The optional edge plugin emits an edge
manifest at build time, and a provider function (Cloudflare, Netlify or Vercel) in front of the
static output calls the one decision function in `src/request/edge/runtime/handler.js`. See
[`src/request/edge/README.md`](request/edge/README.md).

## Where code may run

Parts of `src/` are built into the user's server output and edge functions. A `node:` import
there does not fail in this repository's tests; it fails later, in the user's build or at the
edge. So every file under `src/` is in one of two zones, set by its path in
[`testing/checks/architecture.config.js`](../testing/checks/architecture.config.js).

- **Node zone.** A file in a Node feature (`audit`, `cache`, `cli`, `config`, `doctor`,
  `integration`, `reports`), a file below a `build/`, `cli/` or `node/` folder of any feature,
  and the entries `src/entries/index.js`, `src/entries/starlight.js` and
  `src/entries/emdash.js`. This code runs only in Node: in Astro's build and config hooks, in
  the dev server, or in the CLI. It may use anything, including `node:` modules.
- **Edge-safe.** Everything else. It is built into consumers' SSR and edge output, so it must
  not import `node:` or a Node builtin, may reach only other edge-safe files, may import only
  the allowed bare packages (`turndown`, `linkedom/worker`, `astro:*`, `astro-aeo:*`,
  `virtual:astro-aeo/*`, plus one optional peer each for `src/entries/mdx.js` and
  `src/entries/defuddle.js`), and may not use `eval`, the `Function` constructor or a computed
  `import()`.

A folder inside a feature has one of these names, or a sub-area name the config declares for
that feature (`SUB_AREAS`):

| Folder | Zone | Holds |
| --- | --- | --- |
| `build/` | Node | Build-time code |
| `cli/` | Node | A command's code. Only the bin entry and files in the same folder may import it |
| `node/` | Node | Other Node-only code, such as `src/base/shared/node/` and `src/request/analytics/node/` |
| `runtime/` | edge-safe | Request-time code |
| `components/` | edge-safe | Astro components |

The folder convention follows: put build-time code of an otherwise edge-safe feature in its
`build/` folder, Node-only helpers in `node/`, command code in `cli/`, and code for edge or server
builds in the feature folder itself or in `runtime/` or `components/`.

The declared sub-areas are `shared/html`, `shared/http`, `audit/formats`, `corpus/rag`,
`corpus/versions`, `discovery/indexnow`, `discovery/sitemap`, `doctor/fix`,
`integration/build-stages`, `integration/hooks` and `serving/serve`. A sub-area takes its zone
from its feature and from any zone folder inside it.

A violation fails `testing/checks/architecture.test.js` with one line per offender, in the form
`<rule> <file> -> <target> (<detail>)`. For example, an edge-safe file importing `node:fs` and
another reaching a build module would read:

```text
R1 src/content/markdown/example.js -> node:fs (static)
R2 src/request/serving/example.js -> src/request/serving/build/serialize.js (static, node)
```

## Which feature may import which

`ALLOW` in `architecture.config.js` lists, for each unit, the units it may import at run time.
A unit may import only the units in its row (type references are exempt). Rows follow the
config's order: each unit names only units above it, so the graph has no cycle.

| Unit | May import |
| --- | --- |
| `shared` | nothing |
| `cli` | nothing |
| `cache` | shared |
| `extract` | shared |
| `output` | shared |
| `schema` | shared |
| `renderers` | extract, shared |
| `page` | cache, extract, renderers, schema, shared |
| `semantic` | schema, shared |
| `components` | page, schema, semantic |
| `markdown` | page, shared |
| `corpus` | cache, markdown, page, shared |
| `discovery` | cache, output, shared |
| `edge` | output, shared |
| `plugins` | output, page, schema, shared |
| `serving` | corpus, discovery, extract, markdown, output, page, plugins, renderers, semantic, shared |
| `analytics` | corpus, discovery, page, serving, shared |
| `audit` | cache, cli, corpus, discovery, markdown, output, page, schema, shared |
| `reports` | cache, cli, corpus, output, page, shared |
| `doctor` | audit, cache, edge, output, shared |
| `bin` | audit, discovery, doctor, reports, shared |
| `config` | discovery, extract, output, page, shared |
| `integration` | analytics, audit, cache, config, corpus, discovery, edge, markdown, output, page, plugins, renderers, semantic, serving, shared |
| `starlight` | config, integration, page, schema, shared |
| `emdash` | config, integration, page |

The direction matters because a feature low in the table can be understood, tested and moved
without the ones above it, and a cycle would tie features together so that none of them could.
The table is exact: an allowed pair that no import uses also fails, so remove a pair when its
last import goes.

`shared` and `schema` are leaves. `shared` imports nothing, and `schema` leaves its feature only
through one pinned edge (`src/graph/schema/json.js` to `src/base/shared/html/canonical.js`), so the
schema code could become a package of its own with one helper copied. `integration` sits near the
top because it wires every feature into Astro; only `starlight` and `emdash`, which register `aeo()`
themselves, sit above it.

Two units are single files. `src/entries/components.js` (unit `components`) re-exports
`AeoPage` from `page`, `AeoHead` from `semantic` and the JSON-LD components from `schema`; owned
by any one of those it would either close a cycle or let that feature import the other two. The
bin entry `src/commands/cli/astro-aeo.js` (unit `bin`) dispatches to every command, while the `cli`
feature holds helpers that import nothing and that `audit` uses; one `cli` unit would be a cycle.
The comment on `ENTRY_OWNERS` explains both. Each other file in `src/entries/` belongs to the
feature that owns its subpath (`ENTRY_OWNERS`).

## Which area may import which

`AREA_ALLOW` in `architecture.config.js` is the same idea one level up: for each area, the areas
it may import at run time (type references are exempt), in an order where each area names only
areas above it. An area is listed by name; `discovery` is an area of its own.

| Area | May import |
| --- | --- |
| `base` | nothing |
| `graph` | base |
| `content` | base, graph |
| `discovery` | base |
| `request` | base, content, discovery, graph |
| `commands` | base, content, discovery, graph, request |
| `engine` | base, commands, content, discovery, graph, request |
| `platforms` | base, content, engine, graph |

The areas are separable for the same reason the features are: `base` and `graph` can be read, tested
and moved without the rest, and a cycle between areas would tie them together. The table is exact
too, so an allowed pair that no import uses fails and must be removed. An entry file in
`src/entries/` counts as the area of the feature that owns it. The two single-file units are left
out as sources, since R6 already limits their imports: `components` has no area of its own, and
`bin` (`src/commands/cli/astro-aeo.js`) dispatches to every command and reaches `discovery` and
`base`. When another file imports the bin entry, the edge counts by the file's location, which is
`commands`.

## Things that cross module boundaries without an import

Some references are invisible to a plain import graph. Each is pinned by a test.

| Mechanism | What it carries | Pinned by |
| --- | --- | --- |
| Virtual module `astro-aeo:runtime-config`, served by `src/request/serving/build/virtual-plugin.js` and read only by `src/request/serving/runtime-config.js` | The runtime snapshot (`runtimeSnapshot` in `src/engine/integration/runtime-snapshot.js`: the serializable configuration projection, site facts, route facts, ownership flags), lazy loaders for catalogs, Markdown renderers, runtime plugins and the corpus tokenizer, the standalone Markdown sources (imported with `?raw`, leading frontmatter stripped), and the two development sources below, or `null` | `src/request/serving/build/virtual-plugin.test.js`; R3 allows `astro-aeo:` imports in edge-safe code |
| Virtual module `astro-aeo:dynamic-routes` | Development only: lazy imports of prerendered dynamic route modules, as a startup list or, for `devDynamicDiscovery: 'hot'`, through Astro's `virtual:astro:routes` | `src/request/serving/adapter-build.adapters.test.js` asserts its sentinels are absent from every adapter build |
| Virtual module `astro-aeo:dev-loopback` | Development only: the loopback origin and nonce, and an import of `src/request/serving/dev-loopback.js` by absolute path | `src/request/serving/adapter-build.adapters.test.js` (sentinels absent); R5 (no static importer of the loopback) |
| Virtual module `astro-aeo:analytics-middleware`, from `src/request/analytics/build/analytics-plugin.js` | Generated only when analytics is enabled (outside `astro dev`, not when a static edge plugin is configured). Its plugin also resolves `astro-aeo/middleware`, so the registered middleware becomes this module. It imports shipped files by absolute path: `src/entries/middleware.js`, `src/request/serving/runtime-config.js`, `src/request/analytics/analytics-middleware.js`, `src/request/analytics/delivery.js` and, for the JSONL sink, `src/request/analytics/node/jsonl-sink.js` | R12 pins exactly those targets and their zones; `src/request/analytics/build/analytics-plugin.test.js` |
| Virtual modules `virtual:astro-aeo/starlight-options` and `virtual:astro-aeo/emdash` | The Starlight plugin's options for its route middleware; the EmDash bridge, the only module that imports `emdash`, resolved from the project root | `src/platforms/starlight/starlight.test.js`, `src/platforms/emdash/emdash.test.js` |
| `new URL('<path>', import.meta.url)` | Files read or imported by path: the fallback route entry `src/request/serving/fallback.js` (from `src/engine/integration/fallback-routes.js`), `package.json`, the schemas `src/commands/reports/contracts.js` reads by name, and the generated-module targets above | R12 (every such URL resolves; a computed one must match a tracked file); the tarball check requires every target to ship |
| Bare self-specifiers | `astro-aeo/middleware` (registered by `astro:config:setup`), `astro-aeo/starlight/route-data` (Starlight route middleware, order `post`), `astro-aeo/emdash/catalog` (the EmDash catalog module) | `src/request/analytics/build/analytics-plugin.test.js`, `src/platforms/starlight/starlight.test.js`, `src/platforms/emdash/emdash.test.js`; `release/package-smoke.mjs` resolves `astro-aeo/middleware` in an installed consumer |
| Non-enumerable property on the integration object | `Symbol.for('astro-aeo.indexnow.prepare-input')`, defined in `src/entries/index.js`, which the `indexnow prepare` command reads from the loaded Astro configuration | `src/engine/integration/index-config.test.js` |

## The guard

[`testing/checks/architecture.test.js`](../testing/checks/architecture.test.js) parses every production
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
- **Areas** (R15). Run-time imports between areas follow `AREA_ALLOW`, which is acyclic and
  exact: an allowance no import uses fails. Type references are exempt, an entry file counts as
  the area of its owner feature, and the `components` and `bin` units are not sources.
- **Layout and package** (R9, R10, R12, R13). The `src/` root holds only `README.md` and
  `tsconfig.json`, and `src/entries/` holds exactly the `default` and `types` export targets
  that sit in no feature folder, with no subfolder and no test. Every other folder directly
  under `src/` is an area of `AREAS`: a feature sits in `src/<area>/<feature>/`, or in
  `src/<feature>/` when it is its own area, and an area that groups features holds only their
  folders. Every other file sits in a feature folder, in a subfolder that is a zone name or a
  declared sub-area, and is `.js`, `.astro`, `README.md`, or a `.d.ts` beside a nested entry.
  Old top-level folder names may not return. Module-relative URLs
  resolve, and the generated-code targets match their pins. Every `exports`, `bin` and `files`
  target exists, and the bin is executable and contains a `Usage:` block.
- **Collector sanity.** Floors on the number of files, edges and edge-safe files, and on the size
  of the middleware's closure, keep a collector that finds nothing from passing. A plain regex and
  the parser must agree on which files reference `node:`.

To change the structure on purpose, edit `architecture.config.js` as
[Adding a file](#adding-a-file) describes.

## Invariants that span features

- **Runtime configuration is serializable.** Middleware cannot close over integration state, so the
  configuration crosses into the server build as source text (`toSource` in
  `src/request/serving/build/serialize.js`). `runtimeConfigProjection` drops `plugins` and
  `analytics` and empties the inline renderers and sitemap options. Options that are functions still
  apply during `astro build`, and `astro:config:setup` warns that they are skipped at request time.
  Analytics configuration reaches only its generated entry.
- **Development-only code never reaches a production or adapter build.** The loopback transport
  and the dynamic-route loaders are reachable only through virtual modules the plugin emits in
  `astro dev`; elsewhere their sources are `null`. R4 and R5 check the source tree, and the
  adapter build test checks the build output for their sentinels.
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
  ends ([When a build fails](engine/integration/README.md#when-a-build-fails)).
- **The build and the runtime agree on who owns the corpus.** The build decides with
  `runtimeOwnsCorpus` in `src/engine/integration/runtime-snapshot.js`, and the runtime snapshot
  carries the facts the middleware needs (`buildOwnsCorpora`, `dynamicPagesUnreachable`), so the
  middleware declines rather than shadow emitted corpus bytes with a shorter live render.
  `robots.txt` and the domain profile depend only on configuration and are never declined.

Rules that belong to one feature live in that feature's README, for example catalogs and their
revalidation in [`src/content/page/README.md`](content/page/README.md), the fallback routes in
[`src/request/serving/README.md`](request/serving/README.md), and analytics delivery in
[`src/request/analytics/README.md`](request/analytics/README.md).

## Entry files

Every `package.json` export that points into `src/`. An export that belongs in no feature
folder sits in `src/entries/` with its hand-written declaration beside it (the MDX and Defuddle
adapters share `adapters.d.ts`); TypeScript reads a `.d.ts` instead of the `.js` it sits beside.
The owner of an entry in `src/entries/` comes from `ENTRY_OWNERS`; a nested entry belongs to the
feature folder it sits in.

| Subpath | File | Types | Owner | Zone |
| --- | --- | --- | --- | --- |
| `astro-aeo` | `src/entries/index.js` | `src/entries/index.d.ts` | integration | Node |
| `astro-aeo/components` | `src/entries/components.js` | `src/entries/components.d.ts` | components (a unit of its own) | edge-safe |
| `astro-aeo/page` | `src/entries/page.js` | `src/entries/page.d.ts` | page | edge-safe |
| `astro-aeo/content` | `src/entries/content.js` | `src/entries/content.d.ts` | page | edge-safe |
| `astro-aeo/extract` | `src/entries/extract.js` | `src/entries/extract.d.ts` | extract | edge-safe |
| `astro-aeo/schema` | `src/entries/schema.js` | `src/entries/schema.d.ts` | schema | edge-safe |
| `astro-aeo/middleware` | `src/entries/middleware.js` | `src/entries/middleware.d.ts` | serving | edge-safe |
| `astro-aeo/mdx` | `src/entries/mdx.js` | `src/entries/adapters.d.ts` | renderers | edge-safe |
| `astro-aeo/defuddle` | `src/entries/defuddle.js` | `src/entries/adapters.d.ts` | renderers | edge-safe |
| `astro-aeo/analytics` | `src/entries/analytics.js` | `src/entries/analytics.d.ts` | analytics | edge-safe |
| `astro-aeo/edge` | `src/entries/edge.js` | `src/entries/edge.d.ts` | edge | edge-safe |
| `astro-aeo/edge/cloudflare` | `src/request/edge/cloudflare.js` | `src/request/edge/cloudflare.d.ts` | edge | edge-safe |
| `astro-aeo/edge/netlify` | `src/request/edge/netlify.js` | `src/request/edge/netlify.d.ts` | edge | edge-safe |
| `astro-aeo/edge/vercel` | `src/request/edge/vercel.js` | `src/request/edge/vercel.d.ts` | edge | edge-safe |
| `astro-aeo/starlight` | `src/entries/starlight.js` | `src/entries/starlight.d.ts` | starlight | Node |
| `astro-aeo/starlight/route-data` | `src/platforms/starlight/route-data.js` | none | starlight | edge-safe |
| `astro-aeo/emdash` | `src/entries/emdash.js` | `src/entries/emdash.d.ts` | emdash | Node |
| `astro-aeo/emdash/catalog` | `src/platforms/emdash/catalog.js` | none | emdash | edge-safe |

The bin `astro-aeo` is `src/commands/cli/astro-aeo.js`. It is a dependency unit of its own (`bin`),
apart from the helpers beside it in `src/commands/cli/`, and `src/entries/components.js` is a unit
of its own too (`components`); [Which feature may import which](#which-feature-may-import-which)
says why. The other exports point into `schema/` (generated JSON schemas) and `package.json`.

## Features

| Folder (below `src/`) | Purpose | Zone |
| --- | --- | --- |
| [`base/cache`](base/cache/README.md) | Incremental processing cache, private build evidence, diagnostics manifest | Node |
| [`base/output`](base/output/README.md) | The build's single artifact writer, ownership ledger and file transaction | edge-safe, except `build/` |
| [`base/shared`](base/shared/README.md) | Small helpers any feature may use; imports no feature | edge-safe, except `node/` |
| [`commands/audit`](commands/audit/README.md) | Audit engine, rule registry, validator, and the `audit` command with its report formats | Node |
| [`commands/cli`](commands/cli/README.md) | The `astro-aeo` bin entry and the formatting, I/O and CSP helpers its commands share | Node |
| [`commands/doctor`](commands/doctor/README.md) | `astro-aeo doctor` and `astro-aeo fix` | Node |
| [`commands/reports`](commands/reports/README.md) | Read-only `astro-aeo report` data reports | Node |
| [`content/corpus`](content/corpus/README.md) | `llms.txt`, `llms-full.txt`, chunks, manifests, versions and RAG records | edge-safe, except `build/` |
| [`content/extract`](content/extract/README.md) | Turns rendered HTML into Markdown: selectors, DOM passes, Turndown | edge-safe |
| [`content/markdown`](content/markdown/README.md) | `.md` companions and the alternate link tag | edge-safe, except `build/` |
| [`content/page`](content/page/README.md) | Page model: per-page options, `AeoPage`, sources, catalogs, build collection | edge-safe, except `build/` |
| [`content/renderers`](content/renderers/README.md) | Source-aware Markdown renderers and the MDX and Defuddle adapters | edge-safe, except `build/` |
| [`discovery`](discovery/README.md) | `robots.txt`, domain profile, crawler registry, URL map, sitemap, IndexNow | edge-safe, except `build/`, `cli/` |
| [`engine/config`](engine/config/README.md) | Resolves and validates configuration, including the removed 1.0 keys | Node |
| [`engine/integration`](engine/integration/README.md) | The Astro integration: hooks, build stages, fallback routes | Node |
| [`graph/schema`](graph/schema/README.md) | Schema.org graph API, JSON-LD components, Google profile checks | edge-safe |
| [`graph/semantic`](graph/semantic/README.md) | `AeoHead` and the managed head metadata and graph | edge-safe |
| [`platforms/emdash`](platforms/emdash/README.md) | EmDash CMS integration and its catalog | edge-safe (entry `src/entries/emdash.js` is Node) |
| [`platforms/starlight`](platforms/starlight/README.md) | Starlight plugin | edge-safe (entry `src/entries/starlight.js` is Node) |
| [`request/analytics`](request/analytics/README.md) | Opt-in request analytics: observation middleware, delivery, the JSONL sink | edge-safe, except `build/`, `node/` |
| [`request/edge`](request/edge/README.md) | Static edge negotiation: the build plugin and the Cloudflare, Netlify and Vercel handlers | edge-safe, except `build/` |
| [`request/plugins`](request/plugins/README.md) | Plugin API: validation, stages, build and request-time dispatch | edge-safe, except `build/` |
| [`request/serving`](request/serving/README.md) | Request-time middleware: `.md` companions, negotiation, owned artifacts | edge-safe, except `build/` |

Most feature READMEs are user documentation first, and they ship in the npm package. `output`
and `shared` have no user-facing behavior, so their READMEs are for maintainers only. Those two
and this page are excluded from the package (`files` in `package.json`).

## Adding a file

1. Put the file in the feature folder that owns the behavior. Build-time, command and other
   Node-only code goes in that feature's `build/`, `cli/` or `node/` folder; request-time code
   stays outside them.
2. Put its test beside it as `<name>.test.js`. Name it `*.e2e.test.js` if it runs `astro build`,
   `*.dev.test.js` if it starts `astro dev`, and `*.ssr.test.js` if it builds and boots an
   adapter server. A build of a whole site goes in the feature that runs the build
   (`src/engine/integration/`), repository checks in `testing/checks/`.
   [`testing/README.md`](../testing/README.md) lists the projects that collect each kind.
3. Update nothing else if the folder already exists and the imports fit the table above. Run
   `pnpm test testing/checks/architecture.test.js`; each failure names its rule (`R1` to `R15`), the
   file and the import.

Edit `architecture.config.js` only when the structure really changes:

| Change | Update |
| --- | --- |
| New import between two features | Add the pair to `ALLOW`, if the direction is right; if the features sit in different areas, the area pair to `AREA_ALLOW` too |
| New subfolder name inside a feature | `SUB_AREAS` for that feature |
| New feature | Its area's row in `AREAS` (or a row of its own), an `ALLOW` row in dependency order, `NODE_FEATURES` if it is Node-only, and a README |
| New area | A row in `AREAS` and one in `AREA_ALLOW` in dependency order, and the feature table above |
| New entry file (a subpath no feature folder holds) | It goes in `src/entries/` and must be an export target: `package.json` `exports`, an `ENTRY_OWNERS` row, its declaration beside it, and `NODE_ENTRIES` if it is Node-only. Nothing else may sit at the `src/` root |
| Many files added | Optionally raise `FLOORS`, the minimum counts that stop a broken collector from passing |

Raise a floor when the tree grows; lower one only when code was removed on purpose. Never loosen a
pin (the closure limit, the bare-import allowlist, the pinned importers or edges, the generated
targets) just to make a change pass: each pin protects a consumer's build output or an extraction
boundary.
