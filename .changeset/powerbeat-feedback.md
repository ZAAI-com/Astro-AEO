---
"astro-aeo": minor
---

Structured data, RAG, IndexNow, audit and doctor improvements:

- A RAG file with no record is no longer published as an empty file, whether no page in its scope is eligible or a `rag:record` hook dropped every record. The build reports one info diagnostic, `rag-no-eligible-pages`, listing the skipped paths, and request time answers 404 for them.
- `FaqJsonLd` and `HowToJsonLd` accept an optional `inLanguage` prop. It is emitted only when set, so existing output is unchanged.
