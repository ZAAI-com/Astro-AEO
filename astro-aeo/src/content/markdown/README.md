# Markdown companions

A companion is the Markdown copy of a page, at the page's URL with `.md`: the page `/blog/first-post/` gets `/blog/first-post.md`. An AI assistant reads it without the layout, scripts and styles around the HTML, and `llms.txt` links to it. Every eligible page (a page that can be indexed and has not opted out) gets one: its authored Markdown when the page supplies it, otherwise Markdown extracted from the rendered HTML.

Companions are on by default and need no setup. Read this page to see what a companion holds, which pages get one and which options change it. The parts with more to say have pages of their own: see [Where is each part documented?](#where-is-each-part-documented)

## Example

With no `markdown` option set, the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) builds this companion for the page `/blog/first-post/`, as `dist/blog/first-post.md`:

```markdown
# Why Static Sites Still Win in Practice

This example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.

_Last modified: 2026-12-16_
```

The build also adds one tag to the `<head>` of the page, so a client that reads the HTML finds the companion:

```html
<link rel="alternate" type="text/markdown" href="/blog/first-post.md">
```

## Check it works

```bash
astro build
cat dist/blog/first-post.md
npx astro-aeo audit
```

The build log counts the companions (`astro-aeo: emitted 2 .md companion files`), and each page you expect has a `.md` file in `dist`. In `astro dev` companions are served live: open `/blog/first-post.md`. The audit warns about a page without the tag (`no-alternate-link`) and about a companion with no text, very little text or no top-level heading (`markdown-empty`, `markdown-thin`, `markdown-no-h1`).

## Options

All of these sit under `markdown` in the integration's options. The [configuration reference](../../engine/config/README.md) shows them in one block.

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `true` | Writes and serves companions. `false` turns them off for every page, together with the tag and content negotiation |
| `alternateLink` | `'auto'` | The `<link rel="alternate" type="text/markdown">` tag: `'auto'` adds it when the page has none, `'always'` replaces an existing one, `'never'` leaves the HTML alone |
| `includeLastModified` | `true` | Ends each companion with a `_Last modified: ..._` line |
| `frontmatter` | `false` | Starts each companion with YAML frontmatter: title, URL, description and last-modified date |
| `strategy` | `'auto'` | How the source of a page is chosen. `'auto'` is the only value |
| `extraction.selectors`, `extraction.removeSelectors`, `extraction.keepSelectors` | `['article', 'main']`, `['nav', 'footer']`, `[]` | Which part of the rendered HTML becomes Markdown: see [Extraction](../extract/README.md) |
| `renderers` | `[]` | Modules that make the Markdown from a page's source: see [Markdown renderers](../renderers/README.md) |
| `negotiation` | `'off'` | Content negotiation (answering a request that asks for `text/markdown` at the page's own URL): see [Content negotiation](../../request/serving/README.md#content-negotiation) |
| `cacheControl` | not set | The `Cache-Control` header of the Markdown a server generates. Not set, a response inherits the cache policy of the page: see [the cache policy of Markdown responses](../../request/serving/README.md#how-do-i-set-the-cache-policy-of-markdown-responses) |

## Which pages get a companion?

Every eligible page: one that can be indexed and has not opted out. So a page gets no companion when one of these holds:

- **It is left out of everything.** Its path matches `pages.exclude` or does not match `pages.include`, it carries `<meta name="robots" content="noindex">` (unless you set `pages.respectNoindex: false`), it carries `<meta name="aeo" content="skip">`, or it is a redirect page (one with `<meta http-equiv="refresh">`). Such a page also gets no line in `llms.txt` and no tag.
- **It opted out of the companion alone**, with `<meta name="aeo" content="no-dotmd">` or the `generateMarkdown: false` directive.
- **Companions are off**: `markdown.enabled` is `false`.

Two more cases are about where a companion comes from, not about the page:

- **The page renders on demand** (the server renders it per request). A build writes no file for it. A server answers its `.md` URL on request instead, as it does for every page that has not opted out.
- **A catalog lists the page on another origin** than the one being built. The build writes no companion for it and warns with `catalog-foreign-origin-companion`.

The meta tags, the directives and catalogs are explained in [Pages](../page/README.md).

## What does a companion hold?

Three parts, in this order:

1. **Frontmatter**, only with `markdown.frontmatter: true`.
2. **The Markdown of the page.** The page's own source if it hands one over (see [Giving a page its own source](../page/README.md#giving-a-page-its-own-source)), otherwise the output of a [renderer](../renderers/README.md) if you registered one and it returns Markdown, otherwise the Markdown [extracted](../extract/README.md) from the rendered HTML.
3. **The last-modified line**, `_Last modified: 2026-12-16_`, unless `markdown.includeLastModified` is `false` or the date is unknown.

The date comes from the page: `lastModified` on `defineAeoPage` or on a catalog descriptor, or `<meta property="article:modified_time">`. A build falls back to the last git commit of the page's source file, then to that file's modified time.

A server that answers a `.md` request composes the companion the same way as the build.

## How do I add frontmatter?

```js
// astro.config.mjs
aeo({
  markdown: { frontmatter: true },
});
```

The same companion then starts with the page's title, URL, description and date:

```markdown
---
title: "Why Static Sites Still Win in Practice"
url: https://www.example.com/blog/first-post/
description: "The case for shipping plain files."
lastModified: 2026-12-16
---

# Why Static Sites Still Win in Practice

This example page carries enough plain prose for a useful Markdown companion. ...
```

(Shortened.) `description` is left out when the page has none, and `lastModified` when the date is unknown or `includeLastModified` is `false`. The `_Last modified_` line at the end is dropped, because the frontmatter already states the date.

## How do I control the link tag in the page?

Set `markdown.alternateLink`:

- `'auto'` (the default) adds `<link rel="alternate" type="text/markdown">` only when the page has no such tag yet, so a tag you wrote yourself stays.
- `'always'` replaces an existing tag with the one that points to the companion.
- `'never'` leaves the HTML alone.

Unless the option is `'never'`, each eligible page with HTML (built, or rendered on demand through the middleware) that has a `<head>` links to its companion this way. A page without a `<head>` element gets no tag.

## Where is each part documented?

| To do this | Read |
|---|---|
| Hand over the Markdown a page was written in, instead of extracting it | [Giving a page its own source](../page/README.md#giving-a-page-its-own-source) |
| Keep one page out, or list pages the build cannot see | [Pages: per-page options, sources and catalogs](../page/README.md) |
| Choose which part of the rendered HTML becomes Markdown | [Extraction](../extract/README.md) |
| Convert MDX source, or clean noisy HTML, before it becomes Markdown | [Markdown renderers and optional adapters](../renderers/README.md) |
| Make a static host send `.md` files as Markdown, serve companions from a server, or answer `Accept: text/markdown` | [Serving .md companions and content negotiation](../../request/serving/README.md) |
| See how `llms.txt` lists the companions | [llms.txt and llms-full.txt](../corpus/README.md) |

## Good to know

- **The file name follows the path.** `/` becomes `/index.md`, and `/blog/first-post/` becomes `/blog/first-post.md`, with or without a trailing slash on the page. On a site with a `base`, the URL of the companion starts with the base.
- **A static host may send `.md` as plain text or as a download.** Set the content type once per host: see [Serving .md companions](../../request/serving/README.md#serving-md-companions), or let [`astro-aeo fix`](../../commands/doctor/README.md) write the rule.
- **Links to other versions.** With the Starlight plugin's `links.versions` option, a companion ends with a list of links to the same page in its other known versions (see [Starlight plugin](../../platforms/starlight/README.md)). Only public `http` and `https` URLs without credentials, query or fragment are listed, the text you wrote is not changed, and `llms-full.txt` and the chunk files carry the same list.
- **`llms.txt` without companions.** A page with `no-dotmd` is left out of `llms.txt` unless `corpus.index.includeHtmlOnly` lists it with a link to its HTML: see [llms.txt and llms-full.txt](../corpus/README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 11 under `markdown`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Rules:** 27 rules in the [markdown category](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#category-markdown) of the rule reference.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `markdown-doc.js` | `renderMarkdownDocument`: the body of a `.md` companion (optional frontmatter, the Markdown, the last-modified footer), and `isoDate`. Edge-safe, used at build and request time. |
| `markdown-companion.js` | `hasMarkdownCompanion`: whether a page publishes a companion under the current config, at build time or at request time. Edge-safe. |
| `page-markdown.js` | `pageMarkdown`: a page's Markdown plus the opt-in footer of links to its known versions. Edge-safe. |
| `alternate-link.js` | Detects, inserts and replaces the `<link rel="alternate" type="text/markdown">` tag in a page's `<head>`. Edge-safe. |
| `build/dotmd.js` | `emitDotMd`: writes the companions through the artifact writer and injects the alternate link into each built page. Build time. |

### Allowed imports

`markdown` may import `page` and `shared`. It is imported by `corpus`, `serving`, `audit` and
`integration`. The folder is mixed: its root files are edge-safe, meaning they are built into
the user's server or edge function and may not import `node:` modules or any Node-zone file;
`build/` is in the Node zone and may read and write files. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `renderMarkdownDocument` is the single definition of what a `.md` file contains. The build writes
  its result and the request-time server (`src/request/serving/serve/markdown.js`) returns it, so
  the two cannot disagree.
- `hasMarkdownCompanion` mirrors `emitDotMd`: Markdown disabled, the `no-dotmd` token,
  `generateMarkdown: false` and, at build time, on-demand pages all mean no companion. A
  request-time plan ignores rendering, because the middleware serves the companion of every page
  that is not opted out. The corpus planner uses the same function.
- `pageMarkdown` adds version links only when the page opts in with `versionLinks: true`, only for
  known `version` alternates with a public HTTP(S) URL (no credentials, query or fragment), and
  never changes the authored text. Companions, full corpora and chunks therefore carry the same
  `pageMarkdown` text, version-link footer included; a companion only wraps it in its optional
  frontmatter and last-modified footer (`renderMarkdownDocument`).
- `emitDotMd` writes no companion for a catalog page published on another origin and records a
  `catalog-foreign-origin-companion` warning, matching the corpus planner, which also excludes
  foreign-origin pages.
- Alternate links: `'auto'` inserts a tag only when the page has none (so re-running is a no-op),
  `'always'` replaces an existing one, `'never'` touches nothing. The href is HTML-escaped. Tags are
  inserted only into a real `<head>`; detection also accepts a bare sequence of `<link>` elements,
  because the detector is a small public helper surface.
- With a deferred artifact writer, the alternate link is a staged HTML transform named
  `markdown-alternate`, not a direct file write.

### Tests

| Test | Covers |
| --- | --- |
| `markdown-doc.test.js` | Frontmatter, the last-modified footer and quoting. |
| `markdown-companion.test.js` | Every opt-out and the build versus request-time difference. |
| `page-markdown.test.js` | Version footers, and that companions, full corpora and chunks share their bytes. |
| `alternate-link.test.js` | Insertion and replacement, including tag-like script text. |
| `build/dotmd.test.js` | `emitDotMd` and the alternate-link detectors. |

`src/engine/integration/golden-output.e2e.test.js` also compares built companions with
`fixtures/golden/golden-1.0/expected.json`, frozen output of the 1.0 release: never refresh it
from the current implementation. All run in the `unit` project:

```bash
pnpm test src/content/markdown/
pnpm test src/engine/integration/golden-output.e2e.test.js
```
