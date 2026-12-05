---
"astro-aeo": minor
---

Reorganize the package's internal source layout by feature. Public import paths, the `astro-aeo`
command, the GitHub Action and all generated output are unchanged. The feature folders are grouped
into areas (`src/<area>/<feature>/`, for example `src/base/output/`). The entry files that belong
to no feature now sit in `src/entries/`, and the `exports` map points there under the same
subpaths.

The documentation moved with the code. The repository README, now `docs/README.md`, is a short
landing page, and each feature has its own reference in its folder's `README.md`, which ships in
the package. The setup prompt, the standards and compatibility page and the upgrade notes for 1.2
to 1.4 moved to `astro-aeo/docs/`. The guides that earlier READMEs linked to as separate
pages (content optimization, doctor, Google schema profiles, RAG ingestion and reports) are now
sections of the audit, doctor, schema, RAG and reports READMEs; their old GitHub addresses, linked
from the READMEs of earlier releases, no longer resolve.

The package now lives in the `astro-aeo/` folder at the root of the repository, beside the example
projects. Installing from npm is unchanged. A git dependency on the repository root
(`"astro-aeo": "github:ZAAI-com/Astro-AEO"`) no longer works with npm, yarn or Bun; install from
the npm registry, or with pnpm use `pnpm add "github:ZAAI-com/Astro-AEO#path:/astro-aeo"`.

Benchmark regression explanation: the release benchmark compares against the published 1.6.0
baseline, so it still reports the Cloudflare build output growth that 2.0.0 explained (`linkedom`
0.18.15's prebuilt worker). This release moves and splits source files and adds no runtime behavior.
The package tarball is also larger than the baseline (581 kB packed and 2.1 MB unpacked, against
495 kB and 1.9 MB in 1.6.0). Part of that is code added in 2.0.0 and 2.0.1; the rest is the
feature READMEs, which now ship with their reference and maintainer sections and never reach a
consumer's build output. Both sizes stay under the package size ceilings.
