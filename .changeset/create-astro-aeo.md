---
"create-astro-aeo": minor
---

New package: `create-astro-aeo` starts a new Astro project with Astro-AEO already set up, from one
of the 14 example recipes. Run `npm create astro-aeo@latest` (or `pnpm create astro-aeo`,
`yarn create astro-aeo`, `bun create astro-aeo`), pick a folder and a template, and optionally
install the dependencies. Every question has an option (`--template`, `--install`, `--yes`), so it
also runs in scripts and CI, and `--list` prints the templates. The templates ship inside the
package, so scaffolding works offline. It has no runtime dependencies, and it shares its version
with `astro-aeo`.
