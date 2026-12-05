# Discovery: robots.txt, domain profile and crawler identity

Sitemap handling and IndexNow have their own pages: [Sitemap](sitemap/README.md) and [IndexNow prepare and submit](indexnow/README.md).

## The universal robots.txt group

`discovery.robots.universalAllow` (default `true`) makes `robots.txt` lead with a `User-agent: *` / `Allow: /` group, so unlisted crawlers see an explicit open policy even when you also name specific bots in `allow`/`disallow`. It is suppressed automatically if you already declare a `User-agent: *` group yourself (via `allow`, `disallow`, or `extraLines`), so there is no duplicate group. Set it to `false` for a named-bots-only policy.

The `custom` policy preserves this renderer. Presets use a frozen, first-party-documented crawler
registry: `open`, `search-open-training-closed`, `retrieval-only`, and `closed`. The registry
covers OpenAI, Anthropic, Perplexity, Google, Microsoft, Apple (`Applebot-Extended`), Meta
(`Meta-ExternalAgent`), Amazon (`Amazonbot`) and Common Crawl (`CCBot`) tokens. Per-token
`allow`/`disallow` overrides are case-insensitive and cannot overlap. Content Signals are emitted
only when all three booleans are supplied, and each `Content-Signal` line is placed inside every
applicable `User-agent` group (Cloudflare treats it as a group directive). When
`i18n.indexes` is `locale`, robots does not advertise a root `# llms.txt:` hint because no root
`/llms.txt` is emitted or served. Robots policies and experimental Content Signals state
preferences, not access control or guaranteed crawler compliance.

## Profile email

`site.profile.origins` maps normalized HTTP(S) origins to overrides of `name`, `description`,
`website`, `email`, `logo`, `sameAs`, and `entityType`. Other fields inherit the shared profile;
`enabled` remains shared. For example, `{ 'https://fr.example.com': { name: 'Exemple' } }`
changes the French host's profile without changing another host. Credentials, paths, queries,
fragments, duplicate normalized origins, and unknown override keys are rejected. Build and runtime
use the same renderer, and an authored `website` still takes precedence over the active origin.

`site.profile.email` is routed into the schema.org profile by value shape: an `http(s)` URL becomes a `contactPoint` (`{ '@type': 'ContactPoint', url }`), a value containing `@` becomes `email`, and anything else becomes `telephone`.

## Crawler identity snapshot

Crawler registry version 2 separates observable User-Agent claims from robots control tokens.
Default robots policy keeps its existing tokens and ordering. The observable registry adds
[Applebot](https://support.apple.com/en-us/119829) and Amazon's
[Amzn-SearchBot and Amzn-User](https://developer.amazon.com/amazonbot), checked against first-party
operator documentation on 2026-10-03. Google-Extended and Applebot-Extended are policy controls,
not observable crawler identities. A User-Agent token is a claim, not operator authentication.
Meta's existing entry retains its prior verification date because its first-party page could not
be retrieved during this review; no new Meta identity is inferred from third-party descriptions.

## Working on this code

This section covers the files directly in `src/discovery/` and its `build/` folder. The two
sub-areas have their own: [sitemap](sitemap/README.md#working-on-this-code) and
[IndexNow](indexnow/README.md#working-on-this-code).

### File map

| File | Role |
| --- | --- |
| `render-robots-txt.js` | `buildRobotsTxt` and `rootLlmsAvailable`: the `robots.txt` body from configuration, site URL, base and two availability flags (sitemap, root `llms.txt`). Pure and edge-safe, used at build and request time. |
| `render-domain-profile.js` | `buildDomainProfile`: the `/.well-known/domain-profile.json` object from configuration and the active origin (with `site.profile.origins` overrides). Pure and edge-safe, used at build and request time. |
| `crawler-registry.js` | Frozen crawler data: `CRAWLER_REGISTRY` (robots control tokens), `ANALYTICS_CRAWLER_REGISTRY` (observable User-Agent tokens), `CRAWLER_REGISTRY_VERSION` and `crawlerRegistryEntry`. Edge-safe. |
| `build/emit-robots-txt.js` | `emitRobotsTxt`: writes `robots.txt` through the artifact writer (owner `robotsTxt`, policy `warn-overwrite`). Called only by the sitemap finalizer. Build time. |
| `build/emit-domain-profile.js` | `emitDomainProfile`: writes the domain profile through the artifact writer (owner `domainProfile`, policy `overwrite`). Build time. |
| `build/url-map.js` | `emitUrlMap`: the optional Markdown table of pages (`corpus.urlMap`, default `docs/Url-Map.md`) under the project root (owner `urlMap`, policy `overwrite`), and `resolveWithinRoot`. Build time. |

### Allowed imports

`discovery` (this folder and both sub-areas) may import `cache`, `output` and `shared`. It is
imported by `serving`, `analytics`, `audit`, `config`, `integration` and the bin entry
(`src/commands/cli/astro-aeo.js`). The folder is mixed. Its root files are edge-safe: they are built
into the user's server or edge function (through `src/request/serving/serve/standalone.js` and
`src/request/analytics/observe.js`), so they may not import `node:` modules or any Node-zone file.
Every `build/` folder (here and in the sub-areas) and `indexnow/cli/` are in the Node zone: they run
in Astro's build or in the CLI and may use the filesystem. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../testing/checks/architecture.config.js)).

### Invariants

- `robots.txt` and the domain profile are pure functions of configuration (plus site URL, base and
  the availability flags). The build (`build/emit-*.js`) and the middleware
  (`src/request/serving/serve/standalone.js`) call the same renderer, so a static file and a live
  response never diverge, and the middleware never declines them the way it declines build-owned
  corpus files.
- `crawler-registry.js` is data, not a live lookup: robots generation must be reproducible and must
  never depend on network access. Only tokens their operator documents first-party belong there.
  The observable registry is a separate list so the default robots policy and its token order do
  not change when it grows. Analytics events record `CRAWLER_REGISTRY_VERSION` as
  `registryVersion`.
- `robots.txt` is written last, by `src/discovery/sitemap/build/sitemap-finalize.js` (run from
  `src/engine/integration/sitemap-finalizer.js` in `astro:build:done`), because its `Sitemap:` and
  `# llms.txt:` lines depend on what the build actually emitted.
- Build output goes through the shared artifact writer (`src/base/output/build/artifacts.js`) with
  an owner name and a conflict policy, never with a direct file write. The owner names are listed in
  `OWNER_ORDER` and diffed against the previous release by
  `release/compatibility-report.mjs`, so renaming one is a breaking change.
- `resolveWithinRoot` confines the URL map to the project root with a path-separator boundary,
  so a sibling folder that shares the root's name prefix is refused.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `build/emit-robots-txt.test.js` | `unit` | `buildRobotsTxt`: policies, presets, overrides, Content Signals, sitemap and `llms.txt` lines. |
| `build/emit-domain-profile.test.js` | `unit` | `buildDomainProfile`, including origin overrides and contact routing. |
| `build/url-map.test.js` | `unit` | `resolveWithinRoot` and `emitUrlMap`. |
| `crawler-registry.test.js` | `unit` | The registry is frozen and dated, lookups are case-insensitive, observable identities are versioned apart from robots tokens. |
| `src/request/serving/serve.test.js` | `unit` | Request-time rendering of the standalone `robots.txt`. |
| `src/engine/integration/demo-site.e2e.test.js` | `unit` | A real build of `fixtures/sites/demo`, including `robots.txt` and the domain profile. |
| `src/engine/integration/golden-output.e2e.test.js`, `src/engine/integration/config-compat.e2e.test.js` | `unit` | Byte identity of the whole artifact set, `robots.txt` and the domain profile included. |

The golden suites compare against `fixtures/golden/golden-1.0/expected.json` (output of the
1.0 release) and `fixtures/golden/config-compat/expected-1.6.json` (output of the 1.6.1
release). Both are frozen: never regenerate them from the current implementation.

```bash
pnpm test src/discovery/build src/discovery/crawler-registry.test.js src/request/serving/serve.test.js
pnpm test src/engine/integration/demo-site.e2e.test.js src/engine/integration/golden-output.e2e.test.js src/engine/integration/config-compat.e2e.test.js
```
