# Sitemap

Astro-AEO does not generate sitemap XML itself; it defers to the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/) integration, which handles the hard parts (index splitting past 50k URLs, i18n alternates, `lastmod`). With `discovery.sitemap.mode: 'auto'` (the default) and Astro `site` set, Astro-AEO auto-registers `@astrojs/sitemap` when you have not added it yourself. After sitemap generation finishes, Astro-AEO verifies the configured file exists before adding the `Sitemap:` line to `robots.txt`. If filtering, serialization, or an empty site produces no index, the line is omitted instead of advertising a 404.

- Already using `@astrojs/sitemap`? Astro-AEO detects it and stays out of the way (no double registration); your configuration is used as-is.
- Want to tune the auto-registered sitemap? Pass options straight through:

```js
aeo({
  discovery: {
    sitemap: {
      options: {
        changefreq: 'weekly',
        filter: (page) => !page.includes('/drafts/'),
      },
    },
  },
});
```

Set `discovery.sitemap.mode: 'external'` to disable auto-registration. A user-registered sitemap is still detected and finalized. Use `'disabled'` to opt out of sitemap handling entirely, including the alias and the `robots.txt` `Sitemap:` line.

For a separately registered sitemap with a custom `filenameBase`, repeat that value in Astro-AEO as the shared output-name hint. Other `discovery.sitemap.options` are ignored when the user owns the integration, but `filenameBase` keeps the alias source and default robots path aligned:

```js
import sitemap from '@astrojs/sitemap';

integrations: [
  sitemap({ filenameBase: 'docs' }),
  aeo({
    discovery: {
      sitemap: {
        mode: 'external',
        options: { filenameBase: 'docs' },
      },
    },
  }),
],
```

By default `@astrojs/sitemap` names its index `sitemap-index.xml` (a custom `filenameBase` makes it `${filenameBase}-index.xml`), so a request for the conventional `/sitemap.xml` returns 404. With `discovery.sitemap.alias.enabled` (the default), Astro-AEO byte-copies the generated index to `/sitemap.xml` after generation. The copy is byte-identical, but it is created only when the source exists and the target does not. Any existing build output wins, including a file from `public/`, a prerendered Astro endpoint, or another integration. Remove that output if you want Astro-AEO to provide the alias instead. `alias.outputFilename` must be a bare filename at the build root, one that a URL can request under its own name: a name with a path separator (such as `maps/sitemap.xml`), a `?`, `#` or `%`, or a control character logs a configuration warning, is not written, and leaves that path to the project.

`discovery.robots.sitemapPath` defaults to the tracked sitemap output name (`/sitemap-index.xml`, or `/${filenameBase}-index.xml`). When `includeSitemap` is omitted, Astro-AEO automatically emits the line only if that path exists in the static build. Set `includeSitemap: true` to force the line for an SSR or runtime-only sitemap, or `false` to suppress it. In `astro dev`, automatic mode recognizes public files and concrete Astro routes but does not advertise the build-only `@astrojs/sitemap` output.

## Working on this code

This is a sub-area of [discovery](../README.md#working-on-this-code): it follows the same import
rules.

### File map

| File | Role |
| --- | --- |
| `sitemap-xml.js` | `parseSitemapXml`: a strict parser for the XML subset of the sitemap protocol (index or urlset, with hreflang alternates). Edge-safe; also used by the audit's live discovery. |
| `sitemap-alias-name.js` | `isPlainFilename`: the alias name rule (a bare filename at the output root, without `?`, `#`, `%` or a control character). Shared by `emitSitemapAlias`, `isOwnedArtifactPath` in `src/request/serving/owned-artifacts.js` and the configuration warning in `src/engine/config/config.js`. `isSitemapAliasPathname`: whether a pathname, decoded or percent-encoded, names the alias; used by `isOwnedArtifactPath` and `finalizeSitemapOutputs`. Edge-safe. |
| `build/sitemap-plan.js` | `resolveSitemapPlan` (whether to register `@astrojs/sitemap`, and whether a sitemap is expected), `resolveSitemapPolicy` (`includeSitemap` to `auto`, `always` or `never`), `sitemapPathExists` and `sitemapPathMatchesRoute`. Build time. |
| `build/sitemap-finalize.js` | `finalizeSitemapOutputs`: after every sitemap integration has written, validates the source, emits the alias, decides whether a `Sitemap:` line is advertised and writes `robots.txt`. Build time. |
| `build/sitemap-alias.js` | `emitSitemapAlias`: byte-copies the generated index to the alias name (default `/sitemap.xml`) through the artifact writer (owner `sitemapAlias`). Build time. |
| `build/sitemap-validate.js` | `validateLocalSitemap`: checks a local sitemap and every local shard it references (origin, base, known routes, hreflang alternates). Build time; the audit's validator uses it too. |

### Allowed imports

The sub-area has the import rules of `discovery`: it may import `cache`, `output` and `shared`.
Its files are imported by `integration` (`hooks/config-setup.js`, `sitemap-finalizer.js`,
`runtime-snapshot.js`), `config` (`resolveSitemapPolicy`, `isPlainFilename`), `serving`
(`isSitemapAliasPathname`) and `audit`. `sitemap-xml.js` and `sitemap-alias-name.js` are edge-safe: they
may not import `node:` modules or any Node-zone file. `build/` is in the Node zone.
Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- Astro-AEO never writes sitemap XML. `src/engine/integration/hooks/config-setup.js` adds the
  auto-registered `@astrojs/sitemap` (when the plan says so) before the separate
  `astro-aeo/sitemap-finalizer` integration, whose `astro:build:done` hook runs
  `finalizeSitemapOutputs` once the sitemap files exist.
- The finalizer reuses the artifact writer retained from the main build phase, so artifacts
  claimed before `@astrojs/sitemap` ran stay visible to its collision checks.
- `resolveSitemapPlan` never registers `@astrojs/sitemap` twice. A user-registered sitemap counts
  as expected even in `external` mode; `disabled` turns off all sitemap handling.
- The `Sitemap:` line is decided from the build output: the advertised path must exist, must not be
  a planned stale deletion, and must validate, or it must be the alias this build just claimed.
  Policy `always` may advertise a runtime sitemap with no local file, but a local file that fails
  validation still suppresses the line.
- `emitSitemapAlias` never overwrites an existing target and never throws: every failure is a
  warning.
- One alias name rule, `isPlainFilename`: an `outputFilename` the alias writer refuses (for
  example `maps/sitemap.xml` or `sitemap?.xml`) is never claimed as an owned path at request time,
  and `resolveConfig` warns about it once. A name the writer accepts is matched in both spellings a
  pathname may hold, decoded (`/site map.xml`) or percent-encoded as a URL carries it
  (`/site%20map.xml`), by the owned-path check and by the finalizer's `Sitemap:` decision. A `sourceFilename` the writer refuses is reported by the
  build instead, by the writer or by the finalizer's missing-source warning.
- `validateLocalSitemap` never fetches a reference. An index may traverse only regular,
  non-symlink files beneath the build output, on the configured origin.
- `parseSitemapXml` is strict on purpose: an HTML-style parser repairs malformed XML and would make
  a broken sitemap look valid. DTDs and entity declarations are rejected.
- `sitemap-validate.js` and `src/base/shared/locale.js` accept exactly the same hreflang URLs: one
  table, `testing/contracts/hreflang-url.js`, tests both.
- Every finding code that `sitemap-validate.js` and `sitemap-xml.js` emit is registered in
  `src/commands/audit/rules.js`; `src/commands/audit/rules.test.js` fails otherwise.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `sitemap-xml.test.js` | `unit` | `parseSitemapXml`. |
| `build/sitemap-plan.test.js` | `unit` | `resolveSitemapPlan`, `resolveSitemapPolicy` and the path checks (temporary folders). |
| `build/sitemap-finalize.test.js` | `unit` | `finalizeSitemapOutputs`: alias, advertisement and `robots.txt`. |
| `build/sitemap-alias.test.js` | `unit` | `emitSitemapAlias`. |
| `build/sitemap-validate.test.js` | `unit` | `validateLocalSitemap`, with the shared table `testing/contracts/hreflang-url.js`. |
| `sitemap.e2e.test.js` | `unit` | Real builds of `fixtures/sites/sitemap-filtered` (no sitemap advertised when filtering removes every page) and `fixtures/sites/sitemap-owned` (an endpoint-owned alias survives). |
| `src/engine/integration/demo-site.e2e.test.js` | `unit` | The demo build auto-generates a sitemap and `robots.txt` references it. |

```bash
pnpm test src/discovery/sitemap src/engine/integration/demo-site.e2e.test.js
```
