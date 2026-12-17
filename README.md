<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-header-dark.png">
    <img src="docs/assets/readme-header-light.png" alt="Astro-AEO: your Astro site, ready for every AI search" width="100%">
  </picture>
</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/astro-aeo"><img src="https://img.shields.io/npm/v/astro-aeo" alt="npm version"></a>
  <a href="https://github.com/ZAAI-com/Astro-AEO/actions/workflows/W1-Test.yml"><img src="https://github.com/ZAAI-com/Astro-AEO/actions/workflows/W1-Test.yml/badge.svg" alt="tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="license: MIT"></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-6%2B-blue" alt="Astro 6 or newer"></a>
</p>

Astro-AEO makes your Astro website ready for AI search. One integration gives every page a clean Markdown copy, an `llms.txt` index and a Schema.org graph, so ChatGPT, Claude, Perplexity and Google's AI answers can find your content, read it and cite it. No configuration, no client JavaScript, no external service.

As with SEO, this on-site work is the first step, not the whole job. Astro-AEO makes your pages easy to find, read and check; what you publish, and who else refers to it, decides the rest.

Use it as an Astro integration, a command line tool or a [GitHub Action](#github-action).

[Quick start](#quick-start) · [What you get](#what-your-build-now-contains) · [Why](#why) · [Features](#features) · [Examples](#examples) · [Documentation](#documentation) · [FAQ](#faq)

## Quick start

Paste this into your AI coding assistant (Claude Code, Cursor, Codex or a similar one) while it is pointed at your Astro project:

```text
Set up astro-aeo in this Astro project. Follow the setup prompt at https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main/astro-aeo/docs/SETUP_PROMPT.md
```

The [setup prompt](astro-aeo/docs/SETUP_PROMPT.md) installs the package, adds it to your config, builds the site and shows you the result. It detects Starlight and EmDash sites and sets them up the right way.

To do it by hand, run `npx astro add astro-aeo` and read [Getting started](astro-aeo/src/engine/integration/README.md#install): this page holds no code, each feature page does.

<!-- generated:numbers-quick-start -->

**In numbers:** 1 integration to add and 110 options, none required. Astro 6 or newer, Node 22.22.1 or newer, 5 runtime dependencies.

<!-- /generated:numbers-quick-start -->

## What your build now contains

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-build-output-dark.png">
    <img src="docs/assets/readme-build-output-light.png" alt="A terminal after astro build: the dist folder holds index.md beside index.html, blog/first-post.md beside the post, llms.txt, llms-full.txt and sitemap-index.xml" width="100%">
  </picture>
</p>

After `astro build`, with nothing configured, your build folder holds beside your pages:

- **A Markdown copy of every page**: `index.md` beside `index.html`, with the content and without the page around it.
- **`llms.txt`**: an index of the site for AI, one line per page.
- **`llms-full.txt`**: all content in one file.
- **A sitemap**, through the official `@astrojs/sitemap`.

Each HTML page also gains a link to its Markdown copy and one Schema.org graph. A `robots.txt` with an AI crawler policy and an identity file at `/.well-known/domain-profile.json` are one option each.

<!-- generated:numbers-build -->

**In numbers:** 7 static example sites, 13 pages with a Markdown copy, 7 `llms.txt` files and 0 audit errors (measured on 2026-12-16 with 2.4.0).

<!-- /generated:numbers-build -->

## Why

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-before-after-dark.png">
    <img src="docs/assets/readme-before-after-light.png" alt="One pricing page twice: on the left the HTML a browser gets, full of markup, scripts and styles; on the right the Markdown an AI assistant gets, with only the plans and prices" width="100%">
  </picture>
</p>

People now ask an AI assistant instead of typing a search. The assistant reads your pages to answer, and a web page is mostly menus, scripts and styles around the few lines that matter.

Answer Engine Optimization (AEO) means publishing those lines in a form a machine reads well: the page as Markdown, the site as an index, the facts as structured data. A Markdown copy holds what the page says without the markup around it, and an `llms.txt` index is a fraction of the size of crawling every page. Smaller, cleaner input is cheaper for an assistant to read and easier to quote correctly.

<!-- generated:numbers-why -->

**In numbers:** a site's Markdown copies have 72 to 98 percent fewer bytes than its HTML pages, and 80 to 98 percent fewer tokens by Astro-AEO's [approximate count](astro-aeo/src/content/corpus/README.md#how-are-tokens-counted), over the 7 static example sites (measured on 2026-12-16 with 2.4.0). Your own pages will differ.

<!-- /generated:numbers-why -->

## Features

Each feature has its own page with the options, the code and real output. Those pages ship inside the npm package, so your AI assistant can read them in your project, under `node_modules/astro-aeo/src/`. To set up a feature, paste its prompt.

### Publish for AI

- **[Markdown copies](astro-aeo/src/content/markdown/README.md)**: every page as a `.md` file beside its HTML, taken from the Markdown you wrote when there is one and from the rendered page otherwise.
- **[llms.txt and llms-full.txt](astro-aeo/src/content/corpus/README.md)**: an index of the site and its whole content in one file, in the [llmstxt.org](https://llmstxt.org/) format.
- **[Markdown at the page's own URL](astro-aeo/src/request/serving/README.md#content-negotiation)**: with one option, a request that asks for `text/markdown` gets Markdown instead of HTML, on every adapter and on the Cloudflare, Netlify and Vercel edge.

```text
Read node_modules/astro-aeo/src/content/corpus/README.md, then group the pages of this site into llms.txt sections that match its URL structure. Build and show me the new llms.txt.
```

### Describe your site

- **[AeoHead](astro-aeo/src/graph/semantic/README.md)**: canonical, robots, Open Graph, locale and feed tags from one component.
- **[Schema.org graph](astro-aeo/src/graph/schema/README.md)**: one validated JSON-LD graph per page, with typed builders for any Schema.org type.
- **[JSON-LD components](astro-aeo/src/graph/schema/README.md#json-ld-components)**: FAQ, how-to, article, product, review, local business and more.
- **[Domain profile](astro-aeo/src/discovery/README.md#domain-profile)**: who runs the site, at `/.well-known/domain-profile.json`.

```text
Read node_modules/astro-aeo/src/graph/schema/README.md, then add the JSON-LD components that fit the pages of this site (for example FAQ, article or product). Use only facts that are already on each page.
```

### Get found

- **[robots.txt](astro-aeo/src/discovery/README.md)**: one setting to let search and retrieval bots in and ask training crawlers to stay out.
- **[Sitemap](astro-aeo/src/discovery/sitemap/README.md)**: the official `@astrojs/sitemap`, wired and checked for you, also at `/sitemap.xml`.
- **[IndexNow](astro-aeo/src/discovery/indexnow/README.md)**: tell search engines which pages changed after a deploy.

```text
Read node_modules/astro-aeo/src/discovery/README.md, then turn on robots.txt with the policy that allows search and retrieval bots and disallows training crawlers, and turn on the domain profile with this site's name and description.
```

### Check your work

- **[Audit](astro-aeo/src/commands/audit/README.md)**: checks a build folder or a live URL for broken links, duplicate metadata, invalid JSON-LD and hreflang mistakes. The [rule reference](docs/rules.md) lists every rule.
- **[Doctor and fix](astro-aeo/src/commands/doctor/README.md)**: finds out whether your host serves `.md` files as Markdown, and corrects it with one edit.
- **[Live in `astro dev`](astro-aeo/src/request/serving/README.md)**: every generated file is served by the dev server, so you see it before you build.

```text
Build this site and run npx astro-aeo audit. Fix every error it reports, and explain each warning before you change anything. Then run npx astro-aeo doctor and tell me whether my host will serve .md files as Markdown.
```

<!-- generated:numbers-features -->

**In numbers:** 14 JSON-LD components, 271 audit rules, 6 commands and 110 options.

<!-- /generated:numbers-features -->

## Works with

<a id="starlight"></a><a id="emdash-cms"></a>

| Your site | What you do |
|---|---|
| Static files on any host | Nothing. If your host serves `.md` as plain text, [`astro-aeo fix`](astro-aeo/src/commands/doctor/README.md) corrects it on Cloudflare Pages, Netlify, Vercel and Render. |
| Server-rendered with the Node, Cloudflare, Netlify, Vercel or Deno adapter | Nothing on Cloudflare, Netlify, Vercel and Deno. On Node, allow your host name in Astro's `security.allowedDomains`, or [`llms.txt` answers 404](astro-aeo/src/request/serving/README.md#why-does-my-server-answer-404-for-llmstxt). [Markdown is served on request](astro-aeo/src/request/serving/README.md), also for pages that render on demand. |
| Static site on the Cloudflare, Netlify or Vercel edge | Add a [small edge handler](astro-aeo/src/request/edge/README.md) to answer `Accept: text/markdown` at the page's own URL. |
| [Starlight](astro-aeo/src/platforms/starlight/README.md) docs | Use `starlightAeo()` as a Starlight plugin. Each docs page publishes the Markdown you wrote. |
| [EmDash CMS](astro-aeo/src/platforms/emdash/README.md) | Use `emdashAeo()`. An entry is in `llms.txt` seconds after an editor publishes it. |

<!-- generated:numbers-works-with -->

**In numbers:** 5 adapters (Node, Cloudflare, Netlify, Vercel and Deno): every release builds a test site with each one and checks its answers locally, not on the hosts themselves. 3 static hosts with an edge handler (Cloudflare, Netlify and Vercel). Starlight 0.32.0 or newer and EmDash 1.0.1 or newer.

<!-- /generated:numbers-works-with -->

## Examples

[`examples/`](examples/) holds small, complete projects. Copy the one closest to your site: it installs `astro-aeo` from npm, and its README says what it shows, which files to read and what the build produces.

| You are building | Start from | It shows |
|---|---|---|
| A marketing site | [marketing](examples/marketing/) | the defaults, a `robots.txt`, an organization graph |
| A blog | [blog](examples/blog/) | dated posts, `ArticleJsonLd`, `llms.txt` sections |
| Documentation | [starlight](examples/starlight/) | the Starlight plugin and authored Markdown |
| A SaaS site | [saas](examples/saas/) | keeping the app area out of `llms.txt`, `FaqJsonLd` |
| A store | [commerce](examples/commerce/) | product graphs |
| A local business | [local-business](examples/local-business/) | a `LocalBusiness` graph and a domain profile |
| A site in several languages | [i18n](examples/i18n/) | locales, `hreflang`, one `llms.txt` per language |
| A server-rendered site | [ssr](examples/ssr/) | the Node adapter, Markdown on request, a page catalog |
| An EmDash CMS site | [the EmDash examples](examples/README.md) | one per EmDash template, plus Cloudflare |

In a clone of this repository, [create-astro-aeo](bundles/create-astro-aeo/README.md) copies an example into a new folder for you.

<!-- generated:numbers-examples -->

**In numbers:** 14 example projects: 7 static, 1 server-rendered and 6 on EmDash. Every release builds and audits each one.

<!-- /generated:numbers-examples -->

## GitHub Action

The [Astro-AEO action](https://github.com/marketplace/actions/astro-aeo), listed on the GitHub Marketplace, audits your build in a workflow. It runs the `astro-aeo` your project installed on the folder your build wrote, uploads the findings to GitHub code scanning, adds a summary to the job, and only then fails the job, so you see the findings either way.

Add it after the step that builds your site:

<!-- generated:action -->

```yaml
permissions:
  contents: read
  security-events: write   # only needed for the SARIF upload
steps:
  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  - run: npm ci && npm run build
  - uses: ZAAI-com/Astro-AEO@2.5.0
    with:
      fail-on: error          # error, warning or none
```

<!-- /generated:action -->

Or let your AI coding assistant add it:

```text
Add the Astro-AEO GitHub Action (ZAAI-com/Astro-AEO) to this repository's CI, so every pull request is audited after the site is built. Follow the section "GitHub Action" of node_modules/astro-aeo/src/commands/audit/README.md.
```

The inputs, the outputs and the file paths in the reports are in [GitHub Action](astro-aeo/src/commands/audit/README.md#github-action).

<!-- generated:numbers-github-action -->

**In numbers:** 6 inputs, none required, and 2 outputs.

<!-- /generated:numbers-github-action -->

## Documentation

| I want to | Read |
|---|---|
| Build my site with it for the first time | [Your first build](docs/guides/first-build.md) |
| Check that it works, locally and once deployed | [Check that it works](docs/guides/check-it-works.md) |
| Deploy on my host | [Deploy on your host](docs/guides/deploy.md) |
| Fix something that does not work | [Troubleshooting](docs/guides/troubleshooting.md) |
| Look up a word these docs use | [Words these docs use](docs/guides/glossary.md) |
| Install by hand and understand the build | [Getting started and how it works](astro-aeo/src/engine/integration/README.md) |
| See every option and its default | [Configuration](astro-aeo/src/engine/config/README.md) |
| Control one page: leave it out, give it its own Markdown | [Pages](astro-aeo/src/content/page/README.md) |
| Choose which part of a page becomes Markdown | [Extraction](astro-aeo/src/content/extract/README.md), [renderers](astro-aeo/src/content/renderers/README.md) |
| Shape `llms.txt`: sections, sizes, languages, versions | [llms.txt](astro-aeo/src/content/corpus/README.md), [RAG records](astro-aeo/src/content/corpus/rag/README.md) |
| Serve Markdown on my host | [Serving](astro-aeo/src/request/serving/README.md), [static edge](astro-aeo/src/request/edge/README.md), [doctor and fix](astro-aeo/src/commands/doctor/README.md) |
| Add structured data | [AeoHead](astro-aeo/src/graph/semantic/README.md), [Schema](astro-aeo/src/graph/schema/README.md) |
| Decide which crawlers may read the site | [robots.txt and domain profile](astro-aeo/src/discovery/README.md) |
| Be indexed sooner | [Sitemap](astro-aeo/src/discovery/sitemap/README.md), [IndexNow](astro-aeo/src/discovery/indexnow/README.md) |
| Check a build or a live site | [Audit](astro-aeo/src/commands/audit/README.md), [every rule](docs/rules.md), [the command line](astro-aeo/src/commands/cli/README.md), [reports](astro-aeo/src/commands/reports/README.md) |
| Use Starlight or EmDash | [Starlight](astro-aeo/src/platforms/starlight/README.md), [EmDash CMS](astro-aeo/src/platforms/emdash/README.md) |
| Extend or observe it | [Plugins](astro-aeo/src/request/plugins/README.md), [analytics](astro-aeo/src/request/analytics/README.md), [cache](astro-aeo/src/base/cache/README.md) |
| Know what is a standard and what is measured | [Standards and compatibility](astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md), [benchmarks](astro-aeo/benchmarks/README.md), [changelog](astro-aeo/CHANGELOG.md) |

<!-- generated:numbers-documentation -->

**In numbers:** 24 feature pages, 5 guides, 14 example recipes and a rule reference that lists all 271 rules.

<!-- /generated:numbers-documentation -->

## FAQ

**Is AEO the same as SEO?**
No. SEO helps a search engine rank your page in a list of links. AEO helps an answer engine read your page and quote it in an answer. The two work together, and Astro-AEO leaves your SEO tags alone.

**Will AI assistants cite my site now?**
Nobody can promise that. Astro-AEO does the on-site part: your content is easy to find, cheap to read and described with data a machine can check. As with SEO, that is the first step. Whether you are quoted also depends on what you publish and on who else refers to it.

**Does it add JavaScript to my pages?**
No. Everything is written at build time or answered by the server. Visitors download nothing extra.

**Can I keep AI companies from training on my content?**
You can state it. One `robots.txt` policy lets search and retrieval bots in and asks training crawlers to stay out. A robots file is a request, not a lock.

**Is `llms.txt` a standard?**
It is a community proposal, not a web standard. It costs one small file, and Markdown copies and Schema.org data are useful with or without it. See [standards and compatibility](astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md).

**Why does this page show no code?**
Code lives beside the feature it belongs to, on that feature's page, where it is kept true by the tests next to it. This page says what Astro-AEO does and gives you prompts for an AI assistant, which reads those pages for you.

<!-- generated:numbers-faq -->

**In numbers:** 15 crawler names from 9 operators in the robots policy, 7 of them used for AI training, each taken from its operator's own documentation. 5 runtime dependencies, MIT license.

<!-- /generated:numbers-faq -->

## Upgrading

Upgrade notes for every release from 1.2 to 2.0 are in [astro-aeo/docs/migrating.md](astro-aeo/docs/migrating.md), and every release is in the [changelog](astro-aeo/CHANGELOG.md). The 2.0 notes are also below, with their code, because the error a 2.0 build prints for a removed key links here.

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

<!-- generated:numbers-upgrading -->

**In numbers:** 41 configuration keys from 1.0 have a new place in 2.0, each listed above.

<!-- /generated:numbers-upgrading -->

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING](.github/CONTRIBUTING.md) for the workflow, [the development guide](astro-aeo/testing/README.md) for commands and test suites, and [SECURITY](.github/SECURITY.md) to report a vulnerability.

## License

MIT (c) 2026 Manuel Gruber (ZAAI). Built and maintained by [ZAAI](https://zaai.com). Sibling project: [Jekyll-AEO](https://github.com/ZAAI-com/Jekyll-AEO).
