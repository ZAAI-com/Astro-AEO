---
"astro-aeo": minor
---

- `astro-aeo audit --format sarif` takes a new `--sarif-root <path>` option: the build directory's path from the repository root. With it, every SARIF file location starts at the repository root, which is how GitHub code scanning reads it: a built file as `site/dist/blog/index.html`, and a source file named by a build diagnostic as `site/src/catalog.mjs`, relative to the project that holds the build directory. Without the option the SARIF report is unchanged. Code scanning can only show files that are in the commit, so findings in git-ignored build output name the right path but still have no file to open.
