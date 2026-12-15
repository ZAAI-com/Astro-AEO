---
'astro-aeo': minor
---

RAG records now also split an HTML table that alone exceeds `corpus.rag.maxTokens`, as they split
a Markdown table. Companions keep a table as HTML when it has merged cells (`colspan`,
`rowspan`) or lists and paragraphs in its cells, and such a table used to stay whole as one
`oversized` record with a `rag-chunk-over-budget` warning. It is now cut between the rows of its
body. Every piece repeats the opening `<table>` tag, any caption, the header rows and `<tbody>`
before its rows and `</tbody></table>` after them, so each piece is a complete table, and every
piece after the first starts with the line `(continued)`. The header rows are those of
`<thead>`, or without one the leading rows of only `<th>` cells. Rows that a body cell's
`rowspan` covers stay in one piece. A table the cut cannot keep intact (a nested table, a
`<tfoot>`, a second `<thead>` or `<tbody>`, a comment or script inside it, a row without its end
tag) stays whole and flagged as before. Only pages with such a table get different records (that
table's text and hashes, and the ordinals and IDs of the chunks after it). The processing cache
stage moves to `rag-records-v3`, so records cached by 2.4.0 are recomputed.
