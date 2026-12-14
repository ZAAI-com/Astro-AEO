# Fixtures

Inputs and frozen expectations for the tests, grouped by kind as `fixtures/<kind>/<name>`.
Tests reach them through `fixture(kind, name)` from [`testing/paths.js`](../testing/paths.js).
Biome and Vitest's file search both leave this folder alone, so neither tool rewrites its bytes.

## Kinds

| Kind | Holds | Used by |
| --- | --- | --- |
| `sites/` | Buildable Astro projects, one per scenario (table below) | `*.e2e.test.js`, `*.ssr.test.js` and `*.dev.test.js` suites, the `demo:*` scripts |
| `golden/` | Sites with frozen expected output: `golden-1.0`, `golden-1.2`, `config-compat` | `src/engine/integration/golden-output.e2e.test.js`, `golden-1.2.e2e.test.js`, `config-compat.e2e.test.js` |
| `prebuilt/` | Committed build output (`dist-valid`, `dist-broken`, `dist-nollms`) that the validator and audit read as input | `src/commands/audit/validate.test.js`, `src/commands/audit/local.test.js`, `src/commands/audit/cli/audit-cli.test.js`, the action jobs in `.github/workflows/W1-Test.yml` |
| `html/` | `extract-real`: markup copied from live pages, with the Markdown each one converts to | `src/content/extract/real-pages.test.js` |
| `corpus/` | `plan-matrix`: one text snapshot per cell of the corpus planner matrix, plus the hook order | `src/content/corpus/corpus-plan-matrix.test.js` |
| `consumers/` | `types-consumer` (TypeScript 5.5) and `js-consumer` (JavaScript with JSDoc) | `pnpm run test:types`, `pnpm run test:types:js` |
| `adapters/` | One project per adapter (`node`, `cloudflare`, `deno`, `netlify`, `vercel`, `static-cloudflare`), the two benchmark baseline apps, and `shared/` (pages and modules the adapter projects import). The two Cloudflare projects configure their Worker in `cloudflare.config.ts` and build into `.cloudflare/output/v1/` (`@astrojs/cloudflare` 15) | `src/request/serving/adapter-build.adapters.test.js`, `adapter-runtime.adapters.test.js`, `static-cloudflare.adapters.test.js`, `testing/test-node-server-compat.mjs`, the benchmark scripts |
| `shared/` | `TabPanels.astro`, imported by the `demo` and `ssr-node` sites | The tab panel contract in `testing/contracts/tab-panels.js` |

| Site | Used by |
| --- | --- |
| `analytics-node` | `src/request/analytics/analytics.dev.test.js`, `analytics.ssr.test.js` |
| `catalog-failures` | `src/content/page/catalog-failure.e2e.test.js` |
| `demo` | `src/engine/integration/demo-site.e2e.test.js`, `src/request/serving/middleware.dev.test.js`, `pnpm run demo:dev`, `demo:build`, `demo:validate` |
| `edge-static` | `src/request/edge/edge.e2e.test.js`, `src/request/edge/cloudflare-workerd.edge.test.js` |
| `marker-failure` | `src/engine/integration/build-failure.e2e.test.js` |
| `marker-paths` | `src/content/page/marker-paths.e2e.test.js` |
| `representations-1.2` | `src/engine/integration/representations-1.2.e2e.test.js` |
| `schema-tools` | `src/graph/schema/components/schema-components.e2e.test.js` (`static/`), `schema-components.ssr.test.js` (`node/`) |
| `sitemap-filtered`, `sitemap-owned` | `src/discovery/sitemap/sitemap.e2e.test.js` |
| `ssr-mixed` | `src/request/serving/middleware-mixed.ssr.test.js` |
| `ssr-node` | `src/request/serving/middleware.ssr.test.js` |
| `starlight-static`, `starlight-node` | `src/platforms/starlight/starlight.e2e.test.js`, `starlight.ssr.test.js` |
| `starlight-versions-static`, `starlight-versions-node` | `src/platforms/starlight/starlight-versions.e2e.test.js`, `starlight-versions.ssr.test.js` |
| `static-adapter` | `src/request/serving/static-adapter-corpus.ssr.test.js` |

## One build per fixture root

A test that runs `astro build` or `astro dev` on a fixture owns that fixture root, because test
files run in parallel and two builds into one root overwrite each other's output. A new
build-spawning test gets a new fixture. Some roots are shared by suites in different Vitest
projects, never within one: `demo` (`unit` and `dev`), `analytics-node` (`dev` and `ssr`),
`edge-static` (`unit` and `edge`) and the adapter projects (`adapters-build` and
`adapters-runtime`). That is safe only while those projects run in separate invocations, as the
package scripts and the release gate run them.

## Frozen files

These files are fixed bytes. The package's [`.gitattributes`](../.gitattributes) marks them
`-text`, so Git never converts their line endings, and no test, script or tool may regenerate them.

| Files | Provenance |
| --- | --- |
| `golden/golden-1.0/expected.json` | Output of the actual 1.0 release. The site is now built from a configuration translated into canonical keys; the bytes still match, which proves the translation exact. The test checks the artifact set on every Astro major and byte identity on the major that produced it. See its [README](golden/golden-1.0/README.md) |
| `golden/config-compat/expected-1.6.json` | Output of the published 1.6.1 release for the canonical configuration. The same fixture's 1.0-spelled configuration must fail and name every removed key; keep both configurations aligned |
| `golden/golden-1.2/expected.json` | The default managed Schema.org graph introduced in 1.2 and the output of the six JSON-LD components that existed before it. See its [README](golden/golden-1.2/README.md) |
| `prebuilt/dist-valid/`, `dist-broken/`, `dist-nollms/` | Build directories the validator and audit tests assert exact findings against; `dist-broken` is broken on purpose |
| `html/extract-real/*.html` | Markup copied from live pages |

Never regenerating them means: when a test against one of these files fails, the code changed,
not the expectation. Fix the code, or treat the difference as a compatibility break that needs
an explicit decision. Do not rebuild a golden file from the current implementation, and do not
"fix" a deliberately broken input.

The `.md` files beside the HTML samples and the `corpus/plan-matrix` files are Vitest file
snapshots (`toMatchFileSnapshot`). They show converter and planner drift exactly. Update one
(`vitest -u`) only for an intended change, and review the diff like code.

The group is called `prebuilt` and not `dist` because `.gitignore` ignores every `dist/`
folder, which would hide these committed build directories from Git.

## How fixtures import the package

Fixtures import Astro-AEO the way a user's project does, through bare public specifiers:
`astro-aeo`, `astro-aeo/components`, `astro-aeo/page`, `astro-aeo/starlight`,
`astro-aeo/edge/cloudflare` and the other exports. They resolve through the self-link
`"astro-aeo": "link:."` in the root `package.json` `devDependencies`, so they exercise the real
`exports` map and work at any folder depth. The one relative import into `src/` is
`sites/schema-tools/shared/Page.astro`, which needs `src/graph/schema/serialize-jsonld.js`, a module
the package does not export.

## Benchmark baseline apps

`adapters/node-baseline` and `adapters/cloudflare-baseline` are the `node` and `cloudflare`
adapter projects without Astro-AEO: the same `src/` files and the same `site`, `base` and
`output`, with the integration left out of the configuration. The full release gate builds them
with `benchmarks/build-benchmark-baselines.mjs`, and
`benchmarks/run-release-benchmark.mjs` compares each adapter build with its baseline,
so the report shows the bytes Astro-AEO adds apart from what Astro and the adapter contribute.
`benchmarks/fixture-parity.test.js` keeps each pair's `src/` identical.
