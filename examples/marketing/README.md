# Example: a marketing site

A small company site: a home page and a pricing page. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **A `robots.txt` written for you.** One option switches it on. It allows every crawler and names the address of `llms.txt`.
- **Organization data on the home page.** `OrganizationJsonLd` states the company's name and web address as Schema.org data.
- **Nothing else.** The rest is the default: a Markdown copy of every page, `llms.txt` and `llms-full.txt`.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `aeo()` with `robots` switched on |
| [`src/pages/index.astro`](src/pages/index.astro) | The home page: plain `<meta>` tags and one `OrganizationJsonLd` |
| [`src/pages/pricing.astro`](src/pages/pricing.astro) | A page with nothing from Astro-AEO in it: it gets a Markdown copy all the same |

## What the build produces

```text
dist/
  index.html
  index.md
  pricing/index.html
  pricing.md
  llms.txt
  llms-full.txt
  robots.txt
```

`dist/robots.txt`:

```text
User-agent: *
Allow: /

# llms.txt: https://www.example.com/llms.txt
```

`dist/llms.txt`:

```markdown
# Acme Analytics: Product Overview Page

## Home

- [Acme Analytics: Product Overview Page](/index.md): What Acme Analytics does and who it is for.

## Pages

- [Acme Analytics Pricing and Plans Page](/pricing.md): Plans and prices for Acme Analytics.
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 3 warning(s), 0 note(s) across 2 page(s) in dist`. Two warnings say a description is shorter than the 50 characters recommended for a social card. The third says the audit did not fetch the `llms.txt` address that `robots.txt` names: an audit of a folder never goes to the network.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address: the address in `robots.txt` comes from it.
2. Replace the pages in `src/pages/`, and give `OrganizationJsonLd` your company's name.
3. Point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
4. Delete `sitemap: { mode: 'disabled' }` to get a sitemap as well: the example switches it off, a real site wants it. `robots.txt` then names the sitemap too.
5. The example allows every crawler. To allow or refuse crawlers by name, add to the `robots` option: see the robots.txt page below.

Next: [robots.txt](../../astro-aeo/src/discovery/README.md), [JSON-LD components](../../astro-aeo/src/graph/schema/README.md#json-ld-components), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **JSON-LD components:** 1 (`OrganizationJsonLd`).
- **Measured:** 2 pages with a Markdown copy, 3,039 bytes and 1,288 tokens as HTML, 821 bytes and 245 tokens as Markdown: 72 percent fewer bytes and 80 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 3 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
