# Tool configuration

The configuration for the repository's tools lives here, so the repository root holds no tool
configuration of its own. Where an editor or a tool looks for a config by walking up from a
file, a small stub at that place extends the file here, so editors keep working without setup.

| File | Tool | Read by | Stub |
| --- | --- | --- | --- |
| `biome.base.jsonc` | Biome (lint and format) | `pnpm run lint`, `format`, `check` at the repository root, and editor Biome extensions | `.biome.json` at the root: `"extends": ["./kit/config/biome.base.jsonc"]` |
| `tsconfig.base.json` | TypeScript compiler options | `pnpm run typecheck` (`tsc --noEmit -p src` in `packages/astro-aeo/`), `pnpm run typecheck:starter` (the same in `packages/create-astro-aeo/`) and editors opening a file in a package's `src/` | `packages/astro-aeo/src/tsconfig.json` and `packages/create-astro-aeo/src/tsconfig.json`: each extends it and declares its program (every `.js`, and in `astro-aeo` every `.d.ts`, under `src/` except tests) |

Only configs shared by every package of the workspace live here. A config that belongs to one
package stays with it: the Vitest config, with its seven projects, is
`packages/astro-aeo/kit/config/vitest.config.js`, described in the package's
[`test/README.md`](../../packages/astro-aeo/test/README.md#vitest-projects).

Biome checks the whole repository from its root. It skips the package's fixtures, generated
schemas and benchmark data, the rule docs, release evidence, recipe seed data, `.astro` files,
Markdown and YAML (`files.includes` in `biome.base.jsonc`). It also skips everything
`.gitignore` lists (`vcs.useIgnoreFile`), such as the starter's generated
`packages/create-astro-aeo/templates/`, which may or may not exist locally. `src/tsconfig.json`
is excluded from the tarball and from the Changeset patterns.

Code is formatted at 300 columns, so a statement stays on one line and the editor's soft wrap
does the rest. Two `biome.base.jsonc` entries keep 100 columns: an override for `recipes/**`
(example projects that users copy) and the JSON formatter (configuration lists stay one entry per
line).

Lint runs the `recommended` preset. A rule that is switched off is listed in `biome.base.jsonc`
with its reason on the line above, which is why that file is JSON with comments. A single
deliberate exception in the code takes a `// biome-ignore lint/<group>/<rule>: <reason>` comment
instead, so the rule keeps guarding everything else. Three statements carry
`// biome-ignore format`: the formatter would move a JSDoc type cast onto a wider expression
there, which changes what the cast covers.

Biome does not read JSDoc types, so it reports an import that only a type comment uses as
unused. Write such a type as `import('./file.js').Name` (or `typeof import('./file.js').name`)
and drop the import, which also keeps a type-only reference out of the run-time import graph.
