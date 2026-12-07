---
"astro-aeo": minor
---

Structured data, RAG, IndexNow, audit and doctor improvements:

- A RAG file with no record is no longer published as an empty file, whether no page in its scope is eligible or a `rag:record` hook dropped every record. The build reports one info diagnostic, `rag-no-eligible-pages`, listing the skipped paths, and request time answers 404 for them.
- `FaqJsonLd` and `HowToJsonLd` accept an optional `inLanguage` prop. It is emitted only when set, so existing output is unchanged.
- `astro-aeo doctor` now checks the Markdown content type in `public/_headers` when no provider file is in the project, and accepts `--provider <name>` to name the host. A hand-written `_headers` rule for `/*.md` that already sets `text/markdown; charset=utf-8` now counts as correct: `doctor` reports it as serving Markdown and `fix` reports nothing to change.
