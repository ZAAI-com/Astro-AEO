# Tool configuration

The configuration for the repository's tools lives here, so the repository root holds no tool
configuration of its own. Where an editor or a tool looks for a config by walking up from a
file, a small stub at that place extends the file here, so editors keep working without setup.

| File | Tool | Read by | Stub |
| --- | --- | --- | --- |
| `biome.base.jsonc` | Biome (lint and format) | `pnpm run lint`, `format`, `check`, and editor Biome extensions | `.biome.json` at the root: `"extends": ["./kit/config/biome.base.jsonc"]` |
| `tsconfig.base.json` | TypeScript compiler options | `pnpm run typecheck` (`tsc --noEmit -p src`) and editors opening a file in `src/` | `src/tsconfig.json`: extends it and declares the program (every `.js` and `.d.ts` under `src/` except tests) |
| `vitest.config.js` | Vitest | Every package test script, the Node floor leg of `.github/workflows/W1-Test.yml`, and `compatibility-report.mjs --run-parity` | None: each caller passes `--config kit/config/vitest.config.js --project <name>` |

Biome skips fixtures, generated schemas and rule docs, release evidence, benchmark data, recipe
seed data, `.astro` files, Markdown and YAML (`files.includes` in `biome.base.jsonc`).
`src/tsconfig.json` is excluded from the tarball and from the Changeset patterns.

Lint runs the `recommended` preset. A rule that is switched off is listed in `biome.base.jsonc`
with its reason on the line above, which is why that file is JSON with comments. A single
deliberate exception in the code takes a `// biome-ignore lint/<group>/<rule>: <reason>` comment
instead, so the rule keeps guarding everything else. Three statements carry
`// biome-ignore format`: the formatter would move a JSDoc type cast onto a wider expression
there, which changes what the cast covers.

Biome does not read JSDoc types, so it reports an import that only a type comment uses as
unused. Write such a type as `import('./file.js').Name` (or `typeof import('./file.js').name`)
and drop the import, which also keeps a type-only reference out of the run-time import graph.

## Vitest projects

`vitest.config.js` defines seven named projects. A caller must pass `--project`: with
`projects` set, a bare `vitest run` would run every suite, the slow opt-in ones included. It
must also pass `--config`, because Vitest does not discover this file outside the working
directory.

| Project | Runs | Script |
| --- | --- | --- |
| `unit` | `src/**` and `kit/**` tests, `test/repo/`, `test/e2e/`; not `*.dev.test.js` or `*.ssr.test.js` | `pnpm test` |
| `ssr` | `src/**/*.ssr.test.js` | `pnpm run test:ssr` |
| `dev` | `src/**/*.dev.test.js`, one file at a time | `pnpm run test:dev` |
| `adapters-build` | `test/adapters/build.test.js` | `pnpm run test:adapters:build` |
| `adapters-runtime` | `test/adapters/runtime.test.js`, and `static-cloudflare.test.js` when Cloudflare is selected | `pnpm run test:adapters:runtime` |
| `edge` | `test/edge/**` | `pnpm run test:edge` |
| `recipes` | `test/recipes/**` | `pnpm run test:recipes` |

The adapter, edge and recipe projects run one file at a time with longer timeouts.
`ASTRO_AEO_ADAPTER_RUNTIMES` (default `node,cloudflare,deno,bun`) selects the runtimes
`adapters-runtime` exercises. One global setup, `test/setup/clear-processing-caches.js`, runs
once per run whichever projects are selected; [`test/README.md`](../../packages/astro-aeo/test/README.md) explains
it.
