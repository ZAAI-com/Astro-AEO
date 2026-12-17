# Sitemap

Astro-AEO makes sure your site has a sitemap, that `/sitemap.xml` answers, and that `robots.txt` names the sitemap. It writes no sitemap XML itself: it relies on the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/) integration, which handles the hard parts (index splitting past 50k URLs, i18n alternates, `lastmod`).

With Astro's `site` set, this works with no setup. Read this page when you already have a sitemap, when another tool writes it, or to change what `/sitemap.xml` and the `Sitemap:` line of `robots.txt` do.

## Example

A project that sets `site` and adds the integration needs nothing else:

```js
// astro.config.mjs
export default defineConfig({
  site: 'https://www.example.com',
  integrations: [aeo()],
});
```

The build then puts three sitemap files into the build folder (the folder `astro build` writes, `dist`):

```text
dist/sitemap-0.xml
dist/sitemap-index.xml
dist/sitemap.xml
```

`sitemap-0.xml` lists your pages and `sitemap-index.xml` lists the sitemap files. Both come from `@astrojs/sitemap`, which Astro-AEO registered for you. `sitemap.xml` is Astro-AEO's copy of the index, so the conventional address `/sitemap.xml` answers too:

```xml
<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://www.example.com/sitemap-0.xml</loc></sitemap></sitemapindex>
```

When [`robots.txt`](../README.md) is turned on, it names the sitemap:

```text
Sitemap: https://www.example.com/sitemap-index.xml
```

## Check it works

```bash
astro build
ls dist/*.xml
grep Sitemap dist/robots.txt
```

You see the three files and, with `robots.txt` turned on, the `Sitemap:` line. The build log says the same (times removed):

```text
[@astrojs/sitemap] `sitemap-index.xml` created at `dist`
[astro-aeo/sitemap-finalizer] astro-aeo: emitted /sitemap.xml
[astro-aeo/sitemap-finalizer] astro-aeo: emitted /robots.txt
```

## Options

These sit under `discovery.sitemap`, and the last two under `discovery.robots`. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `mode` | `'auto'` | `'auto'` registers `@astrojs/sitemap` when you have not. `'external'` never registers it. `'disabled'` turns all sitemap handling off |
| `options` | `{}` | Passed to the `@astrojs/sitemap` that Astro-AEO registers. When you register it yourself, only `filenameBase` is read |
| `alias.enabled` | `true` | Copies the sitemap index to `/sitemap.xml` when that path is free |
| `alias.sourceFilename` | `'sitemap-index.xml'` | The file to copy. The default follows `options.filenameBase` |
| `alias.outputFilename` | `'sitemap.xml'` | The name of the copy: a bare filename at the root of the build folder |
| `discovery.robots.includeSitemap` | not set | The `Sitemap:` line of `robots.txt`. Not set: written when the sitemap exists in the build. `true`: always. `false`: never |
| `discovery.robots.sitemapPath` | `'/sitemap-index.xml'` | The path the `Sitemap:` line names. The default follows `options.filenameBase` |

## What happens when I have no sitemap yet?

With `discovery.sitemap.mode: 'auto'` (the default) and Astro's `site` set, Astro-AEO registers `@astrojs/sitemap` for you, as in the example. To tune that sitemap, pass options straight through:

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

`@astrojs/sitemap` needs `site` to write anything. Without it, Astro-AEO registers nothing, `robots.txt` gets no `Sitemap:` line, and the build warns:

```text
astro-aeo: sitemap is enabled but Astro `site` is not set, so no sitemap can be generated (the robots.txt Sitemap line is omitted). Set `site` in astro.config, or add a static sitemap to `public/`.
```

## What if I already use `@astrojs/sitemap`?

Astro-AEO detects it and stays out of the way: there is no double registration, and your configuration is used as it is. `/sitemap.xml` and the `Sitemap:` line work as in the example.

If you gave your sitemap a custom `filenameBase`, repeat that value in Astro-AEO. It is the shared hint for the output name, and it keeps the alias source and the default robots path aligned:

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

That build writes `docs-index.xml` and `docs-0.xml` and copies the index to `sitemap.xml`, and `robots.txt`, when it is turned on, names `/docs-index.xml`. Without the hint, Astro-AEO looks for `sitemap-index.xml`, writes neither the copy nor the `Sitemap:` line, and warns:

```text
astro-aeo: expected sitemap source "sitemap-index.xml" was not generated. Ensure the sitemap has at least one indexable page. If a user-registered @astrojs/sitemap uses a custom filenameBase, repeat it as `sitemap.options.filenameBase` so Astro-AEO can track the output.
```

- The other `discovery.sitemap.options` are ignored when you own the integration.
- `mode: 'external'` turns off the automatic registration and nothing else. A sitemap you registered yourself is still detected and finalized, in `'auto'` and in `'external'`.

## What if another tool writes my sitemap?

Set `discovery.sitemap.mode: 'external'`, so Astro-AEO registers nothing, and tell `robots.txt` where the sitemap is:

```js
aeo({
  discovery: {
    sitemap: { mode: 'external' },
    robots: { enabled: true, sitemapPath: '/sitemap.xml' },
  },
});
```

```text
Sitemap: https://www.example.com/sitemap.xml
```

- **A file in the build.** The line is written only when that path exists in the build folder, for example because the file sits in `public/`.
- **A file named `sitemap-index.xml`.** If the tool writes its index under that name at the root of the build folder, you need no `sitemapPath`: Astro-AEO finds it under the default name, copies it to `/sitemap.xml` and names it in `robots.txt`.
- **A sitemap a server renders on request.** There is no file to find, so set `includeSitemap: true` to force the line.
- **No sitemap handling at all.** `mode: 'disabled'` opts out entirely, including the `/sitemap.xml` alias and the `Sitemap:` line of `robots.txt`. A sitemap integration you registered yourself still writes its own files.

## How does the `/sitemap.xml` alias work?

By default `@astrojs/sitemap` names its index `sitemap-index.xml` (a custom `filenameBase` makes it `${filenameBase}-index.xml`), so a request for the conventional `/sitemap.xml` returns 404. With `discovery.sitemap.alias.enabled` (the default), Astro-AEO copies the generated index to `/sitemap.xml` once the sitemap is written.

- **The copy is byte-identical.**
- **It never replaces anything.** The copy is made only when the source exists and the target does not. Any existing build output wins, including a file from `public/`, a prerendered Astro endpoint, or another integration, and the build says who kept the path: `/sitemap.xml is owned by public/. The existing output was retained`. Remove that output if you want Astro-AEO to provide the alias instead.
- **The name is a bare filename.** `alias.outputFilename` must be a bare filename at the root of the build folder, one that a URL can request under its own name. A name with a path separator (such as `maps/sitemap.xml`), a `?`, `#` or `%`, or a control character logs a configuration warning, is not written, and leaves that path to the project:

```text
astro-aeo: config key "discovery.sitemap.alias.outputFilename" is not a bare filename (the sitemap alias will not be written)
```

## When does `robots.txt` name the sitemap?

Astro-AEO decides after sitemap generation finishes, from what the build folder holds. It verifies that the configured file exists before it adds the `Sitemap:` line, so the line does not advertise a 404.

- **The path.** `discovery.robots.sitemapPath` defaults to the tracked sitemap output name: `/sitemap-index.xml`, or `/${filenameBase}-index.xml`.
- **`includeSitemap` not set.** The line is written only if that path exists in the static build. If filtering, serialization or an empty site produces no index, the line is omitted.
- **`includeSitemap: true`.** The line is forced, for a sitemap that a server renders on request (SSR or runtime-only) and that has no file in the build.
- **`includeSitemap: false`.** The line is suppressed.
- **A sitemap file that is wrong.** Astro-AEO checks a sitemap file it finds in the build folder, and every local file an index points to: the origin, the base path, the pages it lists and their hreflang alternates. A file with an error is never named, not even with `includeSitemap: true`, and with the default `validation` settings the error stops the build. A sitemap that lists another host, for example, stops it with `astro-aeo: Sitemap URL uses an unexpected origin: https://staging.example.com`.

## Good to know

- **In `astro dev`.** Automatic mode recognizes public files and concrete Astro routes but does not advertise the build-only `@astrojs/sitemap` output, so `robots.txt` in development has no `Sitemap:` line for a generated sitemap.
- **An empty sitemap.** When every page is filtered out, `@astrojs/sitemap` writes no index (`No pages found!`). Astro-AEO then warns that the expected source was not generated, makes no copy and leaves the `Sitemap:` line out.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 5 under `discovery.sitemap`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 29 rule IDs start with `sitemap-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Follows:** the [Sitemap protocol](https://www.sitemaps.org/protocol.html): a discovery format, not an indexing guarantee.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
