# Tool configuration

The configuration for the repository's tools lives here, so the repository root holds no tool
configuration of its own. TypeScript looks for a config by walking up from a file, so a small
stub in each package's `src/` extends the file here. Biome has no stub: its scripts name the
file here directly.

| File | Tool | Read by | Stub |
| --- | --- | --- | --- |
| `biome.base.jsonc` | Biome (lint and format) | `pnpm run lint`, `format`, `check` at the repository root, which pass `--config-path kit/config/biome.base.jsonc`, and editor Biome extensions pointed at it | None |
| `tsconfig.base.json` | TypeScript compiler options | `pnpm run typecheck` (`tsc --noEmit -p src` in `astro-aeo/`), `pnpm run typecheck:starter` and `typecheck:docs-site` (the same in `bundles/create-astro-aeo/` and `bundles/docs-site/`) and editors opening a file in a package's `src/` | `astro-aeo/src/tsconfig.json`, `bundles/create-astro-aeo/src/tsconfig.json` and `bundles/docs-site/src/tsconfig.json`: each extends it and declares its program (every `.js`, and in `astro-aeo` every `.d.ts`, under `src/` except tests) |
| `.tool-versions` | Pinned Node, Deno and Bun (asdf format) | `node-version-file`, `deno-version-file` and `bun-version-file` in `.github/actions/setup-ci/action.yml`, the one place the workflows set these up, `astro-aeo/testing/check-runtime-version.mjs` (the adapter runtime suites), and Renovate's `asdf` manager, which finds the file in any folder | None |

A local version manager that looks for `.tool-versions` in the working folder and its parents
(asdf, mise) no longer picks the pins up automatically, since the file is not at the root: install
the versions it lists yourself, or point the manager at `kit/config/.tool-versions`. Keep the file's name: Renovate and the
setup actions recognize the format by it.

Only configs shared by every package of the workspace live here. A config that belongs to one
package stays with it: the Vitest config, with its seven projects, is
`astro-aeo/testing/vitest.config.js`, described in the package's
[`testing/README.md`](../../astro-aeo/testing/README.md#vitest-projects).

Biome checks the whole repository from its root. It skips the package's fixtures, generated
schemas and benchmark data, the rule docs, release evidence, example seed data, `.astro` files,
Markdown and YAML (`files.includes` in `biome.base.jsonc`), and what `.gitignore` lists.
`src/tsconfig.json` is excluded from the tarball and from the Changeset patterns.

No `biome.json` sits at the root, so an editor's Biome extension finds no configuration by
itself: point it at `kit/config/biome.base.jsonc` (in VS Code, the `biome.configurationPath`
setting), or it formats with Biome's defaults. Keep the file's name: a config named `biome.json`
or `biome.jsonc` in a subfolder is one Biome finds by itself as a second root configuration, and
it then stops.

Code is formatted at 300 columns, so a statement stays on one line and the editor's soft wrap
does the rest. Two `biome.base.jsonc` entries keep 100 columns: an override for `examples/*/**`
(the example projects that users copy, not the two test files loose in `examples/`) and the JSON
formatter (configuration lists stay one entry per line).

Lint runs the `recommended` preset. A rule that is switched off is listed in `biome.base.jsonc`
with its reason on the line above, which is why that file is JSON with comments. A single
deliberate exception in the code takes a `// biome-ignore lint/<group>/<rule>: <reason>` comment
instead, so the rule keeps guarding everything else. Three statements carry
`// biome-ignore format`: the formatter would move a JSDoc type cast onto a wider expression
there, which changes what the cast covers.

Biome does not read JSDoc types, so it reports an import that only a type comment uses as
unused. Write such a type as `import('./file.js').Name` (or `typeof import('./file.js').name`)
and drop the import, which also keeps a type-only reference out of the run-time import graph.
