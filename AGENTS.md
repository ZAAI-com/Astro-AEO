# AGENTS.md

Guide for coding agents working on this repository. Use `README.md` for the user-facing feature
and configuration reference. Keep this file focused on architecture, invariants, and development
workflow.

## What this is

`astro-aeo` is an Astro integration, validator CLI, and set of JSON-LD components. It ships as
plain ESM with no package build step.

- At build time it turns eligible rendered pages into `.md` companions and can emit `llms.txt`,
  `llms-full.txt`, `robots.txt`, `/.well-known/domain-profile.json`, a URL map, and a sitemap
  alias. When a project page route renders on demand, middleware owns the corpus paths so
  request-time pages can be included. Adapter presence alone does not transfer ownership:
  Astro-AEO's own injected fallback routes promote the build to server output.
- At request time its pre-middleware serves eligible `.md` companions, content negotiation, and
  enabled text artifacts. Static sites still receive ordinary files for their build-time output.

## Architecture

- `src/index.js` is the integration entry. It retains resolved configuration and site facts and
  wires exactly these hooks: `astro:config:setup`, `astro:server:start`, `astro:config:done`,
  `astro:routes:resolved`, and `astro:build:done`. `astro:server:start` exists only to
  record the development server's bound address for the development rewrite fallback.
- `src/config/config.js` resolves defaults, validates nested keys through `CONFIG_SHAPE`, and
  resolves site metadata. `src/config/config-removed.js` owns the 1.0 keys removed in 2.0 through
  `LEGACY_MOVES`: `assertNoRemovedKeys` runs first in `resolveConfig` and throws one
  `AeoConfigError` naming every removed path with its canonical path and a paste-ready block.
  The migration-doc check covers the same table. `src/shared/object-path.js` holds the shared
  plain-object helpers.
- `src/integration/build-done.js` orchestrates collection and generators.
  `src/output/build/artifacts.js` is the single output writer and arbitrates collisions with other
  generators, project routes, `public/`, and existing destinations. Keep its policies and
  user-visible messages stable.
- Catalog modules are preflighted in `astro:config:done`, before Vite creates the server graph.
  A catalog that cannot load is omitted, warns, and records a diagnostic instead of breaking the
  consumer build or server startup. Static builds receive concrete prerendered
  `getStaticPaths()` paths from Astro. Development corpora lazily evaluate those route modules.
  Catalogs remain necessary for on-demand, CMS-only, synthetic, and other externally inventoried
  paths, and overlay matching automatic descriptors with exact source and metadata. The
  integration never crawls the site or parses content directories to discover routes.
- `src/page/build/collect.js` normalizes rendered build output after concrete routes and catalog
  descriptors are merged.
  `src/cache/diagnostics.js` writes the versioned, sanitized
  `.astro/aeo-cache/diagnostics-v1.json` manifest without copying source or rendered content.
- Source-agnostic logic shared by build and runtime lives in the edge-safe files of each feature.
  `src/page/page-model.js` performs the single normalization step and returns either an
  `AeoPage` record or a named skip reason. `src/extract/`, `src/page/page-meta.js`,
  `src/shared/match.js`, and the Markdown and `render-*.js` modules in `src/markdown/`,
  `src/corpus/` and `src/discovery/` own extraction, metadata, matching, and output strings.
- `src/serving/build/virtual-plugin.js` transports the runtime snapshot because middleware cannot close over integration
  state. It creates lazy catalog and development dynamic-route loaders plus a `?raw` registry that
  carries standalone Markdown source into server bundles after stripping only leading
  frontmatter. Startup discovery uses the public route snapshot; experimental hot discovery uses
  Astro's private route module and must never enter production or adapter bundles.
- Astro's `findRouteToRewrite` commits to the first route whose pattern matches and can
  only reject a wrong candidate through `route.distURL`, which a build populates and a
  development server does not. Overlapping dynamic route patterns therefore break
  in-process rewrites in `astro dev`. `src/serving/dev-loopback.js` re-requests the
  affected page from the address Astro reported at `astro:server:start`, and
  `src/serving/rewrite-diagnostics.js` names the failure when that is unavailable. Both
  are development-only and must never reach a production or adapter bundle; the adapter
  build test asserts their sentinels are absent.
- `src/middleware.js` and `src/serving/serve.js` implement request-time artifacts. A
  direct `.md` request rewrites into the underlying project route, so application middleware and
  authentication apply as they do to HTML. Preserve the project's status, redirects, cookies,
  and relevant representation headers, and never fall through after a direct rewrite.
- Live corpora render known pages serially through trusted in-process rewrites with caller
  credentials removed. They are anonymous fan-out requests, bounded by `corpus.runtime.maxPages`,
  and require Astro 6.3 or newer for disposable per-page request state. Astro 6.0 through
  6.2 must fail closed with `503`; build corpora and direct authenticated `.md` requests remain
  supported. Their shared inventory merges concrete paths, automatically discovered development
  paths, then catalog overlays. Dynamic discovery is aggregate-corpus-only, never cached between
  development requests, and discards `getStaticPaths()` props immediately.
- `src/page/AeoPage.astro` lets a page provide exact authored Markdown and metadata from
  `defineAeoPage`. Its internal marker is emitted only during collection. Marker removal is an
  unconditional pass independent of generators at build time. Collected responses are also
  stripped before conversion or forwarding, including errors and opted-out pages.
- `src/components.js` exports `AeoPage`, `AeoHead` (`src/semantic/`) and the 14 JSON-LD
  components in `src/schema/components/`. `src/audit/validate.js` and
  `src/audit/cli/validate-report.js`, entered through `src/cli/astro-aeo.js`, implement the
  validator.
- `src/audit/` is the 1.4 audit engine (in the Node zone, so never imported by edge-safe
  code). `rules.js` is the immutable registry: a `ruleId` is an existing `code` verbatim,
  and its completeness test fails when any emitter gains a code the registry lacks. `site-rules.js`
  runs over `PageFacts`, which `local.js` (a build directory), `live.js` (an anonymous, origin
  allowlisted crawl) and `build.js` (`validation.onBuild: 'recommended'`) each produce. `report.js`
  builds the deterministic `AuditReportV1`; `src/audit/cli/audit.js` and `src/audit/cli/formats/`
  only parse flags and render. `validate` and `ValidateResult` are frozen: new checks go to `audit`.

- `src/starlight.js` is a Starlight plugin that registers `aeo()` itself and uses only Starlight's
  public plugin and route-data APIs; it never imports Starlight, so the peer stays optional.
  `src/starlight/route-data.js` is route middleware inside the consumer's SSR bundle (the
  architecture guard keeps `src/starlight/` edge-safe). It writes an `inferred` marker only under the collection flag, and
  `readMarker` prefers an authored marker over an inferred one. `src/starlight/markdown.js` converts
  source line by line and returns a fallback, never partial output, for anything it would have to
  evaluate. Its fixtures are Astro 7 only and declare their dependencies so Vite bundles Starlight.
  The native plugin declares the public `/[...slug]` docs route shape through
  `src/integration/content-routes.js`, so its external page routes participate in corpus ownership without
  opting unrelated integration routes in. Explicit versions use public route IDs and configured
  prefixes, not private upstream state. Inferred route-version and fallback facts survive an
  authored source marker; untranslated fallback pages keep companions but leave the locale corpus.

- `src/analytics.js` is the node-free public observation/delivery API. Enabled analytics
  generates a separate middleware entry through `src/analytics/build/analytics-plugin.js`; the
  ordinary runtime projection excludes its configuration and imports. The request-time modules of
  `src/analytics/` (outside its `build/` and `node/` folders) observe only
  public GET/HEAD responses and reads only User-Agent among request headers. Internal rewrite,
  collection and loopback state stays owned by the original middleware. Delivery never reads
  a visitor response body or changes its identity. `src/analytics/node/jsonl-sink.js` enters only
  generated Node/development/preview modules, never an edge-safe import closure. Provider
  handlers accept observers explicitly, not through integration-installed deployment handlers.

- `src/emdash.js` is the EmDash integration: it registers `aeo()` itself with EmDash defaults and
  serves `virtual:astro-aeo/emdash`, the only module that imports `emdash`. That bridge resolves from
  the project root, so the peer stays optional. `src/emdash/catalog.js` (the `astro-aeo/emdash/catalog`
  subpath) lazily imports the bridge: the native build pass cannot load it and lists nothing, while
  the server bundle reads EmDash's public plugin read API over EmDash's own database connection.
  `inventory.js` and `url-pattern.js` are pure and mirror EmDash's sitemap rules and URL patterns. The
  architecture guard keeps `src/emdash/` edge-safe. The `emdash` and `emdash-<template>` recipes need a seeded
  database and a running server, so `test/recipes/emdash.test.js` builds and checks each one once.
  `emdash-cloudflare` runs in workerd through `astro preview`; the harness seeds Miniflare's local
  D1 file with EmDash's CLI after the first request creates it, then waits one `revalidate` window.

- Static edge negotiation is for sites with no adapter. `src/edge/` holds the provider plugin
  factories and re-exports the handlers; `src/edge/runtime/handler.js` is the one decision function
  and `cloudflare-handler.js`, `netlify-handler.js` and `vercel-handler.js` beside it only adapt a
  host to it. All of it is bundled into an
  edge runtime, so the architecture guard keeps it edge-safe and pins each provider's import closure.
  The edge plugin registers no hook: `src/index.js` recognizes its `astroAeoEdge` field, gates on the raw
  `astroConfig.adapter` plus `hasOnDemandProjectPage` (never `serverOutput`, which any adapter turns
  on), and `build-done` writes the manifest as the core artifact `edgeManifest`. Its body comes from a
  `produce` callback the deferred writer runs after ownership resolution and before anything hashes
  it. That callback is core only: plugin envelopes keep a string body. `test/contracts/accept.js` is
  the single Accept table for the middleware, the handlers and the workerd suite (`test:edge`).
- `src/corpus/rag/rag-records.js` shares the indivisible Markdown planner and corpus tokenizer. RAG records
  use published Markdown, stable canonical/locale/version IDs, measured tokens and content hashes.
  The corpus planner completes fallback across versions before `rag:record` hooks run.
  Custom count failure on replacement metadata restarts all families/versions and revalidates hooks.
  Replacements enrich flat metadata only; text changes precede chunk planning in `page:transform`.
  `src/corpus/rag/build/rag-store.js` stages opt-in private content separately from sanitized snapshot/trace evidence,
  with `0600` files and the shared build digest. Public RAG and gzip use the ordinary output writer.
- `src/cache/deployment-facts.js` stages the private `.astro/aeo-cache/deployment-v1.json` (mode
  `0o600`): output mode, adapter name, base, build format, trailing slash, negotiation mode, edge
  provider and an ownership digest. Names and modes only, never a path or an environment value.

- `src/doctor/doctor.js` reports `configured`, `missing`, `conflicting` or `unverified`. Local files never
  earn `configured`: only the `--url` probe does, and a probe result replaces the local reading. Its
  Markdown MIME check calls the same editors as `src/doctor/fix/`, so the two commands cannot disagree, and
  its probe uses `src/shared/http/accept-contract.js`, the table the middleware and edge handlers are tested
  against (`test/contracts/accept.js` re-exports it). `src/doctor/fix/` is a dry run unless `--write`, edits
  exactly one file, refuses anything ambiguous, malformed, symlinked or outside the project, and
  backs the original up under `.astro/aeo-backups/<UTC timestamp>/` through `commitFileTransaction`.
- `src/reports/run-report.js` dispatches bounded, read-only data reports under `src/reports/`; it
  never executes consumer configuration. `src/audit/cli/validate-report.js` preserves the frozen validator
  formatting, and callers import it directly. Shipped data contracts validate report inputs;
  `kit/scripts/schema/report-schemas.mjs` owns generated report/snapshot/trace schemas. Graph HTML uses
  inert escaped data, local DOM controls, complete no-JS tables and exact script/style CSP
  hashes. `src/cli/csp.js` also protects audit HTML. RAG content exports stay separate
  from content-free evidence; missing runtime inventory must be disclosed.
- Audit regions identify audited rendered HTML or companions, never inferred author source. Readiness-v2
  excludes unknown/inapplicable checks. Live discovery is explicit and bounded; unvisited page targets
  remain unknown. Action exports share one audit observation.
- `action.yml` is a composite action that runs the project's installed CLI. Inputs reach the shell
  only as environment variables, and the exit status is reported after the SARIF upload.
  `recipes/` are complete projects outside the published folders; `test:recipes` builds each one
  and requires an audit with no errors.

### Runtime invariants

- Edge-safe code (every file under `src/` outside the Node zone, which
  `test/repo/architecture.config.js` defines as the features in `NODE_FEATURES`, any `build/`,
  `cli/` or `node/` folder of a feature, and the entries in `NODE_ENTRIES`) may not import `node:`
  modules or reach modules that do. The architecture guard (`test/repo/architecture.test.js`) enforces this because these
  modules enter consumer SSR and edge bundles. Keep runtime imports lightweight.
- Astro blanks request headers and query strings for prerendered routes. Content negotiation is
  therefore on-demand only; direct `.md` requests are handled separately and work on static
  projects.
- The middleware entrypoint stays the bare specifier `astro-aeo/middleware`, registered with
  `order: 'pre'`. Vite resolves it. `addMiddleware` itself must not introduce an adapter
  requirement.
- Astro exposes `injectRoute` only in `astro:config:setup` and has no `removeRoute`, so the
  injected fallback routes are unavoidably a superset of what a build turns out to need. The one
  case injection can rule out is an exact artifact path the project routes itself: no route is
  resolved yet, but the page file is on disk, and injecting there would make Astro warn that a
  static route is defined twice and could hand the request to the fallback's 404. When the
  build owns the corpus, the runtime declines the inventory-derived artifacts (`llms.txt`,
  `llms-full.txt`, the corpus paths, and the schema graph and map) instead of shadowing the
  emitted bytes with a shorter live render. It declines only when a dynamic page route exists,
  because otherwise both answers agree and declining would only cost a working response.
  `robots.txt` and the domain profile are pure functions of configuration, so they never diverge
  and are never declined. `astro dev` receives the same routes, adapter or not, when the project
  routes its own `/404` to a redirect: Astro resolves a redirect route before middleware dispatch,
  so those projects reach no middleware for any artifact path. Anything else at `/404` dispatches
  middleware, so nothing is injected and development keeps its in-process rewrites. Keep that gate
  separate from the adapter flag that promotes a build to server output. Development injection
  prerenders every exact artifact path, because Astro forbids an on-demand route from rewriting to
  a prerendered page; a dynamic pattern has to stay on demand or Astro never dispatches it, and
  `src/middleware.js` answers that forbidden rewrite through the development loopback.
- Outside development a server lists each catalog once per process, unless the catalog sets
  `revalidate`. `runtimeCatalogPagesFor` then keeps one listing per loader, shares a listing in
  flight, and re-merges (and re-warns) only when a listing changed. A revalidating catalog whose
  first listing fails retries on its next use; one whose refresh fails keeps its last listing and
  retries after another window. Refreshing a listing that once succeeded never blocks a request:
  the last inventory is served until the fresh one merges. `pendingRuntimeCatalogRefresh` exposes
  that background refresh, and the middleware hands it to `locals.cfContext.waitUntil`, because
  workerd cancels a finished request's leftover work and the refresh would never settle. Keep the
  one-entry, last-origin cache for catalogs without `revalidate`.
- Runtime configuration must remain serializable. Function options apply during builds but cannot
  cross the virtual-module boundary; keep warnings and fallbacks explicit.
- Development dynamic-route records carry only route mechanics and lazy module imports. Never
  serialize route props, content bodies, exception details, environment values, or secrets.
  `getStaticPaths()` evaluation must remain deterministic, path-safe, and isolated from ordinary
  HTML, direct `.md`, robots, and domain-profile requests.

## Package conventions

- Use plain ESM JavaScript with `// @ts-check` and JSDoc. The published folders are `src` and
  `schema`, so every shipped source file must run as published and
  remain installable from a git dependency.
- Public declarations are hand-written in fifteen files: `src/index.d.ts`,
  `src/components.d.ts`, `src/page.d.ts`, `src/extract.d.ts`, `src/analytics.d.ts`,
  `src/middleware.d.ts`, `src/schema.d.ts`, `src/adapters.d.ts`, `src/content.d.ts`,
  `src/starlight.d.ts`, `src/emdash.d.ts`, `src/edge.d.ts`, and the three provider-specific declarations under
  `src/edge/`. Provider subpaths must declare only the runtime exports they actually provide. Update declarations
  and consumer type tests with their code.
- There are five runtime dependencies: `@astrojs/sitemap`, `turndown`, `linkedom` via
  `linkedom/worker`, the type-only Schema.org vocabulary package `schema-dts`, and `yaml`. `yaml`
  exists for one reason: `astro-aeo fix` edits `render.yaml` in place, and only a document-level
  YAML API keeps a project's comments, anchors and key order. It is loaded by a dynamic `import()`
  in `src/doctor/fix/render-yaml.js` and nowhere else; the architecture guard's bare-import rules keep it
  and every other new package out of the bundled runtime code. Do not add another without a
  comparably strong reason.
- House style forbids em dashes. Use a colon, comma, or parentheses.
- Contributor tooling uses pnpm 11 and requires Node 22.23.4 or newer (Astro 7.4's floor; pnpm 11
  alone needs 22.13). The published package must continue to run on Node 22.22.1 or newer and
  Astro 6 or newer (the floor `sitemap` 10 declares through `@astrojs/sitemap`). CI installs
  dependencies with a newer Node before switching down for the Node 22.22.1 floor checks. That leg
  first pins Astro 6 and Vite 7, because Astro 7.4 raised its own Node floor to 22.23.4.

## Tests and compatibility

- Vitest tests are colocated as `*.test.js`; add or update tests with every behavior change.
  `pnpm test` runs unit, CLI, and static-build tests in the `unit` project. All seven Vitest
  projects live in `kit/config/vitest.config.js`; every caller passes `--config` and `--project`.
- Every Vitest run executes `test/setup/clear-processing-caches.js` first. Fixture and recipe builds
  import the working tree, but the processing cache keys on the package version, so a warm cache
  would hide extractor edits. It deletes only `processing-v1`, never the rest of `aeo-cache`.
- Name a `unit`-project test that shells out to `astro build` `*.e2e.test.js`, so the
  slow build suites stay recognizable. The Node compatibility job runs them on every Node leg.
- `*.dev.test.js` belongs to `pnpm run test:dev`; `*.ssr.test.js` belongs to
  `pnpm run test:ssr`. Adapter tests live under `test/adapters/` and use their dedicated build and
  runtime projects. Any build-spawning test must own its fixture root because files run in parallel.
- `test/fixtures/golden/config-compat` proves two things: its 1.0-spelled config fails and names every key,
  and its canonical build is byte-identical to `expected-1.6.json`, which the published 1.6.1
  release produced. Keep both configs aligned, and never regenerate `expected-1.6.json` from the
  current implementation. `test/fixtures/golden/golden-1.0/expected.json` is frozen output from the actual 1.0
  release, built now from a config translated into canonical keys; do not refresh it from the
  current implementation. Its test protects the artifact set across Astro majors and
  byte identity on the Astro major that produced it.
- `pnpm run typecheck` checks source JSDoc with the current compiler through `src/tsconfig.json`,
  which extends `kit/config/tsconfig.base.json`. `pnpm run test:types` checks the published
  exports and declarations through `test/fixtures/consumers/types-consumer` on TypeScript 5.5.
- `pnpm run test:adapters` builds Node, Cloudflare, Deno, Vercel, and Netlify fixtures and runs the
  local request contract for Node, workerd, Deno, and Bun. Bun serves the Node fixture's build
  (Astro has no official Bun adapter). Deno and Bun are pinned exactly in `.tool-versions` and
  checked by `kit/scripts/checks/check-runtime-version.mjs`. Vercel and Netlify are build and artifact
  checks only.

## Development commands

```bash
pnpm install
pnpm test
pnpm run test:watch
pnpm run test:dev
pnpm run test:ssr
pnpm run test:adapters
pnpm run test:edge
pnpm run test:recipes
pnpm run benchmark:audit
pnpm run typecheck
pnpm run test:types
pnpm run test:types:js
pnpm run benchmark:projects
pnpm run schema:check
pnpm run demo:dev
pnpm run demo:build
pnpm run demo:validate
pnpm run release:check
pnpm run compat:report
```

`pnpm run release:check -- --quick` runs schema and migration-doc freshness, Changeset coverage,
release metadata, both type checks, the default suite, packed-tarball inspection (contents derived
from every `exports` and `bin` target and the files they reach, through
`kit/scripts/lib/import-closure.mjs`, with tests, tooling and untracked files forbidden), and the
compatibility check against the previous release. The full gate additionally runs dev, SSR,
adapter, package-install, bundle-baseline, and performance checks. `kit/scripts/release/compatibility-report.mjs`
diffs exports, declarations, schema paths, CLI commands, audit rule IDs and artifact owners with
the previous tag and fails on any removal its `EXPECTED_REMOVALS` does not list. `--compat-report`
(or `pnpm run compat:report`) writes the report under `docs/release-evidence/`.

## Configuration, schema, and releases

- When adding or changing configuration, keep `src/config/config.js`, `CONFIG_SHAPE`,
  `kit/scripts/schema/schema-definition.mjs`, the applicable declarations, README configuration docs,
  CHANGELOG, tests, and `test/fixtures/consumers/types-consumer/consumer.ts` aligned. Run
  `pnpm run schema:generate`; never hand-edit `schema/astro-aeo.schema.json`.
- Keep `ResolvedAstroAeoConfig` and its consumer reads current. Both typecheck projects use
  `skipLibCheck`, so assertions placed only inside a declaration file are not drift guards.
- Generators read canonical paths only. `LEGACY_MOVES` records the 1.0 keys removed in 2.0 and
  does not grow; a future rename needs its own deprecation cycle and major release.
- Published behavior, configuration, types, generated output, or runtime compatibility changes
  require `pnpm changeset`. Documentation, tests, and internal maintenance may use an empty
  Changeset only when CI explicitly requires one. Versioning consumes Changesets before the
  numeric release tag is created.
- Before handoff, run checks proportional to the change, then use the quick release check for a
  broad local gate. The tag workflow adds strict tag, clean-worktree, adapter, package, and
  performance gates before npm publication.

Release project benchmarks use a clean detached checkout of the published `1.6.0` tag. The
optional preparation creates an ignored worktree with the current comparison toolchain and
removes only that worktree afterward. Preserve destination overlap diagnostics and transaction
safety when optimizing ancestry checks.
