# Example: Starlight docs

A documentation site built with Starlight: a home page and one guide. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **One plugin line.** `starlightAeo()` goes into Starlight's `plugins`. It registers Astro-AEO itself, so there is no `aeo()` in `integrations`.
- **The Markdown you wrote, not a conversion.** Each docs page is published from its own source: the title becomes the top heading, and a `:::tip` aside becomes a labeled quote.
- **Docs navigation in every copy.** Each Markdown copy ends with Starlight's links to the previous and the next page.
- **Article data on each docs page.** The plugin adds a `TechArticle` with the page's title, description and language as Schema.org data.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `starlightAeo()` in Starlight's `plugins` |
| [`src/content/docs/index.md`](src/content/docs/index.md) | The home page, with a `:::tip` aside |
| [`src/content/docs/guides/install.md`](src/content/docs/guides/install.md) | A guide with a code block |
| [`src/content.config.ts`](src/content.config.ts) | Starlight's standard content collection: nothing from Astro-AEO in it |

## What the build produces

```text
dist/
  index.html
  index.md
  guides/install/index.html
  guides/install.md
  llms.txt
  llms-full.txt
  sitemap-index.xml
  sitemap-0.xml
  sitemap.xml
  404.html
  _astro/
  pagefind/
```

`sitemap-index.xml` and `sitemap-0.xml` come from Starlight. Astro-AEO adds `sitemap.xml`, a copy of the index under the usual name.

`404.html`, `_astro/` (styles and scripts) and `pagefind/` (the search index) are Starlight's own. The 404 page gets no Markdown copy and is in neither text file.

`dist/index.md`:

```markdown
# Example Docs Home

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

> **Tip: Start here**
>
> Read the [install guide](/guides/install/).

---

- Next: [Install the Example](/guides/install/)
```

`dist/llms.txt`:

```markdown
# Example Docs Home

## Home

- [Example Docs Home](/index.md): Where the example documentation starts.

## Pages

- [Install the Example](/guides/install.md): How to install the example project.
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 12 warning(s), 0 note(s) across 3 page(s) in dist`. Six warnings are about Starlight's 404 page, among them a short title, no description and no Markdown copy. The other six say the two docs pages have a short description, no `og:image` and no robots meta tag.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address, and `title` to the name of your docs.
2. Replace the pages in `src/content/docs/`. Keep one question per page and say the answer early.
3. Pass Astro-AEO options inside the plugin, as `starlightAeo({ aeo: { ... } })`. Do not add `aeo()` to `integrations` as well.
4. Nothing is switched off in this example: the sitemap is already there.

Next: [Starlight plugin](../../astro-aeo/src/platforms/starlight/README.md), [llms.txt and llms-full.txt](../../astro-aeo/src/content/corpus/README.md), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `starlightAeo()`.
- **Measured:** 2 pages with a Markdown copy, 42,645 bytes and 19,861 tokens as HTML, 815 bytes and 249 tokens as Markdown: 98 percent fewer bytes and 98 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 12 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
