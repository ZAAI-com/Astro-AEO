# Example: a local business

A bakery with one page. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **Business data built in code.** `createLocalBusiness` from `astro-aeo/schema` builds the business with its name and phone number, and the page writes it as Schema.org data.
- **A domain profile.** `site.profile` writes `/.well-known/domain-profile.json`: one small file that says who runs the site.
- **A site name in `llms.txt`.** The name and description of the profile also start `llms.txt` and `llms-full.txt`.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `aeo()` with a `site.profile` |
| [`src/pages/index.astro`](src/pages/index.astro) | The page: the business is built at the top, then written in one `<script type="application/ld+json">` |

## What the build produces

```text
dist/
  index.html
  index.md
  llms.txt
  llms-full.txt
  .well-known/domain-profile.json
```

`dist/.well-known/domain-profile.json`:

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Harbor Street Bakery",
  "description": "A neighborhood bakery.",
  "url": "https://www.example.com",
  "email": "hello@www.example.com"
}
```

`dist/llms.txt`:

```markdown
# Harbor Street Bakery

> A neighborhood bakery.

## Home

- [Harbor Street Bakery: Bread Baked Every Morning](/index.md): Sourdough, rye and pastries, baked daily on Harbor Street.
```

The business data in `dist/index.html`:

```json
{"@context":"https://schema.org","@type":"LocalBusiness","@id":"https://www.example.com/#bakery","name":"Harbor Street Bakery","telephone":"+49 30 0000000"}
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 0 warning(s), 0 note(s) across 1 page(s) in dist`. There is no warning here: the description of this page is longer than the 50 characters recommended for a social card.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address, and change the `@id` in `src/pages/index.astro`, which repeats it.
2. Fill `site.profile` with your own name, description and email.
3. Give `createLocalBusiness` your real name and phone number: the number in the example is a placeholder.
4. Replace the page text, and point `og:image` at an image of your own: the page names `https://www.example.com/og.png`, which the example does not ship.
5. Delete `sitemap: { mode: 'disabled' }` to get a sitemap as well: the example switches it off, a real site wants it.

Next: [domain profile](../../astro-aeo/src/discovery/README.md), [schema graph API](../../astro-aeo/src/graph/schema/README.md), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **Measured:** 1 page with a Markdown copy, 1,685 bytes and 720 tokens as HTML, 371 bytes and 106 tokens as Markdown: 77 percent fewer bytes and 85 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 0 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
