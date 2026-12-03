---
"astro-aeo": minor
---

Reorganize the package's internal source layout by feature. Public import paths, the `astro-aeo`
command, the GitHub Action and all generated output are unchanged.

Benchmark regression explanation: the release benchmark compares against the published 1.6.0
baseline, so it still reports the Cloudflare bundle growth that 2.0.0 explained (`linkedom`
0.18.15's bundled worker). This release moves and splits source files and adds no runtime behavior.
