# Example: a server-rendered site

A site whose pages render on each request, with the Node adapter. Copy this folder to start your own.

```bash
npm install
npm run build
```

## What it shows

- **Markdown at the page's own address.** With `negotiation: 'response'`, a request that asks for `text/markdown` gets Markdown at the same URL that serves the HTML.
- **A catalog for pages the build cannot see.** `/items/[slug]` renders on request, so the build has no list of its pages. `src/aeo-catalog.js` names them, and that puts them in `llms.txt`.
- **Text files made by the server.** The build writes no `.md` file and no `llms.txt`. The server answers them when asked.

## Files to read

| File | What to look at |
|---|---|
| [`astro.config.mjs`](astro.config.mjs) | `output: 'server'` with the Node adapter, `security.allowedDomains`, and `aeo()` with `negotiation` and one catalog |
| [`src/aeo-catalog.js`](src/aeo-catalog.js) | The catalog: one entry, which becomes the page `/items/widget` |
| [`src/pages/items/[slug].astro`](src/pages/items/[slug].astro) | The page that renders on request, for any slug |
| [`src/pages/index.astro`](src/pages/index.astro) | The home page: a fixed address, so it is listed without the catalog |

## What the build produces

```text
dist/
  client/
  server/entry.mjs
  server/virtual_astro_middleware.mjs
  server/chunks/
```

`dist/client/` is empty: no page is built ahead of time, so there is no HTML file, no `.md` file and no `llms.txt` on disk. `dist/server/entry.mjs` is the server.

Ask for Markdown at the URL of a page, and for `llms.txt` under the configured site:

```bash
node dist/server/entry.mjs &
curl -H 'Accept: text/markdown' http://localhost:4321/items/widget/
curl -H 'Host: www.example.com' http://localhost:4321/llms.txt
```

The first `curl` prints the page as Markdown:

```markdown
# Ledger Inventory Item Detail and Stock Page

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

Item: widget
```

The second prints `llms.txt`:

```markdown
# Ledger: Live Inventory for Small Warehouses

## Home

- [Ledger: Live Inventory for Small Warehouses](/index.md): Ledger shows live stock levels.

## Pages

- [Ledger Inventory Item Detail and Stock Page](/items/widget.md): Live stock for one item.
```

Aggregate files are answered for the configured `site` origin, hence the `Host` header. The Node adapter keeps that header only because `astro.config.mjs` lists the host in `security.allowedDomains`. Without the header, `llms.txt` answers `404`.

`npm run audit` does not pass in this example. It ends with `astro-aeo audit: 1 error(s), 3 warning(s), 0 note(s) across 0 page(s) in dist`. The error is `no-html`: this build has no HTML files to read. The warnings come from the same fact: no `llms.txt` on disk, no built HTML for `/items/widget`, and a build record that names `dist/client` while the script audits `dist`.

Audit the running server instead:

```bash
npx astro-aeo audit http://localhost:4321/ --allow-loopback
```

It ends with `astro-aeo audit: 0 error(s), 0 warning(s), 1 note(s) across 2 page(s) in http://localhost:4321/`. The note says the audit accepted the `localhost` address because of `--allow-loopback`. Leave the flag out when you audit a deployed site.

## Make it yours

1. Set `site` in `astro.config.mjs` to your address, and put the same host in `security.allowedDomains`. The two must agree, or `llms.txt` answers `404`.
2. Make `entries` in `src/aeo-catalog.js` return your real records. Only the pages the catalog names reach `llms.txt`: `/items/gadget/` renders here too, but is not listed.
3. Replace the pages in `src/pages/`, and point `og:image` at an image of your own: the pages name `https://www.example.com/og.png`, which the example does not ship.
4. Delete `discovery: { sitemap: { mode: 'disabled' } }` to get a sitemap as well. It lists the home page only: a page that renders on request, such as `/items/widget/`, is not in it.

Next: [content negotiation](../../astro-aeo/src/request/serving/README.md), [catalogs](../../astro-aeo/src/content/page/README.md), [llms.txt on a server](../../astro-aeo/src/content/corpus/README.md), [audit](../../astro-aeo/src/commands/audit/README.md), [all examples](../README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** rendered on demand with `@astrojs/node`.
- **Integration:** `aeo()`.
- **Checked:** every release builds it (`examples/examples.test.js`). Its pages render on demand, so the build has no page files to audit.

<!-- /generated:numbers -->
