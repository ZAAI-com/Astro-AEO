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
