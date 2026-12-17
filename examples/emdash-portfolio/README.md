# EmDash Portfolio template example

A thin mirror of EmDash's **Portfolio** template (`npm create emdash@latest -- --template portfolio`) at
EmDash 1.0.1: the same routes, collections, and seed content, with plain markup instead of the
template's styling and without the remote sample images. It shows what `emdashAeo()` does for a site
scaffolded from that template. The [emdash](../emdash/) example shows a site that mixes templates,
and [emdash-cloudflare](../emdash-cloudflare/) shows the Cloudflare wiring, which leaves these
options unchanged.

To add Astro-AEO to your own Portfolio site, install `astro-aeo` and add one integration after
`emdash()`:

```js
import emdashAeo from 'astro-aeo/emdash';

integrations: [react(), emdash({ /* ... */ }), emdashAeo()],
```

## What ends up in `llms.txt`

| Route | Source | Listed |
|---|---|---|
| `/`, `/work`, `/contact` | fixed pages | yes |
| `/work/{slug}` | `projects`, pattern `/work/{slug}` | every published project |
| `/about` | `pages`, pattern `/{slug}`, served by the fixed `about.astro` | yes, once |
| `/rss.xml`, `/404`, `/_emdash/**` | | no |

No options are needed.

## Run it

Run these in the folder that holds this README:

```bash
npm run db:setup   # creates data.db from seed/seed.json (emdash seed)
npm run dev        # http://localhost:4321, admin at /_emdash/admin
npm run build && npm start
curl -H "Host: www.example.com" http://127.0.0.1:4321/llms.txt
curl http://127.0.0.1:4321/work/volta-web.md
```

Aggregate files are answered for the configured
`site` origin, hence the `Host` header. The Node adapter builds the request URL from that
header only because `astro.config.mjs` lists the host in `security.allowedDomains`; the raw header
itself still reaches `request.headers` either way.

<!-- generated:numbers -->

## Numbers and proof

- **Kind:** an EmDash site on `@astrojs/node`, rendered on demand.
- **Integration:** `emdashAeo()`.
- **JSON-LD components:** 2 (`ArticleJsonLd` and `OrganizationJsonLd`).
- **Checked:** every release builds it, audits it and serves it from a seeded database (`examples/emdash.test.js`).

<!-- /generated:numbers -->
