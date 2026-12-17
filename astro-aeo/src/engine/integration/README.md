# Getting started and how it works

Astro-AEO is an Astro integration: add it to your Astro configuration, and every build writes a Markdown copy of each page, an `llms.txt` index, an `llms-full.txt` with all your content and a sitemap beside your HTML. AI assistants and answer engines can read those files instead of picking your content out of the HTML. That makes the site ready for AI search; as with SEO, this on-site work is the first step, not the whole job.

Read this page to install the package, to see what the first build writes, and to learn what Astro-AEO does in a build, in `astro dev` and when a build fails. Nothing needs configuring: `aeo()` with no options works.

## Install

Add the package to an Astro project:

```bash
# with Astro's installer (adds the integration to your config)
npx astro add astro-aeo

# or install manually
bun add astro-aeo
# npm install astro-aeo
```

Astro-AEO requires Astro 6 or newer and Node 22.22.1 or newer. Projects on Astro 5 or Node 20 can stay on Astro-AEO 1.6.x.

If you installed manually, add the integration yourself. Set Astro's `site` as well: without it no sitemap can be generated.

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://yoursite.com',
  integrations: [aeo()],
});
```

Then build:

```bash
astro build
```

- **Starlight and EmDash sites** use [`starlightAeo()`](../../platforms/starlight/README.md) or [`emdashAeo()`](../../platforms/emdash/README.md) instead of `aeo()`. Each registers Astro-AEO with the right defaults for that framework.
- **With an AI assistant.** Paste the [setup prompt](https://github.com/ZAAI-com/Astro-AEO/blob/main/astro-aeo/docs/SETUP_PROMPT.md) into Claude Code, Cursor or a similar assistant pointed at your Astro project, and it installs and configures Astro-AEO for you. It detects Starlight and EmDash sites and sets them up with `starlightAeo()` or `emdashAeo()`.

**Installing from git.** Install from the npm registry as shown above. Astro-AEO ships as plain ESM with no build step, so pnpm can also install it straight from git. The package lives in the repository's `astro-aeo/` folder, which pnpm selects with `path:` (add a branch, tag or commit before it, as in `#main&path:/astro-aeo`):

```bash
pnpm add "github:ZAAI-com/Astro-AEO#path:/astro-aeo"
```

npm, yarn and Bun cannot install a package from a folder inside a git repository, so use the registry with them.

## Example

The [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) has two pages, `/` and `/blog/first-post/`. With `aeo()` and no options, `astro build` ends with these lines (shortened: timestamps and Astro's own lines are left out):

```text
[astro-aeo] astro-aeo: emitted 2 .md companion files
[astro-aeo] astro-aeo: planned 2 corpus artifact(s)
[@astrojs/sitemap] `sitemap-index.xml` created at `dist`
[astro-aeo/sitemap-finalizer] astro-aeo: emitted /sitemap.xml
[astro-aeo] astro-aeo: artifact registry wrote 5 artifact(s): dotmd=2, llmsFullTxt=1, llmsTxt=1, sitemapAlias=1
```

The build folder (the folder `astro build` writes, `dist`) now holds seven new files beside the two HTML pages:

```text
$ find dist -type f | sort
dist/blog/first-post.md
dist/blog/first-post/index.html
dist/index.html
dist/index.md
dist/llms-full.txt
dist/llms.txt
dist/sitemap-0.xml
dist/sitemap-index.xml
dist/sitemap.xml
```

| File | What it is | Explained on |
|---|---|---|
| `index.md`, `blog/first-post.md` | The companion of each page: its Markdown copy, at the page's URL with `.md` | [Markdown companions](../../content/markdown/README.md) |
| `llms.txt` | An index with one line per page | [llms.txt and llms-full.txt](../../content/corpus/README.md) |
| `llms-full.txt` | The content of every page in one file | the same page |
| `sitemap-index.xml`, `sitemap-0.xml` | The sitemap, written by the official `@astrojs/sitemap`, which Astro-AEO registers for you | [Sitemap](../../discovery/sitemap/README.md) |
| `sitemap.xml` | A copy of the sitemap index at the conventional path | the same page |

`dist/index.md` is the home page as Markdown:

```markdown
# Field Notes: A Blog About Static Sites

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

[Read the first post](https://www.example.com/blog/first-post/)

_Last modified: 2026-12-16_
```

`dist/llms.txt` lists both pages:

```markdown
# Field Notes: A Blog About Static Sites

## Home

- [Field Notes: A Blog About Static Sites](/index.md): Notes on building fast static sites.

## Pages

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.
```

Each eligible page (one that can be indexed and has not opted out) also gains two elements in its `<head>`: a managed Schema.org graph with a stable canonical URL, and a link to its companion. In `dist/index.html`:

```html
<script type="application/ld+json" data-astro-aeo-graph>{"@context":"https://schema.org","@graph":[{"@id":"https://www.example.com/#website","@type":"WebSite","inLanguage":"en","url":"https://www.example.com/"},{"@id":"https://www.example.com/#webpage","@type":"WebPage","description":"Notes on building fast static sites.","inLanguage":"en","name":"Field Notes: A Blog About Static Sites","url":"https://www.example.com/"}]}</script>
<link rel="alternate" type="text/markdown" href="/index.md">
```

That is everything the defaults write. `robots.txt` (`discovery.robots`), the domain profile (`site.profile`, the identity file at `/.well-known/domain-profile.json`), the URL map (`corpus.urlMap`) and the experimental schema files (`schema.corpus`) are off until you turn them on. Every option is optional, and the [configuration reference](../config/README.md) lists each one with its default.

## Check it works

```bash
astro build
npx astro-aeo audit
```

`audit` reads the build folder and reports what it finds, by category. Given no path, it finds the build folder itself (see [the build folder](../../commands/cli/README.md#the-build-folder)). For the example above:

```text
metadata
  ! [og-description-length] og:description length should be 50-200 characters (found 36): / (/)
  ! [og-description-length] og:description length should be 50-200 characters (found 34): /blog/first-post (/blog/first-post)

  discovery                100
  metadata                  90
  markdown                 100
  structured-data          100
  links                    100
  build                    100
  corpus: unknown (Corpus artifacts were not inspected.)
  internationalization: not-applicable (A multilingual inventory was not established.)
  overall (advisory)     98.33

astro-aeo audit: 0 error(s), 2 warning(s), 0 note(s) across 2 page(s) in dist
```

No errors: the build output is sound. The two warnings are about the example's own short descriptions. [Audit](../../commands/audit/README.md) explains every part of this report.

In `astro dev`, `llms.txt` and the companions are served live: open `/llms.txt` or `/index.md` on the dev server.

## How it works

Astro-AEO hooks into Astro's standard integration lifecycle, so it runs inside `astro build` and `astro dev`. It requires no separate package build step, no external service and no request to your own site over the network.

### What happens in a build

- **One set of logic.** The build and the server (`astro dev`, or a deployed server answering a request) share the same staged logic: discovery, extraction, normalization, metadata, graph, validation and artifacts.
- **One commit.** On `astro build`, the generated files and the targeted additions to your HTML (such as the two elements above) are held back until validation and the ownership checks finish. Ownership is which feature or project file may write a path. Then everything is committed atomically: all of it or none of it.
- **What is skipped.** Redirect stubs and outputs that are not HTML.

### What the dev server serves

In `astro dev`, a middleware (code that answers a request before your pages do) serves `robots.txt`, the domain profile (`/.well-known/domain-profile.json`) and the `.md` companions live, and builds `llms.txt` and the rest of the corpus (the `llms.txt` family of files) on request.

- **Dynamic routes.** `pages.devDynamicDiscovery` defaults to `'startup'`, so prerendered dynamic routes are listed in development as well. [Dynamic routes and catalogs](../../content/page/README.md#dynamic-routes-and-catalogs) says what each mode does, when a restart is needed, and how overlapping dynamic route patterns are handled.
- **Pages only a catalog can list.** Pages that render on demand, pages that exist only in a CMS and other paths whose list lives outside the project still need a `pages.catalogs` module.
- **The build output remains the source of truth.** The dev server shows a preview of it.
- **A project that redirects its own `/404`.** Astro-AEO's paths are then matched by routes that are injected in development only, so the redirect cannot intercept them. See [what changes in `astro dev` when a project redirects its own /404](../../request/serving/README.md#what-changes-in-astro-dev-when-my-project-redirects-its-own-404).

### Where last-modified dates come from

The "Last modified" line of a companion comes from `<meta property="article:modified_time">` when the page has one. Otherwise it comes from the git commit history of a static route's source file (a route without parameters, such as `src/pages/about.astro`). When git has no history for that file (git is not installed, the project is not a repository, or the file was never committed), the file's modification time on disk is used.

Emit `article:modified_time` for precise dates on content-collection pages.

## When a build fails

Astro-AEO writes nothing until its last step, which commits every file at once. Until then, two things are pending:

- **Private source markers are still in the built HTML** (`data-astro-aeo-marker`, `data-astro-aeo-head`). A marker carries a page's source and metadata from the page to the build, and it is always removed before anything is published (see [the source marker](../../content/page/README.md#source-marker)).
- **The locks of the processing cache and of IndexNow are held.**

Astro runs the end-of-build step (`astro:build:done`) of each integration one after another and stops at the first that throws. Each way a build can fail after Astro-AEO's step has started is cleaned up, and the error you see is always the original one:

- **Astro-AEO's own build step throws.** It removes the markers straight from the built HTML and releases the locks, then rethrows the original error.
- **The last step throws**, before or during the commit. That step is Astro-AEO's sitemap finalizer. It applies only the marker removals that were staged, releases the locks, then rethrows the original error.
- **An integration listed after `aeo()` throws** (your project's own, or the sitemap integration Astro-AEO adds), so the last step never runs. The Astro CLI then exits with status 1, and Astro-AEO cleans up while the process exits: it removes the markers and releases the locks of every build that did not finish. This applies to `astro build` only, never to `astro dev` or `astro preview`.

A page whose markers cannot be removed is reported as `artifact-redaction-failed`. That report never replaces the original error.

What cannot be covered:

- **An integration or adapter that fails before Astro-AEO's step runs.** Nothing was staged, so Astro-AEO has nothing to clean up, and the markers stay in the failed output.
- **A process that is killed by a signal.** No code runs. The locks free themselves, because a later build reclaims a lock whose process is gone. The markers stay in the failed output until the next build replaces it.
- **A host program that catches the build error and keeps running** (for example a script that calls Astro's `build()` and continues). The cleanup then happens only when that process exits.

<!-- generated:numbers -->

## Numbers and proof

- **Needs:** Astro 6.0.0 or newer and Node 22.22.1 or newer.
- **Runtime dependencies:** 5 (`@astrojs/sitemap`, `linkedom`, `schema-dts`, `turndown` and `yaml`).
- **Options:** 110, none required.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
- A build that fails after `onBuildDone` returned, because an integration listed after `aeo()` threw and the sitemap finalizer never ran, is cleaned up when the process exits. `onBuildDone` arms `uncommitted-builds.js` once its writer exists, only from `hooks/astro-build-done.js` (never in `astro dev` or `astro preview`). The Astro CLI then ends with `process.exit(1)`, and the `'exit'` listener aborts every writer that has not settled. The whole abort path is synchronous (file reads and writes, lock release, the manifest rewrite), because an `'exit'` listener cannot wait. A writer that settles (it committed, failed in its commit, or was aborted) disarms itself through `onSettled`. Nothing drains the set at the next `astro:config:setup`, because two builds may run in one process. [When a build fails](#when-a-build-fails) says the same for users.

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
