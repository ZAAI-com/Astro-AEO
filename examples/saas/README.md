# Example: a SaaS site

A product site with a signed-in app: the public pages are for readers, the app stays out. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **An app area kept out.** One option excludes every page under `/app/`: no Markdown copy, no entry in `llms.txt` or `llms-full.txt`.
- **Questions and answers on the FAQ.** `FaqJsonLd` states each question with its answer as Schema.org data.
- **Nothing else.** The rest is the default: a Markdown copy of every public page, `llms.txt` and `llms-full.txt`.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `aeo()` with one `exclude` rule |
| [`src/pages/faq.astro`](src/pages/faq.astro) | The FAQ: plain `<meta>` tags and one `FaqJsonLd` with a list of questions |
| [`src/pages/app/dashboard.astro`](src/pages/app/dashboard.astro) | The page the rule keeps out |
| [`src/pages/index.astro`](src/pages/index.astro) | The home page, which lands in the "Home" section |

## What the build produces

```text
dist/
  index.html
  index.md
  faq/index.html
  faq.md
  app/dashboard/index.html
  llms.txt
  llms-full.txt
```

The dashboard is still built as HTML. It has no `.md` copy and is in neither text file.

`dist/llms.txt`:

```markdown
# Beacon: Uptime Monitoring for Small Teams

## Home

- [Beacon: Uptime Monitoring for Small Teams](/index.md): Beacon watches your endpoints and tells you first.

## Pages

- [Beacon Frequently Asked Questions Page](/faq.md): Answers about Beacon uptime monitoring.
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 3 warning(s), 0 note(s) across 3 page(s) in dist`. Two warnings say a description is shorter than the 50 characters recommended for a social card. The third says the dashboard has no link to a Markdown copy, which is what the `exclude` rule asked for.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address.
2. Change `'/app/**'` to the paths of your own app, account or admin pages. The rule is what keeps them out: without it the dashboard is listed.
3. Replace the pages in `src/pages/`. Write your own questions into `FaqJsonLd`, and show the same questions and answers in the page text: the example's page does not.
4. Point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
5. Delete `discovery: { sitemap: { mode: 'disabled' } }` to get a sitemap as well: the example switches it off, a real site wants it.

Next: [every option](../../astro-aeo/src/engine/config/README.md), [JSON-LD components](../../astro-aeo/src/graph/schema/README.md#json-ld-components), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **JSON-LD components:** 1 (`FaqJsonLd`).
- **Measured:** 2 pages with a Markdown copy, 3,142 bytes and 1,336 tokens as HTML, 787 bytes and 232 tokens as Markdown: 74 percent fewer bytes and 82 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 3 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
