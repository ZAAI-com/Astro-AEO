# Your first build

At the end of this guide your build folder (the folder `astro build` writes, `dist`) holds a Markdown copy of every page, an `llms.txt` index, an `llms-full.txt` with all your content and a sitemap, beside your HTML. That makes the site ready for AI search; as with SEO, this on-site work is the first step, not the whole job.

You need an Astro site on Astro 6 or newer, Node 22.22.1 or newer, and about five minutes.

- **With an AI coding assistant.** Paste the [setup prompt](https://zaai.com/astro-aeo/setup-prompt/) into Claude Code, Cursor or a similar assistant while it is pointed at your project. It does the steps below for you. It also turns on a `robots.txt` and a file that says who runs the site (the domain profile), which this guide leaves to its last section.
- **Starlight and EmDash sites** are set up differently, with `starlightAeo()` or `emdashAeo()` in place of `aeo()`. Start from [Starlight](../../astro-aeo/src/platforms/starlight/README.md) or [EmDash CMS](../../astro-aeo/src/platforms/emdash/README.md) instead of this guide.

## 1. Install the package

Run this in your Astro project:

```bash
npx astro add astro-aeo
```

Astro's installer adds the package and puts the integration into your Astro config. To do it by hand, run `npm install astro-aeo` and add the `import` line and `aeo()` of step 2 yourself.

Other ways to install, such as from git with pnpm, are in [Install](../../astro-aeo/src/engine/integration/README.md#install).

## 2. Set your site's address

Open your Astro config and make sure it sets `site`, your production address, beside the integration:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [aeo()],
});
```

Without `site` the build writes no sitemap and warns about it, and the links inside the Markdown copies stay relative. `aeo()` needs no options: everything in this guide is what the defaults do.

## 3. Build

```bash
npm run build
```

The build log now ends with lines from Astro-AEO. These are from the two pages of the [blog example](../../examples/blog/README.md), built with the config of step 2 (shortened: Astro's own lines and one cache line are left out):

```text
12:02:59 [astro-aeo] astro-aeo: emitted 2 .md companion files
12:02:59 [astro-aeo] astro-aeo: planned 2 corpus artifact(s)
12:02:59 [@astrojs/sitemap] `sitemap-index.xml` created at `dist`
12:02:59 [astro-aeo/sitemap-finalizer] astro-aeo: emitted /sitemap.xml
12:02:59 [astro-aeo] astro-aeo: artifact registry wrote 5 artifact(s): dotmd=2, llmsFullTxt=1, llmsTxt=1, sitemapAlias=1
```

Two words in it are this package's own: a [companion](glossary.md#companion) is the Markdown copy of a page, and the [corpus](glossary.md#corpus) is the `llms.txt` family of files.

## 4. Look at what the build wrote

List the build folder:

```bash
find dist -type f | sort
```

```text
dist/blog/first-post.md
dist/blog/first-post/index.html
dist/index.html
dist/index.md
dist/llms-full.txt
dist/llms.txt
dist/sitemap-0.xml
dist/sitemap-index.xml
dist/sitemap.xml
```

The HTML files are the pages you already had. Every other file is new, and there are four kinds.

### A Markdown copy beside each page

`index.md` is the home page and `blog/first-post.md` is the post: the content of the page, without the layout, scripts and styles around it.

```bash
cat dist/index.md
```

```markdown
# Field Notes: A Blog About Static Sites

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

[Read the first post](https://www.example.com/blog/first-post/)

_Last modified: 2026-12-16_
```

Each HTML page also gained a `<link rel="alternate" type="text/markdown">` tag that points to its copy, and one Schema.org graph (structured data that describes the page). [Markdown companions](../../astro-aeo/src/content/markdown/README.md) says which pages get a copy and what it holds.

### llms.txt

An index of the site with one line per page: its title, a link to its Markdown copy and its description.

```bash
cat dist/llms.txt
```

```markdown
# Field Notes: A Blog About Static Sites

## Home

- [Field Notes: A Blog About Static Sites](/index.md): Notes on building fast static sites.

## Pages

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.
```

"Home" and "Pages" are the default headings. You can set your own (see below).

### llms-full.txt

The content of every page in one file, each page under its title, address and description. An AI assistant reads `llms.txt` to learn what the site holds and `llms-full.txt` to take it in at once. [llms.txt and llms-full.txt](../../astro-aeo/src/content/corpus/README.md) covers both files.

### The sitemap

`sitemap-index.xml` and `sitemap-0.xml` come from the official `@astrojs/sitemap`, which Astro-AEO registered for you. `sitemap.xml` is a copy of the index, so the conventional address `/sitemap.xml` answers too. If you already use `@astrojs/sitemap`, yours stays in use: see [Sitemap](../../astro-aeo/src/discovery/sitemap/README.md).

You do not have to build to see these files. In `astro dev`, `llms.txt` and the Markdown copies are served live: open `/llms.txt` or `/index.md` on the dev server.

## What most sites set next

- **A robots policy and a domain profile.** A `robots.txt` that tells search and AI crawlers what they may read, and an identity file that says who runs the site. Both are off until you turn them on: [robots.txt and the domain profile](../../astro-aeo/src/discovery/README.md).
- **Sections in `llms.txt`.** Headings of your own, such as "Posts" or "Guides", for groups of pages: [How do I group pages into sections?](../../astro-aeo/src/content/corpus/README.md#sections)
- **JSON-LD components.** Structured data for an FAQ, an article, a product and more: [JSON-LD components](../../astro-aeo/src/graph/schema/README.md#json-ld-components).

<!-- generated:numbers -->

## Numbers and proof

- **Needs:** Astro 6.0.0 or newer and Node 22.22.1 or newer.
- **Options:** 110, none required.
- **Runtime dependencies:** 5.

<!-- /generated:numbers -->

## Next

- [Check that it works](check-it-works.md): audit the build, then ask the deployed site.
- [Deploy on your host](deploy.md): what your host needs to serve these files as Markdown.
