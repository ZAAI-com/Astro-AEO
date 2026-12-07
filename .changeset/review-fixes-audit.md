---
"astro-aeo": patch
---

Bug fixes:

- `astro-aeo audit` now reads code inside a block quote in a Markdown companion: a fenced block in a quote (backticks or tildes, closed by a longer run, or left open until the quote ends) no longer causes a false `markdown-html-residue` warning for the example markup it shows. The check also no longer misses real layout HTML in two cases: a backtick on each side of an HTML block line (such as `<div class="layout">` right after a paragraph line), and two escaped backticks (`` \` ``, which Turndown writes for a literal backtick) around inline markup. Hand-written or third-party companions notice this; only the audit's findings change, not the build output.
- `astro-aeo audit` no longer counts the numbers of an ordered list (`1.`, `2)`) as words of a Markdown companion, so ordered and bullet lists count alike. A companion holding only a numbered list item with a code block is now reported as `markdown-empty`, as its bullet version already was, and the word count in a `markdown-thin` warning drops by one for each numbered item. A number in a sentence, such as "version 2.", still counts.
- `astro-aeo audit --github-output` (and `--format github`) now takes `--sarif-root` too, and with it names each annotation's file from the repository root, exactly as the SARIF report does: for a project in `site/` building to `dist`, a build file is annotated as `site/dist/about/index.html` and a build diagnostic's source file as `site/src/catalog.mjs`, where they used to be `about/index.html` and `src/catalog.mjs`, which GitHub could not attach to a file. The GitHub Action already passes both options, so its pull request annotations for a project in a subfolder now point at the right files. Without `--sarif-root` the annotations are unchanged.
