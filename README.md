# Astro-AEO

Answer Engine Optimization and semantic publishing for Astro. One integration, zero config, no
client JavaScript.

Astro-AEO makes your Astro site easy for AI search engines, assistants, and LLMs to discover, parse,
and cite. It generates clean Markdown copies, `llms.txt` indexes, deterministic Schema.org graphs,
crawler policies, and domain identity metadata with no external services or client JavaScript.

It is the Astro sibling of [Jekyll-AEO](https://github.com/ZAAI-com/Jekyll-AEO).

> **New in 1.5: [EmDash CMS](astro-aeo/src/platforms/emdash/README.md) support.** Running a site on
> [EmDash](https://emdashcms.com/)? Add `emdashAeo()` and every published post, page, and project
> gets a Markdown copy and a place in `llms.txt`, updated within seconds of publishing. It works
> with the Blog, Marketing, Portfolio, and Starter templates, on Node and Cloudflare.

## What is AEO

Answer engines (ChatGPT, Claude, Perplexity, Google AI Overviews, and others) read your pages to answer questions and cite sources. They do better with clean, structured text than with a page of HTML, scripts, and styles. AEO is the practice of publishing machine-readable companions to your site so those systems can find and quote your content accurately.

A Markdown copy of a page is roughly 20 to 30 percent smaller in tokens than its HTML. An `llms.txt` index of your whole site is a fraction of the size of crawling every page. Smaller, cleaner inputs mean cheaper, more accurate answers that are more likely to cite you.

## Features

- **EmDash CMS**: `emdashAeo()` lists every published EmDash entry at its public URL and keeps `llms.txt` current as editors publish, on Node and Cloudflare. See [EmDash CMS](astro-aeo/src/platforms/emdash/README.md).
- **Starlight**: `starlightAeo()` adds Astro-AEO to a Starlight docs site as a plugin. See [Starlight](astro-aeo/src/platforms/starlight/README.md).
- **[.md companion pages](astro-aeo/src/request/serving/README.md)**: a clean Markdown copy of every page, preserving authored Markdown when available and otherwise extracting from rendered HTML.
- **[llms.txt and llms-full.txt](astro-aeo/src/content/corpus/README.md)**: a site index and a full-content file following the [llmstxt.org](https://llmstxt.org/) spec.
- **[Alternate link tags](astro-aeo/src/content/markdown/README.md)**: `<link rel="alternate" type="text/markdown">` injected into every page so crawlers can find the Markdown.
- **[JSON-LD components](astro-aeo/src/graph/schema/README.md#json-ld-components)**: FAQ, how-to, breadcrumb, organization, speakable, article, product, software application, review, item list, dataset, profile page, service, and local business.
- **[Semantic graph](astro-aeo/src/graph/schema/README.md)**: one deterministic, XSS-safe managed Schema.org graph on every eligible page, with typed builders and integrity validation. `createThing` builds an entity of any Schema.org type, or of two types such as `['SoftwareApplication', 'Product']`, and TypeScript checks each property against them.
- **[Complete head metadata](astro-aeo/src/graph/semantic/README.md)**: `AeoHead` owns canonical, robots, Open Graph, Twitter/X, locale, alternate, feed, pagination, author, and graph output without replacing unrelated authored tags.
- **[robots.txt](astro-aeo/src/discovery/README.md)**: allow search and retrieval bots, block training crawlers, with automatic `Sitemap:` and `llms.txt` hints.
- **[Sitemap](astro-aeo/src/discovery/sitemap/README.md)**: auto-wires the official [`@astrojs/sitemap`](https://docs.astro.build/en/guides/integrations-guide/sitemap/), verifies its build output before adding the `robots.txt` hint, and mirrors the index to a conventional `/sitemap.xml` when that target is free.
- **[domain-profile.json](astro-aeo/src/discovery/README.md#profile-email)**: a `/.well-known/domain-profile.json` identity file for authoritative answers about your site.
- **[Validator CLI](astro-aeo/src/commands/cli/README.md)**: `npx astro-aeo validate` checks your build for common AEO mistakes.
- **[Dev-server preview](astro-aeo/src/request/serving/README.md)**: `llms.txt`, `robots.txt`, and `.md` companions are served live in `astro dev`.
- **[Git last-modified](astro-aeo/src/engine/integration/README.md)**: freshness dates from git history or `article:modified_time`, with zero config.

## Installation

```bash
# with Astro's installer (adds the integration to your config)
npx astro add astro-aeo

# or install manually
bun add astro-aeo
# npm install astro-aeo
```

Astro-AEO requires Astro 6 or newer and Node 22.22.1+ (Astro 5 and Node 20 projects can stay on 1.6.x). Install it from the npm registry as shown above. It ships as plain ESM with no build step, so pnpm can also install it straight from git. The package lives in the repository's `astro-aeo/` folder, which pnpm selects with `path:` (add a branch, tag or commit before it, as in `#main&path:/astro-aeo`):

```bash
pnpm add "github:ZAAI-com/Astro-AEO#path:/astro-aeo"
```

npm, yarn and Bun cannot install a package from a folder inside a git repository, so use the registry with them.

Prefer an AI-assisted install? Paste [`docs/SETUP_PROMPT.md`](astro-aeo/docs/SETUP_PROMPT.md) into Claude Code, Cursor, or a similar assistant pointed at your Astro project and it will install and configure Astro-AEO for you. It detects Starlight and EmDash sites and sets them up with `starlightAeo()` or `emdashAeo()`.

## Quick Start

Zero config. Add the integration and build:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://yoursite.com',
  integrations: [aeo()],
});
```

```bash
astro build
```

Out of the box you get: a `.md` companion beside every page, `llms.txt` and `llms-full.txt` at the
site root, an alternate link tag, a managed Schema.org graph on each eligible page with a stable
canonical URL, and a sitemap (via the auto-wired `@astrojs/sitemap`). Enable `discovery.robots`,
`site.profile`, `corpus.urlMap`, and the experimental `schema.corpus` outputs when you want them.

Using EmDash or Starlight? Use [`emdashAeo()`](astro-aeo/src/platforms/emdash/README.md) or [`starlightAeo()`](astro-aeo/src/platforms/starlight/README.md)
instead of `aeo()`; each registers Astro-AEO with the right defaults for that framework.

## Configuration

Every option is optional. Set only what you want to change, for example:

```js
aeo({
  pages: { exclude: ['/drafts/**'] },
  discovery: { robots: { enabled: true } },
  site: { profile: { enabled: true } },
});
```

The [configuration reference](astro-aeo/src/engine/config/README.md) lists every option with its default.

## Documentation

Each feature has its own page.

| Topic | Page |
|---|---|
| Every option and its default | [Configuration reference](astro-aeo/src/engine/config/README.md) |
| Per-page options, authored sources, dynamic routes, catalogs, content and CMS helpers | [Pages](astro-aeo/src/content/page/README.md) |
| Which part of a rendered page becomes Markdown | [Extraction](astro-aeo/src/content/extract/README.md) |
| Custom renderers and the MDX and Defuddle adapters | [Markdown renderers](astro-aeo/src/content/renderers/README.md) |
| Where each part of the `.md` companions is documented | [Markdown companions](astro-aeo/src/content/markdown/README.md) |
| `.md` companions on every host, and content negotiation | [Serving](astro-aeo/src/request/serving/README.md) |
| `llms.txt`, `llms-full.txt`, sections, small corpora, chunks, manifests, versions, request-time corpora | [Corpus](astro-aeo/src/content/corpus/README.md) |
| Private and published RAG records, splitting of oversized tables, lists and code, LangChain and LlamaIndex mappings | [RAG records](astro-aeo/src/content/corpus/rag/README.md) |
| `AeoHead`, canonical, social and graph metadata | [AeoHead and managed metadata](astro-aeo/src/graph/semantic/README.md) |
| Schema graph API, `createThing`, entities with two types (`additionalTypes`), schema corpus, JSON-LD components, Google profiles | [Schema](astro-aeo/src/graph/schema/README.md) |
| `robots.txt`, domain profile, crawler registry | [Discovery](astro-aeo/src/discovery/README.md) |
| Sitemap wiring and the `/sitemap.xml` alias | [Sitemap](astro-aeo/src/discovery/sitemap/README.md) |
| IndexNow prepare and submit, JSON output and CI summaries | [IndexNow](astro-aeo/src/discovery/indexnow/README.md) |
| Plugins and their hooks | [Plugin API](astro-aeo/src/request/plugins/README.md) |
| Privacy-first request analytics | [Analytics](astro-aeo/src/request/analytics/README.md) |
| The incremental processing cache and private build evidence | [Processing cache](astro-aeo/src/base/cache/README.md) |
| Negotiation on static Cloudflare, Netlify and Vercel sites | [Static edge negotiation](astro-aeo/src/request/edge/README.md) |
| Starlight docs sites | [Starlight plugin](astro-aeo/src/platforms/starlight/README.md) |
| EmDash CMS sites | [EmDash CMS integration](astro-aeo/src/platforms/emdash/README.md) |
| `astro-aeo validate` | [Validator CLI](astro-aeo/src/commands/cli/README.md) |
| `astro-aeo audit`, publishing advice, content optimization | [Audit](astro-aeo/src/commands/audit/README.md) |
| Every audit rule ID | [Audit rules](docs/rules.md) |
| `astro-aeo doctor` and `astro-aeo fix` | [Doctor and fix](astro-aeo/src/commands/doctor/README.md) |
| `astro-aeo report` | [Read-only data reports](astro-aeo/src/commands/reports/README.md) |
| How build and request-time processing fit together | [How It Works](astro-aeo/src/engine/integration/README.md) |
| AI-assisted installation | [Setup prompt](astro-aeo/docs/SETUP_PROMPT.md) |
| Standards status, complementary tools, supported surfaces | [Standards and compatibility](astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md) |
| Upgrade notes from 1.2 to 2.0 | [Migrating from earlier versions](astro-aeo/docs/migrating.md) |
| Development commands and test suites | [Development](astro-aeo/testing/README.md) |

## EmDash CMS

`emdashAeo()` brings Astro-AEO to an [EmDash](https://emdashcms.com/) site: every published entry
gets a Markdown copy and a place in `llms.txt` within seconds of publishing, on Node and Cloudflare.
Setup, defaults and per-template notes are in [EmDash CMS integration](astro-aeo/src/platforms/emdash/README.md).

## Starlight

`starlightAeo()` adds Astro-AEO to a Starlight docs site as a plugin, and each docs page publishes
its authored Markdown. Options and versioned docs are in [Starlight plugin](astro-aeo/src/platforms/starlight/README.md).

## Static edge negotiation

A site with no adapter can still answer `Accept: text/markdown` at a page's own URL through a small
handler on the Cloudflare, Netlify or Vercel edge. The plugin and the handlers are described in
[Static edge negotiation](astro-aeo/src/request/edge/README.md).

## Audit

`npx astro-aeo audit` checks a build directory or a deployed URL for broken links and anchors,
duplicate metadata, companion quality, JSON-LD validity and hreflang, in seven report formats.
Terminal and Markdown reports show the first five findings of each rule and severity and count
the rest; `--format json` lists them all. `--allow-loopback` accepts a development build whose site is
`http://localhost`, so its origin alone does not fail the audit. Options, scores and content advice
are in [Audit](astro-aeo/src/commands/audit/README.md); every rule is listed in
[docs/rules.md](docs/rules.md).

## Doctor and fix

`npx astro-aeo doctor` reports what your project is set up to deploy and, with `--url`, what the
deployment really does. `npx astro-aeo fix` makes a static host serve `.md` files as Markdown by
editing one file. Both are described in
[Doctor and fix](astro-aeo/src/commands/doctor/README.md).

## GitHub Action

```yaml
permissions:
  contents: read
  security-events: write   # only needed for the SARIF upload
steps:
  - uses: actions/checkout@v4
  - run: npm ci && npm run build
  - uses: ZAAI-com/Astro-AEO@2.4.0
    with:
      fail-on: error          # error, warning or none
```

The action runs the `astro-aeo` your project installed, writes a SARIF report, uploads it to GitHub code
scanning, adds a Markdown summary to the job, and only then reports the audit's exit status, so findings
are uploaded even when they fail the job. Set `upload-sarif: 'false'` where the workflow lacks
`security-events: write`, such as a pull request from a fork. Without `target`, the action audits
the folder your last build recorded, as `astro-aeo audit` does without one: `dist`, `dist/client`
for a server build, or the assets folder of an `@astrojs/cloudflare` 15 build. It audits `dist` when
no build is recorded, when the record cannot be used (its folder was deleted since the build, for
one), or when your `astro-aeo` is older than 2.4.0. Set `target` for a build folder of your own (a
custom `outDir`) or a deployed URL. Other inputs: `working-directory`, `sarif-file`, and `args` for
extra `audit` flags.

Code scanning reads SARIF file paths from the repository root, and GitHub reads annotation paths the
same way. When the audited folder is inside the repository and your project has `astro-aeo` 2.2.0
or later, the action passes that folder's path from the repository root as `--sarif-root`, so
`working-directory: site` with `target: dist` reports `site/dist/blog/index.html`, and a source
file named by a build diagnostic as `site/src/...`. With `astro-aeo` 2.3.0 or later the pull
request annotations use the same paths. A URL target has no files, and an older `astro-aeo` gets
the earlier, build-relative paths. Code scanning can only show a file that is in the commit: build
output is usually git-ignored, so those alerts name the right path but have no file to open. See
[SARIF paths](astro-aeo/src/commands/audit/README.md#sarif-paths).

## Examples

[`examples/`](examples/) holds small, complete projects: marketing, blog, Starlight, SaaS, commerce,
local business, i18n, and SSR, plus six for EmDash: one per EmDash template (`emdash-blog`,
`emdash-marketing`, `emdash-portfolio`, `emdash-starter`), a site that mixes them (`emdash`), and
the same mix on Cloudflare (`emdash-cloudflare`). Each builds on its own and passes
`astro-aeo audit` with no errors; the EmDash examples are also served and checked request by request.

To start a project from an example, copy its folder: it installs `astro-aeo` from npm like any other
project. In a clone of this repository, `pnpm run create -- ../my-site --template blog` makes that
copy for you ([create-astro-aeo](bundles/create-astro-aeo/README.md)).

## Upgrading

Upgrade notes for every release from 1.2 to 2.0 are in [astro-aeo/docs/migrating.md](astro-aeo/docs/migrating.md); the 2.0 notes are also below.

<a id="migrating-from-10"></a>

### Migrating to 2.0

2.0 removes the 1.0 configuration keys that 1.x accepted with a deprecation warning, and raises the
floors to Astro 6 and Node 22.22.1. Nothing else changes: canonical keys, defaults, generated
output, subpath exports, the plugin API (`apiVersion: 1`), CLI commands and components are the same
as 1.6. A canonical configuration builds the same bytes on 2.0 as on 1.6.

**Upgrade in two steps.** On 1.6.x, build once with the printer on:

```bash
AEO_PRINT_MIGRATION=1 astro build
```

It prints a paste-ready canonical block derived from the keys you actually set. Replace your 1.0
keys with it, check that the build is unchanged, then upgrade. If you upgrade first, the 2.0 build
stops with the same block:

```text
astro-aeo: these 1.0 configuration keys were removed in 2.0:
  exclude -> pages.exclude
  domainProfile.contact -> site.profile.email
Replace them with:

  pages: {
    exclude: ["/private/**"],
  },
  site: {
    profile: {
      email: "hello@example.com",
    },
  },
```

Merge the printed blocks into any canonical blocks you already have (for example an existing `site`
key). The error names each section your config already has, and each key you set in both spellings,
so a second key cannot silently replace the first. Dates and regular expressions keep executable
constructors. Functions and values that contain themselves appear as `undefined` placeholders, so
copy those by hand. A key set to `undefined` is ignored, as before.

| Removed in 2.0 | Canonical |
| --- | --- |
| `include`, `exclude`, `respectNoindex`, `stripTitleSuffix` | `pages.*` |
| `dotmd.enabled`, `dotmd.includeLastModified`, `dotmd.frontmatter` | `markdown.*` |
| `dotmd.linkTag` | `markdown.alternateLink` |
| `dotmd.dotmdMetadata` | `markdown.frontmatter` |
| `llmsTxt.*` | `corpus.index.*` |
| `llmsTxt.showLastmod` | `corpus.index.showLastModified` |
| `llmsTxt.includeNoDotmd` | `corpus.index.includeHtmlOnly` |
| `llmsFullTxt.*` | `corpus.full.*` |
| `urlMap.*` | `corpus.urlMap.*` |
| `sitemap.enabled: true` / `false` | `discovery.sitemap.mode: 'auto'` / `'external'` |
| `sitemap.options` | `discovery.sitemap.options` |
| `sitemapAlias.*` | `discovery.sitemap.alias.*` |
| `robotsTxt.*` | `discovery.robots.*` |
| `domainProfile.*` | `site.profile.*` |
| `domainProfile.contact` | `site.profile.email` |

`sitemap.enabled: false` maps to `mode: 'external'`, not `'disabled'`. It never meant "no sitemap",
only "do not auto-register `@astrojs/sitemap`"; a sitemap you register yourself stays in use.

Also removed:

- The `AeoHead` `author` prop. Use `authors`, which takes the same values. A leftover `author` is
  ignored and reported as the `aeo-head-author-removed` warning.
- The `CatalogPage` type (use `PageDescriptor`), and the `ResolvedAeoConfig`, `LegacyAeoConfig`,
  `DotmdOptions`, `LlmsTxtOptions`, `LlmsFullTxtOptions`, `UrlMapOptions`, `RobotsTxtOptions`,
  `SitemapOptions`, `SitemapAliasOptions` and `DomainProfileOptions` types. Use
  `ResolvedAstroAeoConfig` and the canonical option types.
- Astro 5 and Node 20. Stay on 1.6.x until you can move to Astro 6 or newer on Node 22.22.1 or
  newer.

Kept: the flat `AeoPageRecord` fields (`url`, `mdHref`, `title`, `description`, `markdown`,
`lastModified`, `aeoTokens`) and `source.strategy` are stable and are not deprecated.

## Contributing

See [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) for the workflow and
[astro-aeo/testing/README.md](astro-aeo/testing/README.md) for the development commands
and test suites.

## License

MIT (c) 2026 Manuel Gruber (ZAAI). Built and maintained by [ZAAI](https://zaai.com). Sibling project: [Jekyll-AEO](https://github.com/ZAAI-com/Jekyll-AEO).

### Compatibility and measurement evidence

See [standards and supported surfaces](astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md),
[benchmark methodology](astro-aeo/benchmarks/README.md), and the
[1.6.0 decision ledger](astro-aeo/release/evidence/1.6.0-decisions.md).
Release checks include tarball and commit-pinned Git installs plus TypeScript and JS/JSDoc consumers.
Local provider contracts do not certify deployed behavior.
