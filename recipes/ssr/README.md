# Recipe: ssr

On-demand rendering with the Node adapter: content negotiation at the page URL, and a catalog so request-time pages reach the corpus.

```bash
npm install
npm run build
npm run audit
```

Ask for Markdown at the URL of a page, and for `llms.txt` under the configured site:

```bash
node dist/server/entry.mjs &
curl -H 'Accept: text/markdown' http://localhost:4321/items/widget/
curl -H 'Host: recipe.example.com' http://localhost:4321/llms.txt
```

Aggregate files are answered for the configured `site` origin, hence the `Host` header. The Node
adapter keeps that header only because `astro.config.mjs` lists the host in `security.allowedDomains`.
