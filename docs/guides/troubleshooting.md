# Troubleshooting

When Astro-AEO does something you did not expect, this page tells you why and what to change. Find what you see on your screen below: each entry gives the cause, the fix and a link to the page that explains it in full. You need a project with `astro-aeo` installed. Messages are quoted as the build, the server or the command prints them, so you can search this page for their text.

## The build

### An option I set has no effect

The key is misspelled or sits at the wrong level. Astro-AEO ignores a key it does not know and goes on, with a warning that names it. For `page` written in place of `pages`, the build log says `astro-aeo: unknown config key "page" (ignored)`.

Correct the name: [Options and defaults](../../astro-aeo/src/engine/config/README.md#options-and-defaults) lists every key. A wrong value, unlike a wrong key, stops the build: see [What happens with a wrong value](../../astro-aeo/src/engine/config/README.md#what-happens-with-a-wrong-value).

### robots.txt is still my own file, not the generated one

A file of your own wins. When `public/` already holds `robots.txt` (or `.well-known/domain-profile.json`), the build keeps your file, writes none of its own and warns:

```text
12:06:36 [WARN] [astro-aeo] astro-aeo: /robots.txt is owned by public/. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.
```

Delete your file, or add `artifacts: { replace: ['/robots.txt'] }` to the options of `aeo()`. See "A file of your own wins" in [Good to know](../../astro-aeo/src/discovery/README.md#good-to-know) on the robots page.

### How do I clear the cache?

Delete the folder of reusable results, and only that folder. Deleting all of `.astro/aeo-cache` also discards the record of which files Astro-AEO wrote and of what IndexNow has already sent.

```bash
rm -rf .astro/aeo-cache/processing-v1
```

The next build starts from nothing: its `processing cache` log line reports `0 hit(s)`. You rarely need this, because a package upgrade resets the cache on its own. See [How do I clear the cache?](../../astro-aeo/src/base/cache/README.md#how-do-i-clear-the-cache)

## Missing pages and files

### A page is missing from llms.txt

The page was left out on purpose, by one of these:

- It is marked `<meta name="robots" content="noindex">`, matches `pages.exclude`, carries `<meta name="aeo" content="skip">` or is a redirect page. Such a page is left out of every file.
- It carries `<meta name="aeo" content="no-llms">`, or `no-dotmd` (a page without a Markdown copy gets no line).
- `corpus.index.defaultSection` is `false` and no section rule matches the page.

The build records why it left a page out of every file. On a site with a drafts folder in `pages.exclude`, a page with the `skip` tag and a `noindex` page:

```bash
grep -o '{[^{}]*"stage":"skip"}' .astro/aeo-cache/trace-v1.json
```

```text
{"outcome":"excluded","pathname":"/drafts/idea","stage":"skip"}
{"outcome":"skip-token","pathname":"/skipped","stage":"skip"}
{"outcome":"noindex","pathname":"/thanks","stage":"skip"}
```

Remove the tag or the glob to list the page again. See [How do I keep a page out of the generated files?](../../astro-aeo/src/content/page/README.md#how-do-i-keep-a-page-out-of-the-generated-files)

### A page has no .md file

A page left out of every file (the first cause above) has no Markdown copy either. Otherwise the page opted out of the copy alone (`<meta name="aeo" content="no-dotmd">`), Markdown copies are off (`markdown.enabled: false`), or the page renders on demand: the build writes no file for such a page, and the server answers its `.md` address instead. See [Which pages get a companion?](../../astro-aeo/src/content/markdown/README.md#which-pages-get-a-companion)

### Pages that render on the server are missing from llms.txt

A route with a parameter that renders on demand, such as `/items/[slug]`, has no list of its pages at build time. A build with such a route and nothing that lists its pages warns:

```text
12:08:18 [WARN] [astro-aeo] astro-aeo: this build renders a page on demand, so request-time middleware owns the corpus. Dynamic page routes need pages.catalogs to appear in llms.txt and llms-full.txt.
```

Write a [catalog](glossary.md#catalog), a module of yours that lists those pages, and register it with `pages: { catalogs: [{ module: './src/aeo-catalog.js' }] }`. The module is shown in [How do I list pages Astro cannot enumerate?](../../astro-aeo/src/content/page/README.md#how-do-i-list-pages-astro-cannot-enumerate)

## Content and metadata

### The Markdown copy contains a cookie banner or a sidebar

Astro-AEO converts the page's `<article>`, or else its `<main>`, and drops only `nav` and `footer` from it. Anything else inside that element is kept. Name what to drop, and repeat the two defaults, because your list replaces them:

```js
aeo({ markdown: { extraction: { removeSelectors: ['nav', 'footer', '.cookie-banner', '.sidebar'] } } });
```

If the copy misses part of the page instead, name the content element in `selectors`. See [How do I drop something from the companion?](../../astro-aeo/src/content/extract/README.md#how-do-i-drop-something-from-the-companion)

### The audit reports a missing og:image

The page has no `<meta property="og:image">` tag. The audit line reads `! [og-image-missing] og:image is missing: /blog/first-post (/blog/first-post)`. It is a warning, so the audit still passes.

Add the tag to the page's `<head>`. To name one image for every page that has none, set `metadata: { fillMissing: true, defaults: { openGraph: { images: 'https://www.example.com/og.png' } } }`. See [How do I fill in missing metadata for the whole site?](../../astro-aeo/src/graph/semantic/README.md#how-do-i-fill-in-missing-metadata-for-the-whole-site) and the [rule reference](../rules.md#og-image-missing).

## The deployed site

### A .md address downloads as a file or shows as plain text

Your static host does not know the `.md` extension, so it sends the file as `text/plain` or as a download. `npx astro-aeo fix` writes the one header rule the host needs, and shows the change first (here on a Netlify project):

```text
astro-aeo fix: would create public/_headers (dry run, nothing written):

+ # astro-aeo:start markdown-mime
+ /*.md
+   Content-Type: text/markdown; charset=utf-8
+ # astro-aeo:end markdown-mime

Run again with --write to apply. The current file is backed up first.
```

Run `npx astro-aeo fix --write`, then deploy. `fix` edits the files of Cloudflare Pages, Netlify, Vercel and Render. For another host, name it (`npx astro-aeo fix --provider nginx`) and it prints a snippet. See [How do I make my host serve `.md` as Markdown?](../../astro-aeo/src/commands/doctor/README.md#how-do-i-make-my-host-serve-md-as-markdown)

### doctor marks every check unverified

That is the right answer without `--url`: local files cannot prove what is deployed. The report ends with `Pass --url <page> to verify the deployment.`, so give it one page of the deployed site: `npx astro-aeo doctor --url https://www.example.com/`. See [What the statuses mean](../../astro-aeo/src/commands/doctor/README.md#what-the-statuses-mean).

### llms.txt answers 404 on my server

A deployed server answers `llms.txt` and the other site-wide files only when the origin of the request matches the configured `site`. Check that `site` is your production address. With the Node adapter, also add `security: { allowedDomains: [{ hostname: 'www.example.com' }] }` to the Astro config (beside `site`, not inside `aeo()`), or the server sees `localhost`. A built server on your own machine follows the same rule, so test it with the site's host name: `curl -H 'Host: www.example.com' http://localhost:4321/llms.txt`. See [Why does my server answer 404 for llms.txt?](../../astro-aeo/src/request/serving/README.md#why-does-my-server-answer-404-for-llmstxt)

### llms.txt answers 503

A server never answers with a list that has pages missing, so it answers `503` instead. The usual cause is a site with more pages than `corpus.runtime.maxPages` (50 by default), and the body of the response names the cause. The two-page ssr example, built with a limit of 1, answers (shortened to the status line and the body):

```text
HTTP/1.1 503 Service Unavailable

astro-aeo: request-time corpus contains 2 pages, exceeding corpus.runtime.maxPages (1).
```

Raise the limit, for example `corpus: { runtime: { maxPages: 500 } }`, when your server can absorb rendering every page for one request. The other causes (a page that cannot be rendered, Astro 6.0 to 6.2) are in [When the server answers 503](../../astro-aeo/src/content/corpus/README.md#when-the-server-answers-503).

### A request for text/markdown still gets HTML

[Content negotiation](glossary.md#content-negotiation) is off by default, and it works only on pages that render on demand. A site without an [adapter](glossary.md#adapter) is only files, so a build that asks for it there warns:

```text
12:06:38 [WARN] [astro-aeo] astro-aeo: markdown.negotiation is "response" but this project has no adapter, so every route is prerendered and none can negotiate. Astro does not expose request headers to a prerendered route. Add an adapter and mark the routes that should negotiate with `export const prerender = false`, or set markdown.negotiation to "off". The .md companions are unaffected.
```

On a server-rendered site, set `markdown: { negotiation: 'response' }`. On a static site on Cloudflare, Netlify or Vercel, add the [edge handler](../../astro-aeo/src/request/edge/README.md) of your host. Then check the request: Markdown must outrank HTML in the `Accept` header, so `*/*` gets HTML. See [Why does a prerendered page not negotiate?](../../astro-aeo/src/request/serving/README.md#why-does-a-prerendered-page-not-negotiate)

## After an upgrade

### The build fails with a removed-key error after upgrading to 2.0

2.0 removed the 1.0 option names that 1.x still accepted with a warning. The build stops and prints the replacement, ready to paste (shortened: the first line and the stack trace are left out):

```text
astro-aeo: these 1.0 configuration keys were removed in 2.0:
  exclude -> pages.exclude
Replace them with:

  pages: {
    exclude: ["/drafts/**"],
  },

See "Migrating to 2.0" in the astro-aeo README: https://github.com/ZAAI-com/Astro-AEO#migrating-to-20
```

Replace the old keys with the printed block and build again. See [How do I replace an option name that 2.0 removed?](../../astro-aeo/src/engine/config/README.md#how-do-i-replace-an-option-name-that-20-removed) The table of every removed key is in [Migrating to 2.0](../../README.md#migrating-to-20).

### The Markdown copies changed after an upgrade

Several releases improved how a page becomes Markdown: tables, figures, code blocks that carry their language, tab panels. A copy can therefore differ although you changed nothing, and the first build after an upgrade processes every page again. Read the notes for the versions you skipped in [Migrating from earlier versions](../../astro-aeo/docs/migrating.md) and in the [changelog](../../astro-aeo/CHANGELOG.md).

## Questions people ask

General questions (is AEO the same as SEO, will AI assistants cite my site, is `llms.txt` a standard) are answered in the [FAQ](../../README.md#faq) of the front page. These come up while fixing things:

**A build failed halfway. Did Astro-AEO write half of its files?**
No. Astro-AEO holds its files back and commits them at the very end, all of them or none. The error you see is always the original one, so fix that and build again: see [When a build fails](../../astro-aeo/src/engine/integration/README.md#when-a-build-fails).

**Does a request for a `.md` address go through my login?**
With an adapter, yes: the request is sent back through your routing, so your own middleware and its authentication apply to it as they do to the HTML ([What does an adapter change?](../../astro-aeo/src/request/serving/README.md#what-does-an-adapter-change)). A server builds `llms.txt` without the caller's credentials, so a page that denies anonymous access is left out of it ([llms.txt on a server](../../astro-aeo/src/content/corpus/README.md#request-time-corpora)).

**Why is the `corpus` score of my audit `unknown`?**
The audit scores that category only when the build has an `llms/manifest.json` to inspect, and `corpus.manifest.enabled` writes one. A category shown as `unknown` is left out of the overall score: see [What the scores mean](../../astro-aeo/src/commands/audit/README.md#what-the-scores-mean).

**Does `astro dev` show the same files as a build?**
It serves the Markdown copies, `llms.txt`, `robots.txt` and the domain profile live, so you can open `/llms.txt` or `/index.md` on the dev server. The build output remains the source of truth, and the dev server shows a preview of it: see [What the dev server serves](../../astro-aeo/src/engine/integration/README.md#what-the-dev-server-serves).

**Can I commit or deploy `.astro/aeo-cache`?**
No. Everything in it is private: keep `.astro/` in your `.gitignore`, and never copy the folder into the output you deploy. See [What is in the folder, and what is private?](../../astro-aeo/src/base/cache/README.md#what-is-in-the-folder-and-what-is-private)

<!-- generated:numbers -->

## Numbers and proof

- **On this page:** 15 symptoms.
- **Rules:** 271, each listed in the [rule reference](../rules.md) under the ID that a finding shows in brackets.

<!-- /generated:numbers -->

## Next

- [Check that it works](check-it-works.md): the audit and `doctor`, step by step.
- [Deploy on your host](deploy.md): what each host needs to serve these files.
- [Words these docs use](glossary.md): companion, corpus, catalog and the rest.
