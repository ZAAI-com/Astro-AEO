# Configuration reference

Every option of `aeo()` with its default, in one block. All options are optional: set only what you want to change.

Read this page to look up an option's name, its default and the values it accepts. What an option does is explained on the page of its feature, and the table [below](#where-each-option-is-explained) sends you there. `starlightAeo()` and `emdashAeo()` take the same options under their `aeo` key.

## Example

Three options, on a site with a home page, one post and one draft:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [
    aeo({
      pages: { exclude: ['/drafts/**'] },
      discovery: { robots: { enabled: true } },
      site: { profile: { enabled: true, name: 'Field Notes' } },
    }),
  ],
});
```

`astro build` then ends with these lines (shortened: timestamps and other lines are left out):

```text
[astro-aeo] astro-aeo: emitted 2 .md companion files
[astro-aeo] astro-aeo: emitted /.well-known/domain-profile.json
[astro-aeo/sitemap-finalizer] astro-aeo: emitted /robots.txt
[astro-aeo] astro-aeo: artifact registry wrote 7 artifact(s): domainProfile=1, dotmd=2, llmsFullTxt=1, llmsTxt=1, robotsTxt=1, sitemapAlias=1
```

The draft has no companion (the Markdown copy of a page) and no line in `llms.txt`. The other two options each added a file. `dist/robots.txt`:

```text
User-agent: *
Allow: /

Sitemap: https://www.example.com/sitemap-index.xml
# llms.txt: https://www.example.com/llms.txt
```

`dist/.well-known/domain-profile.json`:

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Field Notes",
  "url": "https://www.example.com"
}
```

## Check it works

Build. A key that Astro-AEO does not know (here `discovery.robot`, a typing mistake) does not stop the build: it is ignored, with a warning that names its path.

```text
[WARN] [astro-aeo] astro-aeo: unknown config key "discovery.robot" (ignored)
```

A value that an option does not accept (here `validation: { failOn: 'warn' }`) stops the build and names the option (shortened: the stack trace is left out):

```text
[ERROR] [astro-aeo] An unhandled error occurred while running the "astro:config:setup" hook
astro-aeo: validation.failOn must be "error" or "warning".
```

## Where each option is explained

| Key | What it configures | Explained on |
|---|---|---|
| `site` | The site's name and description in `llms.txt`, its default locale, its organization and its domain profile (the identity file at `/.well-known/domain-profile.json`) | [llms.txt and llms-full.txt](../../content/corpus/README.md) for `name` and `description`, [robots.txt and the domain profile](../../discovery/README.md#domain-profile) for `profile`, [AeoHead and managed metadata](../../graph/semantic/README.md) for `organization` |
| `pages` | Which pages take part, how titles are cleaned, dynamic routes and catalogs | [Pages](../../content/page/README.md) |
| `markdown` | The companions | [Markdown companions](../../content/markdown/README.md), [Extraction](../../content/extract/README.md) for `extraction`, [Markdown renderers](../../content/renderers/README.md) for `renderers`, [Serving](../../request/serving/README.md) for `negotiation` and `cacheControl` |
| `corpus` | The corpus (the `llms.txt` family of files) and the URL map | [llms.txt and llms-full.txt](../../content/corpus/README.md), [RAG records](../../content/corpus/rag/README.md) for `rag`, [robots.txt and the domain profile](../../discovery/README.md) for `urlMap` |
| `i18n` | Where the corpus files go on a site in several languages | [llms.txt and llms-full.txt](../../content/corpus/README.md) |
| `cache` | Reuse of page processing between builds | [Build cache](../../base/cache/README.md) |
| `discovery` | The sitemap, `robots.txt` and IndexNow | [Sitemap](../../discovery/sitemap/README.md), [robots.txt and the domain profile](../../discovery/README.md), [IndexNow](../../discovery/indexnow/README.md) |
| `artifacts` | Paths your project already writes that Astro-AEO may replace | [Serving](../../request/serving/README.md) |
| `metadata` | Filling in head metadata that a page lacks | [AeoHead and managed metadata](../../graph/semantic/README.md) |
| `schema` | The managed Schema.org graph and the schema files | [Schema](../../graph/schema/README.md) |
| `validation` | What can fail a build | [How do I choose what fails a build?](#how-do-i-choose-what-fails-a-build) |
| `analytics` | Request analytics | [Analytics](../../request/analytics/README.md) |
| `plugins` | Plugins, among them the static edge plugins | [Plugin API](../../request/plugins/README.md), [Static edge negotiation](../../request/edge/README.md) |

## Options and defaults

Defaults are shown. A commented-out line shows an option that is unset by default, or another form an option can take.

```js
aeo({
  site: {
    name: '',                        // llms.txt heading; falls back to profile, <title>, hostname
    description: '',                 // llms.txt description; falls back to the profile description
    defaultLocale: undefined,        // BCP 47 locale used when a page supplies none
    organization: undefined,         // explicit Schema.org entity or { '@id': ... } reference

    profile: {                       // /.well-known/domain-profile.json
      enabled: false,
      name: '',                          // e.g. 'Your Site'
      description: '',                   // e.g. 'What your site is about.'
      website: '',                       // defaults to the Astro `site`
      email: '',                         // '@' -> email, http(s) -> contactPoint, else telephone
      logo: '',
      sameAs: [],                        // related profile URLs (Schema.org sameAs)
      entityType: 'Organization',        // Organization | Person | Blog | NGO | Community | Project | CreativeWork | SoftwareApplication | Thing
      origins: {},                       // origin-keyed overrides of profile fields (not enabled)
    },
  },

  pages: {
    include: ['**'],                 // path globs to include
    exclude: [],                     // path globs to exclude, e.g. ['/drafts/**']
    respectNoindex: true,            // skip pages with <meta name="robots" content="noindex">
    stripTitleSuffix: false,         // strip " | Your Brand" from titles: string | string[] | RegExp
    devDynamicDiscovery: 'startup',  // 'startup' | 'hot' (experimental) | false
    catalogs: [],                    // request-time inventory and exact descriptor modules; { module, revalidate? }
  },

  markdown: {                        // the .md companions
    enabled: true,
    strategy: 'auto',                // 'auto' is the only value
    renderers: [],                   // importable modules; inline functions are prerender-only
    alternateLink: 'auto',           // 'auto' | 'always' | 'never'
    includeLastModified: true,       // append a "Last modified" line to .md files
    frontmatter: false,              // prepend YAML frontmatter to .md files

    negotiation: 'off',              // 'off' | 'response' | 'redirect', on-demand routes only
    cacheControl: undefined,         // Cache-Control of successful Markdown responses, e.g. 'public, max-age=300';
                                     // unset inherits the page's own

    extraction: {
      selectors: ['article', 'main'],     // tried in order, first with a match wins
      removeSelectors: ['nav', 'footer'], // dropped before conversion
      keepSelectors: [],                  // preserved as minimized HTML in the Markdown
    },
  },

  corpus: {
    index: {                         // llms.txt
      enabled: true,
      sections: [{ title: 'Home', match: '/' }],  // ordered, first match wins; match: a glob, globs,
                                     // a RegExp, { locale, path } or a function (build only)
      defaultSection: 'Pages',       // section for unmatched pages, or false to drop them
      includeDescriptions: true,     // add each page's description to its line
      showLastModified: false,       // add " _(updated YYYY-MM-DD)_" to each line
      includeHtmlOnly: false,        // list no-dotmd pages (linking to HTML) instead of omitting them
    },

    full: {                          // llms-full.txt
      enabled: true,
      mode: 'all',                   // 'all' | 'index' | 'first-page-only'
    },

    small: { enabled: false, maxTokens: 20_000 },  // llms-small.txt
    chunks: { enabled: false, maxTokensPerFile: 100_000, by: 'section' },  // 'section' is the only value of `by`
    manifest: { enabled: false },    // /llms/manifest.json
    versions: undefined,             // { current: 'v2', order: ['v1'] }; opt-in partitions
    rag: { enabled: false, maxTokens: 512, publish: false }, // private locale/version JSONL
    tokenizer: undefined,            // { module, options? }; local importable module only
    compression: { gzip: false },    // deterministic static .gz siblings

    urlMap: {
      enabled: false,
      outputFilepath: 'docs/Url-Map.md', // replaced on each enabled, successful build
    },

    runtime: {
      maxPages: 50,                  // positive integer | 'unlimited'; refuses larger live corpora
    },
  },

  i18n: {
    indexes: 'auto',                 // where global and per-locale corpus files go: 'auto' | 'global' | 'locale' | 'both'
    unresolvedLanguage: 'default',   // a page whose language cannot be resolved: 'default' | 'error' | 'exclude'
  },

  cache: { enabled: true },          // reuse page-processing results between builds

  discovery: {
    sitemap: {
      mode: 'auto',                  // 'auto' | 'external' | 'disabled'
      options: {},                   // forwarded when auto-wired; filenameBase also hints user-owned output

      alias: {
        enabled: true,               // mirror the generated index when /sitemap.xml is free
        sourceFilename: 'sitemap-index.xml',  // defaults to the @astrojs/sitemap filenameBase output
        outputFilename: 'sitemap.xml',        // bare filename written at the build root; '', '.', '..' or one with '/', '\\', '?', '#', '%' or a control character warns and is not written
      },
    },

    robots: {
      enabled: false,
      policy: 'custom',                  // custom | open | search-open-training-closed | retrieval-only | closed
      universalAllow: true,              // lead with "User-agent: * / Allow: /" (suppressed if '*' is named below)
      allow: [],                          // e.g. ['Googlebot', 'OAI-SearchBot', 'Claude-SearchBot']
      disallow: [],                       // e.g. ['GPTBot', 'ClaudeBot', 'Google-Extended']
      includeSitemap: undefined,          // omitted = auto-detect; true = force; false = omit
      sitemapPath: '/sitemap-index.xml',  // defaults to the @astrojs/sitemap output name (tracks filenameBase)
      includeLlmsTxt: true,               // add a "# llms.txt:" comment line
      extraLines: [],                     // lines appended verbatim at the end
      // contentSignals: { search: true, aiInput: true, aiTrain: false },  // experimental; all three keys are required
    },

    indexNow: {
      enabled: false,
      submit: 'changed',              // 'changed' | 'all'; 'all' when state is 'stateless'
      state: 'public',                // 'public' | 'private' | 'stateless'
      strict: false,                  // true: a failed remote submission exits unsuccessfully
      key: { source: 'env', name: 'ASTRO_AEO_INDEXNOW_KEY' },  // or { source: 'file', path }; never the key itself
      // keyLocation: '/indexnow-key.txt',   // defaults to /<key>.txt
      origins: [],                    // per-origin overrides: { origin, key?, keyLocation? }
    },
  },

  artifacts: {
    replace: [],                     // exact served pathnames of existing output that Astro-AEO may replace; no globs
  },

  metadata: {
    fillMissing: false,              // never replaces authored metadata
    defaults: {},                    // explicit fallback values only: title, description, robots, openGraph,
                                     // twitter, locale, themeColor, author
  },

  schema: {
    autoInject: true,                // one managed graph on each eligible page
    infer: ['website', 'webpage', 'breadcrumbs'],  // any of these three, each at most once
    strictReferences: true,          // an unresolved reference is an error; false makes it a warning
    corpus: {
      enabled: false,
      graphPath: '/schema/graph.jsonld',   // exact pathnames; a path ending in .gz warns (written
      mapPath: '/schema/schema-map.xml',   // uncompressed, and never served at request time)
    },
  },

  validation: {
    onBuild: 'artifacts',            // 'artifacts' | 'recommended' | 'off'
    failOn: 'error',                 // 'error' | 'warning'
  },

  analytics: {                       // request analytics
    enabled: false,
    scope: 'agents',                 // 'agents' | 'all'
    sampleRate: 1,                   // a number from 0 to 1
    strict: false,                   // true: a delivery setup that fails its check is a configuration error
    adapter: { type: 'console' },    // or one of the four below
    // adapter: { type: 'jsonl', path: '.astro/aeo-analytics/events-v1.jsonl' },   // `path` defaults to this value
    // adapter: { type: 'webhook', url: 'https://...', headers: { Authorization: { env: 'AEO_TOKEN', prefix: 'Bearer ' } } },
    // adapter: { type: 'opentelemetry', endpoint: 'https://...', headers: { ... } },  // both keys optional
    // adapter: { type: 'module', module: './analytics.mjs', options: { ... } },      // `options` is optional, strict JSON
    privacy: { ip: 'omit', query: 'omit', referrer: 'omit' },  // 'omit' is the only value
  },

  plugins: [],
});
```

## How do I choose what fails a build?

`validation.onBuild` decides what can fail a build, at the severity chosen by `validation.failOn`:

- `'artifacts'` (default): diagnostics raised while generating and writing artifacts.
- `'recommended'`: the above, plus each page's own diagnostics (extraction, renderer, metadata), plus
  the audit rules a build can answer from its page model: `markdown-empty`, `markdown-thin`,
  `markdown-no-h1`, `markdown-html-residue`, `description-missing`, and the `title-duplicate`,
  `description-duplicate` and `canonical-duplicate` checks. Only `markdown-empty` is an error, so with
  the default `failOn: 'error'` a page whose companion has no text is what newly stops a build. Link,
  anchor and hreflang rules need the rendered site and run only in `astro-aeo audit`.
- `'off'`: nothing optional. Artifact integrity errors that would corrupt output still stop the build.

## What happens with a wrong value

- **An unknown key is ignored with a warning.** The build goes on (see [Check it works](#check-it-works)).
- **An invalid value stops the build.** Invalid booleans, invalid enum values and the other invalid values report their configuration path through `AeoConfigError`.
- **A `{ locale, path }` section match is checked too.** One with an unknown key, with no key, or with a `locale` or `path` that is not a non-empty string or a non-empty list of them reports its path the same way (`corpus.index.sections[0].match.lang is not supported`).
- **A module option takes a local module.** `corpus.tokenizer.module` and `analytics.adapter.module` accept a relative or absolute path, a Windows drive or UNC path, a `file:` URL in any letter case, or a package specifier, and reject any other scheme.
- **`undefined` and `null`.** A key set to `undefined` counts as absent. A whole section (such as `cache` or `corpus.rag`) set to `null` counts as omitted.
- **An option name that 2.0 removed stops the build.** See the next section.

## How do I replace an option name that 2.0 removed?

Build. A configuration that still uses a 1.x option name stops with one error that names every such key with its replacement and gives a block to paste (shortened: the stack trace is left out):

```text
[ERROR] [astro-aeo] An unhandled error occurred while running the "astro:config:setup" hook
astro-aeo: these 1.0 configuration keys were removed in 2.0:
  exclude -> pages.exclude
  robotsTxt.enabled -> discovery.robots.enabled
Replace them with:

  pages: {
    exclude: ["/drafts/**"],
  },
  discovery: {
    robots: {
      enabled: true,
    },
  },

See "Migrating to 2.0" in the astro-aeo README: https://github.com/ZAAI-com/Astro-AEO#migrating-to-20
```

## Good to know

- **Off until you configure them.** The corpus files beyond `llms.txt` and `llms-full.txt` (small, chunks, manifest, RAG records), gzip, the crawler policy presets, Content Signals and IndexNow.
- **Analytics secrets are references, never values.** Delivery headers name an environment variable that is read on the server, such as `{ Authorization: { env: 'AEO_TOKEN', prefix: 'Bearer ' } }`, never a secret value known at build time. A `content-type` header is ignored with a warning: delivery always sends its own.
- **Analytics privacy cannot be loosened.** The IP, query and referrer settings accept only `'omit'`.
- **Commands and static hosts have their own pages.** The [`audit` command](../../commands/audit/README.md) with its SARIF, JUnit, HTML, Markdown and GitHub report formats, [static edge negotiation](../../request/edge/README.md) (a plugin for `plugins` plus a handler you deploy), and the [`doctor` and `fix`](../../commands/doctor/README.md) deployment commands.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 110 in 13 sections (`pages`, `markdown`, `corpus`, `i18n`, `cache`, `analytics`, `site`, `artifacts`, `metadata`, `schema`, `validation`, `plugins` and `discovery`), none required.
- **Removed in 2.0:** 41 keys from 1.0. A build that still sets one stops with an error that names the new place.
- **JSON Schema:** `astro-aeo/schema.json` describes the same options for editors and validators.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

| File | Role |
| --- | --- |
| `config.js` | `resolveConfig`: rejects removed 1.0 keys, warns about unknown keys through the `CONFIG_SHAPE` table and about defaulted sections that are not objects (`DEFAULTED_SECTIONS`), applies defaults and calls the section validators. Also exports `DEFAULT_SECTIONS` and re-exports `assertExactPathname` and `resolveSiteMeta` (which lives in `src/content/page/site-meta.js`). |
| `config-removed.js` | The `LEGACY_MOVES` table of 1.0 keys removed in 2.0, `assertNoRemovedKeys`, `liftLegacy` and `printMigration` (the paste-ready replacement block). |
| `config-features.js` | `validateScalarOptions` (boolean and enum checks that run before defaults can hide bad input) and the resolvers for `markdown.cacheControl`, `corpus.versions`, `corpus.rag` and `analytics`. |
| `config-profile.js` | Resolves `site.profile.origins`: per-origin overrides that inherit the shared profile values but never its `enabled` flag. |
| `primitives.js` | Small validators the section files share: booleans, positive integers, string arrays, allowed keys, module references and JSON cloning. |
| `validate-corpus.js` | Validators for the `{ locale, path }` form of `corpus.index.sections[].match`, `corpus.small`, `corpus.chunks`, `corpus.manifest`, `corpus.tokenizer`, `corpus.compression` and `corpus.runtime.maxPages`. |
| `validate-discovery.js` | Validators for `i18n`, `cache`, `discovery.robots` and `discovery.indexNow`. Uses `node:net` to reject non-public IndexNow hosts. |
| `validate-options.js` | Validators for `pages.devDynamicDiscovery`, `pages.catalogs`, extraction selectors, `markdown.renderers`, `artifacts.replace`, `metadata.defaults`, `schema`, `validation` and `plugins`. |

All of it runs in Node, never at request time: `resolveConfig` is called by the integration's
`astro:config:setup` and `astro:config:done` hooks and by the IndexNow prepare provider
(`src/engine/integration/indexnow-provider.js`).

### Allowed imports

`config` may import `discovery`, `extract`, `output`, `page` and `shared`. Only `integration`,
`starlight` and `emdash` import it (the last two for `assertNoRemovedKeys`, and `emdash` for
`DEFAULT_SECTIONS`). The whole folder is in the Node zone: it may use `node:` modules, and no
edge-safe file (one built into the user's server or edge function) may import it. Code that the
runtime also needs, such as `resolveSiteMeta`, therefore lives in an edge-safe feature and is only
re-exported here. Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `assertNoRemovedKeys` runs first in `resolveConfig`. It throws one `AeoConfigError` that names
  every removed 1.0 path with its canonical path and a paste-ready block. Building that message
  never throws anything else, whatever the configuration holds.
- `LEGACY_MOVES` records the 1.0 keys removed in 2.0 and does not grow. A future rename needs its
  own deprecation cycle and major release. The migration-doc check
  (`testing/checks/check-migration-docs.mjs`) fails when the "Migrating to 2.0" table in the
  repository's root `README.md` misses a move.
- Generators read canonical paths only. Nothing outside this folder reads a 1.0 spelling.
- `CONFIG_SHAPE` in `config.js` lists every known key. An unknown key is warned about and ignored,
  not rejected; a key set to `undefined` is treated exactly like an absent key, both for warnings
  and for defaults. Subtrees marked `PASSTHROUGH` (for example `site.organization`,
  `metadata.defaults`, `corpus.tokenizer.options`) are not checked key by key. Any section (a key whose
  `CONFIG_SHAPE` entry is an object, such as `cache`, `corpus.rag` or `discovery.indexNow.key`)
  set to `null` resolves exactly like an omitted section, without a warning; a leaf or passthrough
  key set to `null` keeps its own validation. A section listed in `DEFAULTED_SECTIONS` in
  `config.js` (for example `corpus.runtime`, `schema` or `validation`) that is set to any other
  value that is not an object is warned about in the same pass and resolves to its defaults, and so
  is a `discovery.sitemap.options` that is not a plain object; the other sections reject such a
  value.
- A few values that build today but cannot work warn once in `resolveConfig` instead of throwing,
  because a minor release must not fail a configuration that builds:
  `discovery.sitemap.alias.outputFilename` that is not a bare filename, or that holds `?`, `#`, `%`
  or a control character (the alias writer refuses it, so the alias is not written and its path is
  not claimed), and, with the schema corpus
  enabled, a `schema.corpus.graphPath` or `mapPath` ending in `.gz` (the file holds plain JSON-LD
  or XML, and the request handler never serves a `.gz` path).
- Invalid values throw `AeoConfigError` (from `src/base/shared/errors.js`) with the configuration
  path in the message.
- When adding or changing an option, keep these aligned in the same change: `config.js` and
  `CONFIG_SHAPE`, `ops/generators/schema-definition.mjs`, the declarations in
  `src/entries/index.d.ts`, the configuration reference above, the CHANGELOG (through
  `pnpm changeset`), the tests, and `fixtures/consumers/types-consumer/consumer.ts`. Then run
  `pnpm run schema:generate`. Never hand-edit `schema/astro-aeo.schema.json`.
- Keep `ResolvedAstroAeoConfig` and the reads of it in `consumer.ts` current. Both typecheck
  projects use `skipLibCheck`, so an assertion placed only inside a declaration file is not a
  drift guard.

### Tests

| Test | Covers |
| --- | --- |
| `config.test.js` | `resolveConfig` defaults, validation errors, configuration warnings and `resolveSiteMeta`. |
| `config-features.test.js` | The 1.6 option contracts, including what reaches the runtime projection (`src/request/serving/build/serialize.js`). |
| `config-removed.test.js` | `LEGACY_MOVES`, the removed-key error message, `liftLegacy` and `printMigration`. |
| `src/engine/integration/config-compat.e2e.test.js` | Builds `fixtures/golden/config-compat` twice (see below). |
| `ops/generators/schema-definition.test.js` | The published configuration schema matches the validators and is fresh. |

All of them run in the `unit` project:

```bash
pnpm test src/engine/config/
pnpm test src/engine/integration/config-compat.e2e.test.js ops/generators/schema-definition.test.js
pnpm run schema:check
node testing/checks/check-migration-docs.mjs
pnpm run test:types
```

The `config-compat` fixture proves two things: its 1.0-spelled config
(`astro.legacy.config.mjs`) fails and names every key, and its canonical build
(`astro.canonical.config.mjs`) is byte-identical to `expected-1.6.json`, which the published 1.6.1
release produced. Keep both configs aligned. `expected-1.6.json` is frozen: never regenerate it
from the current implementation.
