# Kit: maintainer tooling

`kit/` is everything a maintainer runs and nothing a user receives. The package's `files` list
ships only `src`, `schema`, `README.md` and `LICENSE`, and the tarball check in
`kit/scripts/release/package-smoke.mjs` fails if repository tooling reaches the packed package.

| Folder | Holds |
| --- | --- |
| [`config/`](../../../kit/config/README.md) | Biome, TypeScript and Vitest configuration |
| [`scripts/`](scripts/README.md) | The release gate, schema generators, standalone checks and their shared helpers |
| [`benchmarks/`](benchmarks/README.md) | Performance harnesses, their thresholds and committed measurements |

## Finding the roots

Tools never locate the repository from their own position. They import the two roots from
[`kit/scripts/lib/paths.mjs`](scripts/lib/paths.mjs), which walks up from its own folder to a
marker file:

| Export | Marker | Holds |
| --- | --- | --- |
| `PACKAGE_ROOT` | nearest `package.json` | The published package: `src`, `schema`, `package.json`, `CHANGELOG.md` |
| `REPO_ROOT` | nearest `pnpm-workspace.yaml` | The repository: `.changeset`, `.github`, `action.yml`, `docs`, `recipes`, `.tool-versions` |

The two are the same directory today. They differ once the package moves into a workspace
folder, and then no tool needs an edit. Tests take the same roots through
[`test/setup/paths.js`](../test/setup/paths.js).

Only `paths.mjs` may find a root from its own location. No other file under `kit/scripts/` or
`kit/benchmarks/` may count `..` from `import.meta.url`; `test/repo/roots.test.js` fails on any
line that does. (Imports such as `'../../../src/config/config.js'` are ordinary module imports
and are allowed.)

## Common commands

| Command | Does |
| --- | --- |
| `pnpm test` | The `unit` Vitest project: colocated unit, CLI and build e2e tests, plus `test/repo/` and `test/e2e/` |
| `pnpm test path/to/file.test.js` | One file of the `unit` project |
| `pnpm run test:watch` | The `unit` project in watch mode |
| `pnpm run test:dev` | Dev-server e2e tests (`*.dev.test.js`, starts `astro dev`) |
| `pnpm run test:ssr` | Adapter e2e tests (`*.ssr.test.js`, builds and boots `@astrojs/node`) |
| `pnpm run test:adapters` | Builds the five adapter fixtures, then runs the request contract on Node, workerd, Deno and Bun |
| `pnpm run test:edge` | The Cloudflare edge handler in workerd |
| `pnpm run test:recipes` | Builds and audits every project in `recipes/` |
| `pnpm run test:trailing` | Trailing-slash matrix under a base path on the Node adapter |
| `pnpm run typecheck` | `tsc` over the source JSDoc (`src/tsconfig.json`) |
| `pnpm run test:types` | Public declarations on TypeScript 5.5 (`test/fixtures/consumers/types-consumer`) |
| `pnpm run test:types:js` | The same for a JavaScript consumer (`test/fixtures/consumers/js-consumer`) |
| `pnpm run format` / `lint` / `check` | Biome: format in place, report lint violations, and the check CI enforces (formatting, lint errors and warnings) |
| `pnpm run schema:generate` | Regenerates the JSON schemas in `schema/` |
| `pnpm run schema:check` | Fails if a committed schema is stale |
| `pnpm run changeset:check` | Changeset coverage since `origin/main` |
| `pnpm run benchmark` / `benchmark:check` | The microbenchmark, without or with its ceilings |
| `pnpm run benchmark:audit` | The offline audit of 10,000 pages, with ceilings |
| `pnpm run benchmark:projects` | Real-project and warm-cache evidence against `1.6.0` |
| `pnpm run package:smoke` | Packs the package, installs it into a scratch Astro project and builds it |
| `pnpm run compat:report` | Writes the compatibility report under `docs/release-evidence/` |
| `pnpm run release:check -- --quick` | The quick release gate; drop `--quick` for the full gate |

[`scripts/README.md`](scripts/README.md) describes what each gate runs, and
[`test/README.md`](../test/README.md) describes the Vitest projects.
