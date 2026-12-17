# Example: a shop

A small shop: a home page, one product and a cart. Copy this folder to start your own.

```bash
npm install
npm run build
npm run audit
```

## What it shows

- **Product data built in code.** `createProduct` and `createOffer` from `astro-aeo/schema` build a product with its price, and the page writes it as Schema.org data.
- **The cart kept out.** One option excludes `/cart`: no Markdown copy, no entry in `llms.txt` or `llms-full.txt`.
- **Nothing else.** The rest is the default: a Markdown copy of every other page, `llms.txt` and `llms-full.txt`.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | The whole setup: `aeo()` with one `exclude` rule |
| [`src/pages/products/mug.astro`](src/pages/products/mug.astro) | A product page: the product is built at the top, then written in one `<script type="application/ld+json">` |
| [`src/pages/cart.astro`](src/pages/cart.astro) | The page the rule keeps out |
| [`src/pages/index.astro`](src/pages/index.astro) | The home page, which links to the product |

## What the build produces

```text
dist/
  index.html
  index.md
  products/mug/index.html
  products/mug.md
  cart/index.html
  llms.txt
  llms-full.txt
```

The cart is still built as HTML. It has no `.md` copy and is in neither text file.

The product data in `dist/products/mug/index.html`:

```json
{"@context":"https://schema.org","@type":"Product","@id":"https://www.example.com/products/mug/#product","name":"The Everyday Mug","offers":{"@type":"Offer","price":"28.00","priceCurrency":"EUR"}}
```

`dist/llms.txt`:

```markdown
# Kiln and Clay: Handmade Stoneware Shop

## Home

- [Kiln and Clay: Handmade Stoneware Shop](/index.md): Handmade stoneware, fired in small batches.

## Pages

- [The Everyday Stoneware Mug by Kiln and Clay](/products/mug.md): A 350 ml stoneware mug, dishwasher safe.
```

`npm run audit` ends with `astro-aeo audit: 0 error(s), 4 warning(s), 0 note(s) across 3 page(s) in dist`. Three warnings say a description is shorter than the 50 characters recommended for a social card. The fourth says the cart has no link to a Markdown copy, which is what the `exclude` rule asked for.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address, and change the `@id` in the product page, which repeats it.
2. Replace the pages in `src/pages/`. Give each product its real name, price and currency, and show them in the page text too: the example's page does not mention the price.
3. Add your checkout and account paths to `exclude`, next to `'/cart'`.
4. Point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
5. Delete `discovery: { sitemap: { mode: 'disabled' } }` to get a sitemap as well: the example switches it off, a real site wants it.

Next: [schema graph API](../../astro-aeo/src/graph/schema/README.md), [every option](../../astro-aeo/src/engine/config/README.md), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** a static site, with no adapter.
- **Integration:** `aeo()`.
- **Measured:** 2 pages with a Markdown copy, 3,144 bytes and 1,336 tokens as HTML, 788 bytes and 228 tokens as Markdown: 74 percent fewer bytes and 82 percent fewer tokens ([approximate count](../../astro-aeo/src/content/corpus/README.md#how-are-tokens-counted)). Taken on 2026-12-16 with 2.4.0.
- **Checked:** every release builds it, audits it (0 errors, 4 warnings) and compares the build with the figures above (`examples/examples.test.js`).

<!-- /generated:numbers -->
