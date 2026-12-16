# Example: a blog

A blog with dated posts. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **Posts grouped in `llms.txt`.** One option puts every page under `/blog/` in its own "Posts" section.
- **Article data on each post.** `ArticleJsonLd` states the headline, date and author as Schema.org data.
- **Nothing else.** The rest is the default: a Markdown copy of every page and `llms-full.txt`.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `aeo()` with one `sections` rule |
| [`src/pages/blog/first-post.astro`](src/pages/blog/first-post.astro) | A post: plain `<meta>` tags and one `ArticleJsonLd` |
| [`src/pages/index.astro`](src/pages/index.astro) | The home page, which lands in the "Pages" section |

## What the build produces

```text
dist/
  index.html
  index.md
  blog/first-post/index.html
  blog/first-post.md
  llms.txt
  llms-full.txt
```

`dist/llms.txt`:

```markdown
# Field Notes: A Blog About Static Sites

## Posts

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.

## Pages

- [Field Notes: A Blog About Static Sites](/index.md): Notes on building fast static sites.
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 2 warning(s), 0 note(s) across 2 page(s) in dist`. Both warnings say a description is shorter than the 50 characters recommended for a social card.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address.
2. Replace the pages in `src/pages/`. Keep one question per page and say the answer early.
3. Point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
4. Delete `discovery: { sitemap: { mode: 'disabled' } }` to get a sitemap as well: the example switches it off, a real site wants it.

Next: [llms.txt sections](../../astro-aeo/src/content/corpus/README.md), [JSON-LD components](../../astro-aeo/src/graph/schema/README.md#json-ld-components), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **JSON-LD components:** 1 (`ArticleJsonLd`).
- **Checked:** every release builds it and audits the build with no errors (`examples/examples.test.js`).

<!-- /generated:numbers -->
