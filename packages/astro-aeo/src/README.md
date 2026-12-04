# Source map

`src/` is the shipped code. It holds one folder per feature and, at its root, only the files
`package.json` exports (plus this README and `tsconfig.json`). The layout is data in
[`test/repo/architecture.config.js`](../test/repo/architecture.config.js), and
[`test/repo/architecture.test.js`](../test/repo/architecture.test.js) enforces every rule on
this page. Paths on this page are relative to the package folder, `packages/astro-aeo/`. User
documentation starts at the repository [README](../../../docs/README.md).

## Entry files

Every `package.json` export that points into `src/`. The owner of a root entry comes from
`ENTRY_OWNERS`; a nested entry belongs to the feature folder it sits in.

| Subpath | File | Types | Owner | Zone |
| --- | --- | --- | --- | --- |
| `astro-aeo` | `src/index.js` | `src/index.d.ts` | integration | Node |
| `astro-aeo/components` | `src/components.js` | `src/components.d.ts` | components (a unit of its own) | edge-safe |
| `astro-aeo/page` | `src/page.js` | `src/page.d.ts` | page | edge-safe |
| `astro-aeo/content` | `src/content.js` | `src/content.d.ts` | page | edge-safe |
| `astro-aeo/extract` | `src/extract.js` | `src/extract.d.ts` | extract | edge-safe |
| `astro-aeo/schema` | `src/schema.js` | `src/schema.d.ts` | schema | edge-safe |
| `astro-aeo/middleware` | `src/middleware.js` | `src/middleware.d.ts` | serving | edge-safe |
| `astro-aeo/mdx` | `src/mdx.js` | `src/adapters.d.ts` | renderers | edge-safe |
| `astro-aeo/defuddle` | `src/defuddle.js` | `src/adapters.d.ts` | renderers | edge-safe |
| `astro-aeo/analytics` | `src/analytics.js` | `src/analytics.d.ts` | analytics | edge-safe |
| `astro-aeo/edge` | `src/edge.js` | `src/edge.d.ts` | edge | edge-safe |
| `astro-aeo/edge/cloudflare` | `src/edge/cloudflare.js` | `src/edge/cloudflare.d.ts` | edge | edge-safe |
| `astro-aeo/edge/netlify` | `src/edge/netlify.js` | `src/edge/netlify.d.ts` | edge | edge-safe |
| `astro-aeo/edge/vercel` | `src/edge/vercel.js` | `src/edge/vercel.d.ts` | edge | edge-safe |
| `astro-aeo/starlight` | `src/starlight.js` | `src/starlight.d.ts` | starlight | Node |
| `astro-aeo/starlight/route-data` | `src/starlight/route-data.js` | none | starlight | edge-safe |
| `astro-aeo/emdash` | `src/emdash.js` | `src/emdash.d.ts` | emdash | Node |
| `astro-aeo/emdash/catalog` | `src/emdash/catalog.js` | none | emdash | edge-safe |

The bin `astro-aeo` is `src/cli/astro-aeo.js`. It is a dependency unit of its own (`bin`), apart
from the helpers beside it in `src/cli/`. `src/components.js` re-exports components from page,
semantic and schema, so it is a unit of its own too (`components`). The comment on
`ENTRY_OWNERS` explains why each would otherwise close a cycle. The other exports point into
`schema/` (generated JSON schemas) and `package.json`.

## Features

| Folder | Purpose | Zone |
| --- | --- | --- |
| [`analytics`](analytics/README.md) | Opt-in request analytics: observation middleware, delivery, the JSONL sink | edge-safe, except `build/`, `node/` |
| [`audit`](audit/README.md) | Audit engine, rule registry, validator, and the `audit` command with its report formats | Node |
| [`cache`](cache/README.md) | Incremental processing cache, private build evidence, diagnostics manifest | Node |
| [`cli`](cli/README.md) | The `astro-aeo` bin entry and the formatting, I/O and CSP helpers its commands share | Node |
| [`config`](config/README.md) | Resolves and validates configuration, including the removed 1.0 keys | Node |
| [`corpus`](corpus/README.md) | `llms.txt`, `llms-full.txt`, chunks, manifests, versions and RAG records | edge-safe, except `build/` |
| [`discovery`](discovery/README.md) | `robots.txt`, domain profile, crawler registry, URL map, sitemap, IndexNow | edge-safe, except `build/`, `cli/` |
| [`doctor`](doctor/README.md) | `astro-aeo doctor` and `astro-aeo fix` | Node |
| [`edge`](edge/README.md) | Static edge negotiation: the build plugin and the Cloudflare, Netlify and Vercel handlers | edge-safe, except `build/` |
| [`emdash`](emdash/README.md) | EmDash CMS integration and its catalog | edge-safe (entry `src/emdash.js` is Node) |
| [`extract`](extract/README.md) | Turns rendered HTML into Markdown: selectors, DOM passes, Turndown | edge-safe |
| [`integration`](integration/README.md) | The Astro integration: hooks, build stages, fallback routes | Node |
| [`markdown`](markdown/README.md) | `.md` companions and the alternate link tag | edge-safe, except `build/` |
| [`output`](output/README.md) | The build's single artifact writer, ownership ledger and file transaction | edge-safe, except `build/` |
| [`page`](page/README.md) | Page model: per-page options, `AeoPage`, sources, catalogs, build collection | edge-safe, except `build/` |
| [`plugins`](plugins/README.md) | Plugin API: validation, stages, build and request-time dispatch | edge-safe, except `build/` |
| [`renderers`](renderers/README.md) | Source-aware Markdown renderers and the MDX and Defuddle adapters | edge-safe, except `build/` |
| [`reports`](reports/README.md) | Read-only `astro-aeo report` data reports | Node |
| [`schema`](schema/README.md) | Schema.org graph API, JSON-LD components, Google profile checks | edge-safe |
| [`semantic`](semantic/README.md) | `AeoHead` and the managed head metadata and graph | edge-safe |
| [`serving`](serving/README.md) | Request-time middleware: `.md` companions, negotiation, owned artifacts | edge-safe, except `build/` |
| [`shared`](shared/README.md) | Small helpers any feature may use; imports no feature | edge-safe, except `node/` |
| [`starlight`](starlight/README.md) | Starlight plugin | edge-safe (entry `src/starlight.js` is Node) |

Most feature READMEs are user documentation first, and they ship in the npm package. `output`
and `shared` have no user-facing behavior, so their READMEs are for maintainers only. Those two
and this page are excluded from the package (`files` in `package.json`).

## Where code may run

Every file under `src/` is in one of two zones.

- **Node zone.** A file in a Node feature (`audit`, `cache`, `cli`, `config`, `doctor`,
  `integration`, `reports`), a file below a `build/`, `cli/` or `node/` folder of any feature,
  and the root entries `src/index.js`, `src/starlight.js` and `src/emdash.js`. This code runs
  only in Node: in Astro's build and config hooks, in the dev server, or in the CLI.
- **Edge-safe.** Everything else. It is bundled into consumers' SSR and edge output, so it must
  not import `node:` or a Node builtin, may reach only other edge-safe files, may import only
  the allowed bare packages (`turndown`, `linkedom/worker`, `astro:*`, `astro-aeo:*`,
  `virtual:astro-aeo/*`, plus one optional peer each for `src/mdx.js` and `src/defuddle.js`),
  and may not use `eval`, the `Function` constructor or a computed `import()`.

A folder inside a feature has one of these names, or a sub-area name the config declares for
that feature (`SUB_AREAS`):

| Folder | Zone | Holds |
| --- | --- | --- |
| `build/` | Node | Build-time code |
| `cli/` | Node | A command's code. Only the bin entry and files in the same folder may import it |
| `node/` | Node | Other Node-only code, such as `src/shared/node/` and `src/analytics/node/` |
| `runtime/` | edge-safe | Request-time code |
| `components/` | edge-safe | Astro components |

The declared sub-areas are `shared/html`, `shared/http`, `audit/formats`, `corpus/rag`,
`corpus/versions`, `discovery/indexnow`, `discovery/sitemap`, `doctor/fix`,
`integration/build-stages`, `integration/hooks` and `serving/serve`. A sub-area takes its zone
from its feature and from any zone folder inside it.

## Which feature may import which

A unit may import, at run time, only the units in its row (type references are exempt). Rows
follow the config's order: each unit names only units above it, so the graph has no cycle.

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
last import goes. One more pin: `schema` reaches outside itself only through
`src/schema/json.js` importing `src/shared/html/canonical.js`, so the schema code could become
a package of its own with one helper copied.

## Adding a file

1. Put the file in the feature folder that owns the behavior. Build-time, command and other
   Node-only code goes in that feature's `build/`, `cli/` or `node/` folder; request-time code
   stays outside them.
2. Put its test beside it as `<name>.test.js`. Name it `*.e2e.test.js` if it runs `astro build`,
   `*.dev.test.js` if it starts `astro dev`, and `*.ssr.test.js` if it builds and boots an
   adapter server. Whole-package suites go in `test/e2e/`, repository checks in `test/repo/`.
   [`test/README.md`](../test/README.md) lists the projects that collect each kind.
3. Update nothing else if the folder already exists and the imports fit the table above. Run
   `pnpm test test/repo/architecture.test.js`; each failure names its rule (`R1` to `R14`), the
   file and the import.

Edit `architecture.config.js` only when the structure really changes:

| Change | Update |
| --- | --- |
| New import between two features | Add the pair to `ALLOW`, if the direction is right |
| New subfolder name inside a feature | `SUB_AREAS` for that feature |
| New feature | `FEATURES`, an `ALLOW` row in dependency order, `NODE_FEATURES` if it is Node-only, and a README |
| New file at the `src/` root | It must be an export target: `package.json` `exports`, an `ENTRY_OWNERS` row, its declaration, and `NODE_ENTRIES` if it is Node-only |
| Many files added | Optionally raise `FLOORS`, the minimum counts that stop a broken collector from passing |
