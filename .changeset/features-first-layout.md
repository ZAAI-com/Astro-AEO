---
"astro-aeo": minor
---

Reorganize the package's internal source layout by feature. Public import paths, the `astro-aeo`
command, the GitHub Action and all generated output are unchanged.

The documentation moved with the code. The root README is now a short landing page, and each
feature has its own reference in `src/<feature>/README.md`, which ships in the package. The pages
under `docs/` that earlier READMEs linked to remain as short pointers to the new places.

Benchmark regression explanation: the release benchmark compares against the published 1.6.0
baseline, so it still reports the Cloudflare bundle growth that 2.0.0 explained (`linkedom`
0.18.15's bundled worker). This release moves and splits source files and adds no runtime behavior.
