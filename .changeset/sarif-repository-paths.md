---
"astro-aeo": minor
---

- `astro-aeo audit --format sarif` takes a new `--sarif-root <path>` option: the build directory's path from the repository root. With it, every SARIF file location starts at the repository root, which is how GitHub code scanning reads it: a built file as `site/dist/blog/index.html`, and a source file named by a build diagnostic as `site/src/catalog.mjs`, relative to the project that holds the build directory. Without the option the SARIF report is unchanged. Code scanning can only show files that are in the commit, so findings in git-ignored build output name the right path but still have no file to open.
- The GitHub Action passes `--sarif-root` for you when `target` is a folder inside the repository and the project's `astro-aeo` is 2.2.0 or later, so its code scanning alerts name files from the repository root (`site/dist/blog/index.html` for `working-directory: site` and `target: dist`). With an older `astro-aeo` or a URL target the report is as before. An absolute `sarif-file` no longer skips the upload without a message: the report is uploaded whenever it was written.
