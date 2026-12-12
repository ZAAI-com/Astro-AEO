# Configuration reference

All options are optional. Defaults are shown.

```js
aeo({
  site: {
    name: '',                        // llms.txt heading; falls back to profile, <title>, hostname
    description: '',
    defaultLocale: undefined,        // BCP 47 locale used when a page supplies none
    organization: undefined,         // explicit Schema.org entity or { '@id': ... } reference

    profile: {                       // /.well-known/domain-profile.json
      enabled: false,
      name: '',                          // e.g. 'Your Site'
      description: '',                   // e.g. 'What your site is about.'
      website: '',                       // defaults to the Astro `site`
      email: '',                         // '@' -> email, http(s) -> contactPoint, else telephone
      logo: '',
      sameAs: [],
      entityType: 'Organization',        // Organization | Person | Blog | ...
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
    strategy: 'auto',
    renderers: [],                   // importable modules; inline functions are prerender-only
    alternateLink: 'auto',           // 'auto' | 'always' | 'never'
    includeLastModified: true,
    frontmatter: false,              // prepend YAML frontmatter to .md files

    negotiation: 'off',              // 'off' | 'response' | 'redirect', on-demand routes only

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
      includeDescriptions: true,
      showLastModified: false,
      includeHtmlOnly: false,        // list no-dotmd pages (linking to HTML) instead of omitting them
    },

    full: {                          // llms-full.txt
      enabled: true,
      mode: 'all',                   // 'all' | 'index' | 'first-page-only'
    },

    small: { enabled: false, maxTokens: 20_000 },
    chunks: { enabled: false, maxTokensPerFile: 100_000, by: 'section' },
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
    indexes: 'auto',                 // 'auto' | 'global' | 'locale' | 'both'
    unresolvedLanguage: 'default',  // 'default' | 'error' | 'exclude'
  },

  cache: { enabled: true },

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
      includeLlmsTxt: true,
      extraLines: [],
      // contentSignals: { search: true, aiInput: true, aiTrain: false },
    },

    indexNow: {
      enabled: false,
      submit: 'changed',              // 'changed' | 'all'; 'all' when state is 'stateless'
      state: 'public',                // 'public' | 'private' | 'stateless'
      strict: false,
      key: { source: 'env', name: 'ASTRO_AEO_INDEXNOW_KEY' },
      // keyLocation: '/indexnow-key.txt',
      origins: [],
    },
  },

  artifacts: {
    replace: [],                     // exact served pathnames only; no globs
  },

  metadata: {
    fillMissing: false,              // never replaces authored metadata
    defaults: {},                    // explicit fallback values only
  },

  schema: {
    autoInject: true,
    infer: ['website', 'webpage', 'breadcrumbs'],
    strictReferences: true,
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

  plugins: [],
});
```

All 1.3 corpus, i18n, cache, crawler, and IndexNow outputs shown above are implemented. New corpus
families, gzip, crawler presets, Content Signals, and IndexNow remain disabled until configured. The
1.4 `audit` command and its SARIF, JUnit, HTML, Markdown, and GitHub report formats are implemented
(see [Audit](../../commands/audit/README.md)), and so are
[static edge negotiation](../../request/edge/README.md) and the
[`doctor` and `fix`](../../commands/doctor/README.md) deployment commands.

`validation.onBuild` decides what can fail a build, at the severity chosen by `validation.failOn`:

- `'artifacts'` (default): diagnostics raised while generating and writing artifacts.
- `'recommended'`: the above, plus each page's own diagnostics (extraction, renderer, metadata), plus
  the audit rules a build can answer from its page model: `markdown-empty`, `markdown-thin`,
  `markdown-no-h1`, `markdown-html-residue`, `description-missing`, and the `title-duplicate`,
  `description-duplicate` and `canonical-duplicate` checks. Only `markdown-empty` is an error, so with
  the default `failOn: 'error'` a page whose companion has no text is what newly stops a build. Link,
  anchor and hreflang rules need the rendered site and run only in `astro-aeo audit`.
- `'off'`: nothing optional. Artifact integrity errors that would corrupt output still stop the build.

The additional opt-in configuration contracts are `markdown.cacheControl` (an HTTP header
value, omitted to inherit), `corpus.rag` (`enabled: false`, `maxTokens: 512`, `publish: false`),
and `analytics` (`enabled: false`, `scope: 'agents'`, `sampleRate: 1`, `strict: false`).
Analytics adapters use a `type` of `console`, `jsonl`, `webhook`, `opentelemetry`, or `module`.
IP, query and referrer privacy settings accept only `'omit'`. Delivery headers use runtime
environment references such as `{ Authorization: { env: 'AEO_TOKEN', prefix: 'Bearer ' } }`,
never build-time secret values. A `content-type` header is ignored with a warning: delivery always
sends its own. Invalid booleans, enum values and new options report their
configuration path through `AeoConfigError`, and so does a `{ locale, path }` section match with an
unknown key, no key, or a `locale` or `path` that is not a non-empty string or a non-empty list of
them (`corpus.index.sections[0].match.lang is not supported`). A module option (`corpus.tokenizer.module`,
`analytics.adapter.module`) accepts a relative or absolute path, a Windows drive or UNC path, a
`file:` URL in any letter case, or a package specifier, and rejects any other scheme.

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
