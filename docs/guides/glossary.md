# Words these docs use

The feature pages use a few words in a sense of their own, and a few that come from Astro. This page says what each one means in two or three sentences, in alphabetical order, and links to the page that explains it in full.

## adapter

The Astro package that lets a site run on a server or an edge host, such as `@astrojs/node` or `@astrojs/cloudflare`. A site without an adapter is only files; with one, the server itself answers requests for Markdown copies: see [What does an adapter change?](../../astro-aeo/src/request/serving/README.md#what-does-an-adapter-change) Two pages use the word for a part of their own: the renderers page for its optional MDX and Defuddle modules, and the analytics options for the place events are sent to.

## AEO

Answer Engine Optimization: publishing your content in a form a machine reads well, with the page as Markdown, the site as an index and the facts as structured data. It works beside SEO and, like SEO, it is the first step, not the whole job. See [Why](../../README.md#why) on the front page.

## answer engine

A product that answers a question in its own words and reads web pages to do so, where a search engine returns a list of links. ChatGPT, Claude, Perplexity and Google's AI answers are answer engines, and these docs also say AI assistant. See the [FAQ](../../README.md#faq) on the front page.

## artifact

A file Astro-AEO generates: a Markdown copy, `llms.txt`, `llms-full.txt`, `robots.txt`, the domain profile, the copy of the sitemap. The build log counts them (`artifact registry wrote 5 artifact(s)`), and the option `artifacts.replace` names paths of your own project that Astro-AEO may take over. See [What happens in a build](../../astro-aeo/src/engine/integration/README.md#what-happens-in-a-build).

## build folder

The folder `astro build` writes: `dist` on a static site. Most commands read it and, when you do not name a folder, look up where the last build wrote, because a server build keeps its files elsewhere (`dist/client`). `validate` defaults to `./dist` without looking up the last build. `fix`, `report traffic`, and `report changes` read no build folder. See [The build folder](../../astro-aeo/src/commands/cli/README.md#the-build-folder).

## catalog

A module of yours that lists pages the build cannot see, such as the pages of a route that renders on demand or pages that exist only in a CMS. Each entry names a path and can carry the page's title, Markdown and date. You register it under `pages.catalogs`: see [How do I list pages Astro cannot enumerate?](../../astro-aeo/src/content/page/README.md#how-do-i-list-pages-astro-cannot-enumerate)

## chunk

A piece of your content that fits a token budget (a token is the unit a language model counts text in). Chunk files, turned on with `corpus.chunks`, split the full content of a large site into several files under `/llms/`, and a chunk record is one piece of a page among the [RAG records](#rag-record). Both cut between blocks, never inside a paragraph: see [How do I split a large site into several files?](../../astro-aeo/src/content/corpus/README.md#how-do-i-split-a-large-site-into-several-files)

## companion

The Markdown copy of a page, at the page's address with `.md`: the page `/blog/first-post/` gets `/blog/first-post.md`. An AI assistant reads it without the layout, scripts and styles around the HTML, and `llms.txt` links to it. The guides call it the Markdown copy: see [Markdown companions](../../astro-aeo/src/content/markdown/README.md).

## content negotiation

Answering a request that asks for `text/markdown` at a page's own address with Markdown instead of HTML. It is off by default. The option `markdown.negotiation` turns it on for pages that render on demand, and a static site can do it in the edge layer of its host: see [How do I serve Markdown at a page's own URL?](../../astro-aeo/src/request/serving/README.md#content-negotiation)

## corpus

The `llms.txt` family of files. `llms.txt` is an index with one line per page, `llms-full.txt` holds the content of every page in one file, and optional files sit beside them, such as `llms-small.txt`, the chunk files and the manifest. See [llms.txt and llms-full.txt](../../astro-aeo/src/content/corpus/README.md).

## domain profile

An identity file at `/.well-known/domain-profile.json` that says who runs the site: one Schema.org entity with a name, a description and a contact. It is off until you set `site.profile.enabled`: see [Domain profile](../../astro-aeo/src/discovery/README.md#domain-profile).

## eligible page

A page that can be indexed and has not opted out. A page is not eligible when it is marked `noindex`, excluded with `pages.exclude`, a redirect page or tagged `<meta name="aeo" content="skip">`. Every eligible page gets a Markdown copy, unless it opted out of that one file: see [Which pages get a companion?](../../astro-aeo/src/content/markdown/README.md#which-pages-get-a-companion)

## locale

One language version of a site, as Astro's own `i18n` setting names it (`en`, `de`). By default (`i18n.indexes: 'auto'`), a site with several locales gives each one its own `llms.txt` and `llms-full.txt` in a folder of its name, and the `llms.txt` at the root lists the languages. See the [example of a site in two languages](../../examples/i18n/README.md).

## managed graph

The one JSON-LD script (structured data inside a `<script>` tag) that Astro-AEO writes and keeps in each page, marked `data-astro-aeo-graph`. It holds the Schema.org entities Astro-AEO infers (the site, the page, breadcrumbs) and the ones you pass to `AeoHead`. JSON-LD you wrote yourself is never rewritten: see [AeoHead and managed metadata](../../astro-aeo/src/graph/semantic/README.md).

## manifest

A machine-readable list of files. `/llms/manifest.json`, turned on with `corpus.manifest`, lists every corpus file and page with its hash and token count. The static edge handlers read a manifest of their own, a list of your pages and their Markdown copies: see [How do I publish a list of every file with hashes?](../../astro-aeo/src/content/corpus/README.md#how-do-i-publish-a-list-of-every-file-with-hashes)

## on-demand page

A page the server renders for each request. Its opposite is a prerendered page, which the build writes as a file. The build writes no Markdown copy for an on-demand page (the server answers its `.md` address instead), and a route with a parameter needs a [catalog](#catalog) to get its pages into `llms.txt`: see [How do pages from dynamic routes get listed?](../../astro-aeo/src/content/page/README.md#dynamic-routes-and-catalogs)

## RAG record

One line of JSON that holds a page, or one chunk of a page, for a retrieval system (RAG, retrieval-augmented generation): the text, its token count, hashes and the headings it sits under. An ingestion script reads the records and no longer has to crawl and split the site itself. Records are off by default and private when on: see [RAG records](../../astro-aeo/src/content/corpus/rag/README.md).

## section

A heading in `llms.txt` with the pages listed under it, such as "Posts". You define sections with `corpus.index.sections`, a list of rules tried in order, and a page that matches none goes to the default section, "Pages". See [How do I group pages into sections?](../../astro-aeo/src/content/corpus/README.md#sections)

<!-- generated:numbers -->

## Numbers and proof

- **On this page:** 18 terms.

<!-- /generated:numbers -->

## Next

- [Your first build](first-build.md): most of these words, in the order you meet them.
- [Troubleshooting](troubleshooting.md): symptoms, causes and fixes.
- [Documentation](../../README.md#documentation): the table of every page, on the front page.
