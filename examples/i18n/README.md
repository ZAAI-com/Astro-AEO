# Example: a site in two languages

One page in English and the same page in German. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **One `llms.txt` per language.** Astro's own `i18n` setting names the languages. The build writes `/en/llms.txt` and `/de/llms.txt`, each with its `llms-full.txt`.
- **A list of languages at the root.** `/llms.txt` links to the file of each language.
- **`hreflang` links in both directions.** Each page names both languages in its `<head>`, and the audit checks that every such link points to a page that links back.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | Astro's `i18n` block with two locales, and `aeo()` with `i18n: { indexes: 'auto' }` (the default, written out) |
| [`src/pages/index.astro`](src/pages/index.astro) | The English page: `lang="en"` and two `hreflang` links |
| [`src/pages/de/index.astro`](src/pages/de/index.astro) | The German page at `/de/`: `lang="de"` and the same two links |

## What the build produces

```text
dist/
  index.html
  index.md
  de/index.html
  de.md
  llms.txt
  en/llms.txt
  en/llms-full.txt
  de/llms.txt
  de/llms-full.txt
```

The English page is served at `/`, but its text files are under `/en/`.

`dist/llms.txt`:

```markdown
# Tidewater Guides: Coastal Walks in English

## Languages

- [en](/en/llms.txt)
- [de](/de/llms.txt)
```

`dist/de/llms.txt`:

```markdown
# Tidewater Guides: Coastal Walks in English

## Home

- [Tidewater Guides: Wanderungen an der Nordsee](/de.md): Wanderfuehrer fuer die noerdliche Kueste.
```

Every file starts with the title of the English home page, the German one too, because the example sets no site name.

`npm run audit` ends with `astro-aeo audit: 0 error(s), 3 warning(s), 0 note(s) across 2 page(s) in dist`. Two warnings say a description is shorter than the 50 characters recommended for a social card. The third says the root has an `llms.txt` but no `llms-full.txt`: that is how this layout works, the full text is in the folder of each language.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address, and change the `hreflang` addresses in both pages, which repeat it.
2. List your languages in Astro's `i18n` block. The default language stays at the root of `src/pages/`, and every other one gets a folder, like `de/` here.
3. Add `site: { name: 'Your site' }` to `aeo()`: every file then starts with that name.
4. Replace the pages, and point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
5. Delete `discovery: { sitemap: { mode: 'disabled' } }` to get a sitemap as well: the example switches it off, a real site wants it.
6. `indexes: 'auto'` is the default, so you can delete it. Its other values are in the list of every option, below.

Next: [llms.txt and llms-full.txt](../../astro-aeo/src/content/corpus/README.md), [every option](../../astro-aeo/src/engine/config/README.md), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **Measured:** 2 pages with a Markdown copy, 3,135 bytes and 1,336 tokens as HTML, 811 bytes and 246 tokens as Markdown: 74 percent fewer bytes and 81 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 3 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
