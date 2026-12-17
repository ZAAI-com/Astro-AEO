---
'astro-aeo': patch
---

Starlight: a page that falls back to its rendered content (`authored-source-fallback`, for example
MDX that renders a component or an expression) now gets the same frame in its companion as a page
whose source is converted. The page title comes first as the top-level heading, and the
Previous, Next, edit and source links follow the content as `links` configures them. Before,
such a companion started with the first paragraph, so the audit raised `markdown-no-h1` for it,
and it had no footer. Rendered content that already has a top-level heading keeps its own,
once. Companions, `llms-full.txt`, chunk files and RAG records change for these pages only.
A converted page now follows the same rule: when its Markdown body has its own `# ` heading
outside code fences, the title is no longer added above it, so the companion has one top-level
heading, not two.

Companions extracted from rendered HTML drop a heading's permalink: a link whose fragment names
the heading it sits in or beside. Starlight puts such a link after every heading, and its hidden
label came through as a line like `[Section titled “Current integrations”](#current-integrations)`
(`[Abschnitt betitelt „…“](#…)` in German) under each heading. The same applies to a `#` or `¶`
link inside a heading from other tools. An inline permalink with letters or numbers of its own,
not counting hidden icons or screen-reader labels, stays a link. Links to other fragments stay
too. This changes the companions of every site whose headings carry such links; the extraction
cache is recomputed.

The audit README now says which pages `editorial-missing-attribution` (an `audit --heuristics`
note) treats as articles. Every Starlight page counts, because Starlight sets `og:type` to
`article` and the plugin adds a `TechArticle`, and `metadata: { fillMissing: true, defaults: {
author } }` satisfies the rule for the whole site. It used to say that generic pages are not
treated as articles.
