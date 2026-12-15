# Private RAG records

Enable `corpus.rag: { enabled: true, maxTokens: 512, publish: false }` to write private
page and heading-aware chunk records under `.astro/aeo-cache/rag-v1/`. The index identifies
locale/version files, their hashes, the shared snapshot/trace build digest, and build-time
incompleteness. Every file uses mode `0600`. Unlike sanitized evidence, these exports contain
published Markdown text. Held MDX bodies and rendered HTML never enter the records.
Records need absolute canonical URLs, so RAG requires a configured Astro `site`. Without one,
the build reports `corpus-rag-origin-missing` and plans the other corpus families without RAG.

Set `publish: true` explicitly to generate ownership-managed `/llms/rag.jsonl` artifacts.
Global, locale, combined and automatic layouts follow the corpus topology, including archive
prefixes below locale prefixes and the Astro base. Enabled static gzip adds deterministic siblings;
runtime uses transport compression. Public JSONL uses `application/x-ndjson; charset=utf-8`.
A file whose scope holds no eligible page (every page `noindex`, opted out with `no-llms` or
`no-llms-full`, or excluded from the corpus) would hold no record, so it is not published at all:
no file, no gzip sibling and no manifest entry, and a request for its path answers `404` like any
other corpus path the plan does not hold. The same holds for a file whose every record a
`rag:record` hook drops, at build and at request time. Each locale file is decided on its own, so
a locale with records keeps its file. A static build reports the skipped files once, in one
`rag-no-eligible-pages` finding (severity `info`) that counts them, names both causes and lists
their paths. When request-time middleware owns the corpus, the build keeps the paths reserved and
reports nothing, because the request-time plan decides.
On-demand inventories generate complete public exports at request time, subject to the same
live-corpus compatibility and completeness limits. Their private build index declares
`buildTimeIncomplete: true`, even when it contains no records.

Records expose stable page/chunk IDs, published text, actual tokenizer counts, approximation and
fallback identity, content/page hashes, headings, oversized status and flat metadata. The chunk
budget counts complete candidate text, including non-additive custom counters. Headings stay with
their first block. A table (Markdown or HTML), list or code fence that alone exceeds `maxTokens` is split, where it
can be, into records of its own (see [Oversized tables, lists and code](#oversized-tables-lists-and-code));
prose and any other unit over the budget stay whole, `oversized`, with `rag-chunk-over-budget`. Page records are complete and not subject to the chunk budget. RAG respects
indexing, corpus and locale-fallback exclusions, but does not inherit `full.mode` truncation.

`rag:record` hooks may drop one record or replace it to enrich flat metadata. Identity, URL/locale/
version topology, text, headings, and measurements stay immutable. Use `page:transform` for text
changes before tokenization. Invalid replacements and isolation withhold the export; only explicitly
recoverable thrown exceptions keep the last valid record. Hooks receive a complete tokenizer plan. A custom counter failure on replacement metadata
restarts every family/version with the fallback counter and revalidates hooks.
Exported schemas are `astro-aeo/rag-record.schema.json` and `astro-aeo/rag-index.schema.json`;
root declarations expose `RagRecordV1` and `RagIndexV1`.

See [RAG ingestion examples](#framework-mappings) for LangChain and LlamaIndex mappings without adding
framework dependencies to Astro-AEO.

## Oversized tables, lists and code

A unit (a block with the headings in front of it) that alone exceeds `corpus.rag.maxTokens` is
split when it is a table, a list or a code fence, so that each part fits the budget:

- A table (a block whose first two lines are a header row and a delimiter row such as
  `| --- |`) is split between rows. Every piece repeats the header and delimiter rows.
- An HTML table (a block that is exactly one `<table>` element, as a companion keeps a table
  with merged cells or lists in its cells) is split between the rows of its body. Every piece
  repeats everything before the first body row (the `<table>` tag, a caption, the header rows
  and `<tbody>`) and everything after the last (`</tbody></table>`), so each piece is a complete
  table. The header rows are those of `<thead>`, or without one the leading rows of only `<th>`
  cells. Rows that a body cell's `rowspan` covers stay together in one piece (`rowspan="0"`
  keeps the rest of the body together). Rows are cut from the text as written, never rebuilt.
- A list (a block that starts with a list item) is split between top-level items. Nested items
  and continuation lines stay with their item, and a numbered list keeps its numbers, so a later
  piece may start at `21.`.
- A code fence is split between lines. Every piece is wrapped in the original opening fence line
  (language and info string kept) and a matching closing fence.

Every piece after the first starts with the line `(continued)` and a blank line, in English on
every locale. Pieces are filled greedily: each candidate is measured with the configured counter
on its complete text, marker and repeated header included, so a custom counter need not be
additive. Each piece is its own chunk record. The records before and after the block keep their
text and hash; only the ordinals, and so the IDs, of later chunks move. Headings in front of the
block go with the first piece, and every piece carries the heading path in `headings`. A piece of
a split table is no longer a verbatim slice of the page, since the marker and the header rows are
added. For example, the second piece of an HTML table reads:

```
(continued)

<table><thead><tr><th scope="col">Integration</th><th scope="col">Connection</th></tr></thead><tbody><tr><th scope="row">Easee</th><td>Cloud API</td></tr><tr><th scope="row">Shelly</th><td>Cloud API</td></tr></tbody></table>
```

`oversized: true` and `rag-chunk-over-budget` remain for what cannot be split: a piece that is a
single row, item or code line over the budget, a prose paragraph or heading (there is no safe place
to cut prose), a block with a single row, item or code line, a table or fence whose repeated part
(the marker plus the header and delimiter rows, or the marker plus the two fence lines) alone
costs more than half of `maxTokens`, since most of every piece would be that repeat, and a block
whose first or last piece would exceed the budget only because of the headings it carries (those
in front of the block, or those ending the page after it), since no cut makes that piece fit.
Such a block stays whole as one record. An HTML table also stays whole when the cut could not
repeat or keep it intact: a nested table, a `<tfoot>`, a second `<thead>` or `<tbody>`, a
comment, `<script>`, `<style>`, `<template>` or `<textarea>` inside it, a row without its end
tag, text between body rows or around the table, or (without `<thead>`) a header `rowspan` that
reaches the body. So does a table with a blank line inside it (a `<pre>` cell, say), because
the corpus already reads it as several blocks. Page records and the chunk files of
`corpus.chunks` are never split this way.

## RAG ingestion

Enable private exports with `corpus.rag.enabled: true` and a configured Astro `site` (without
one, the build reports `corpus-rag-origin-missing` and skips RAG). Read
`.astro/aeo-cache/rag-v1/index-v1.json`, then its listed relative JSONL files. The filenames encode
locale/version tuples without trusting labels as filesystem paths. Check `buildTimeIncomplete`
and `inventoryComplete` before claiming full coverage. Match `buildDigest` against the page
snapshot or trace. Ignore orphaned files not listed by the current index.

The records contain full-page and chunk text. Select only `kind: 'chunk'` for ordinary embedding
ingestion, or only `kind: 'page'` if your application will do its own chunking. Embedding both
kinds duplicates content. An oversized table (Markdown or HTML), list or fence arrives in pieces,
each after the first starting with `(continued)`; a chunk still flagged `oversized` (prose, a single row, item or
code line, or a block whose repeated header or attached headings are too costly) exceeds the
budget, so decide explicitly how your model handles it. `tokenizer.approximate` distinguishes
approximate counts from a configured counter, and
`tokenizerFallback.reason` discloses a configured counter's failure. Counts refer to the exact
record text, not a model prompt with extra instructions or metadata.

A page ID hashes its public canonical URL, route pathname, locale and version. Distinct routes
sharing an authored canonical remain distinct records. A chunk ID appends its ordinal,
so preceding insertions can move later chunk identities. Hashes disclose changed text even when
IDs remain stable. Query strings and fragments are removed from URL identity; a canonical URL with
credentials or a non-HTTP(S) scheme fails RAG planning instead of being ignored. Metadata
replacements preserve URL/path/locale/version identity and all measured fields. For example:

```js
const labels = {
  name: 'rag-labels', apiVersion: 1,
  setup(api) {
    api.on('rag:record', ({ value }) => ({
      action: 'replace',
      value: { ...value, metadata: { ...value.metadata, category: 'documentation' } },
    }), { cache: { pure: true, version: '1' } });
  },
};
```

Trusted runtime hooks must register the same hook in an importable API-version-1 runtime module.
Malformed replacements or explicit isolation withhold the affected export rather than pretending
a partial answer is complete. `drop` removes only the current record, not its page's other records.

### Framework mappings

These examples run in your ingestion application with its own framework dependencies. Astro-AEO
adds neither framework. They only construct documents: no model requests, embeddings or uploads
are performed. Select a file from the private index, or a public JSONL artifact after explicitly
setting `publish: true`.

```python
import json

with open("records.jsonl", encoding="utf-8") as source:
    chunks = [r for line in source if (r := json.loads(line))["kind"] == "chunk"]

# LangChain
from langchain_core.documents import Document as LangChainDocument
langchain_documents = [
    LangChainDocument(page_content=r["text"], metadata={**r["metadata"], "aeo_id": r["id"]})
    for r in chunks
]

# LlamaIndex
from llama_index.core import Document as LlamaDocument
llama_documents = [
    LlamaDocument(text=r["text"], metadata=r["metadata"])
    for r in chunks
]
for document, record in zip(llama_documents, chunks):
    document.id_ = record["id"]
```

Mappings checked against the primary [LangChain document reference](https://reference.langchain.com/python/langchain-core/documents/base/Document)
and [LlamaIndex document guide](https://developers.llamaindex.ai/python/framework/module_guides/loading/documents_and_nodes/usage_documents/)
on 2026-10-03. Filter null metadata values if your vector store does not accept them. Reuse the
provided chunks to avoid silently splitting fences again in a framework's default splitter.

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `rag-records.js` | `planRagRecords` builds page and chunk records from published Markdown. Also the record checks (`isRagRecord`, `validateRagReplacement`), `isRagEligible` and `serializeRagRecords` (canonical JSONL). Edge-safe, used at build and request time. |
| `split-units.js` | `splitOversizedUnit`: cuts a unit that alone exceeds the budget into pieces, a table between rows (header repeated), an HTML table between body rows (through `html-table.js`), a list between top-level items and a fence between lines (fence lines repeated), each later piece opening with `(continued)`; prose stays whole, and so does a unit whose repeated part or headings leave no room for a piece. Edge-safe. |
| `html-table.js` | `htmlTableShape`: reads a block that is exactly one `<table>` element with a small tag scanner (no DOM), and returns the text before the first body row, the body rows (rows a `rowspan` binds grouped), the text between them and the text after the last, or `null` for a shape it cannot cut. Edge-safe. |
| `rag-plan.js` | `finishRagPlan`: runs the `rag:record` hook on each record after the tokenizer transaction, withholds the export on isolation, then re-serializes and recounts the RAG artifacts, removes a file left with no record (merging its path into the one `rag-no-eligible-pages` finding) and updates the manifest hashes. A manifest whose canonical file it removed is dropped and joins the one `corpus-manifest-no-eligible-pages` finding; a dropped host manifest takes the archive manifests of versions with it, since the build cuts them from it. Edge-safe. |
| `build/rag-store.js` | `stagePrivateRag`: stages the private `.astro/aeo-cache/rag-v1/` files (one JSONL per locale and version, plus `index-v1.json`) through the artifact writer. Build time. |

The planner that calls these, the tokenizer and the Markdown units live one level up: see the
[corpus README](../README.md#working-on-this-code).

### Allowed imports

This sub-area belongs to the `corpus` feature, so it follows the corpus allowance: `cache`,
`markdown`, `page` and `shared`. `rag-records.js`, `split-units.js`, `html-table.js` and `rag-plan.js` are edge-safe (built into
the user's server or edge function, so no `node:` modules and no Node-zone files) and reuse
`../markdown-units.js`, `../corpus-blocks.js`, `../corpus-tokenizer.js` and `../corpus-manifest.js`. `build/rag-store.js` is
in the Node zone and is the only file here that imports `cache` (`canonicalStringify`,
`evidenceHash`). Outside `corpus`, `integration`, `serving` and `reports` import these modules.
Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../../testing/checks/architecture.config.js)).

### Invariants

- Records use published Markdown (the companion text, version footer included), never a held
  source body or rendered HTML. They share the Markdown units
  (`markdown-units.js`) and the corpus tokenizer with chunk planning, so counts are measured, not
  estimated separately. Only `split-units.js` cuts a unit (with `html-table.js` finding the rows
  of an HTML table), and only a table, list or fence that alone exceeds the budget; the records
  around it keep their bytes. Splitting HTML tables changed the records again after 2.4.0, so the
  build's processing cache stage is `rag-records-v3` (`../build/emit-corpus.js`): bump it whenever
  record planning changes.
- Record identity is the canonical URL, the decoded public pathname, the locale and the version,
  never the content. A page id is `page:` plus a SHA-256 of that identity; a chunk id adds
  `:chunk:` and a four-digit ordinal. Content and page hashes disclose edits. Two pages with the
  same identity throw.
- Only public HTTP(S) canonical URL parts enter records: no credentials, query or fragment.
  Without a stable site origin the planner reports `corpus-rag-origin-missing` and plans every
  other family without RAG.
- The corpus planner completes tokenizer fallback across every version before `rag:record` hooks
  run: a versioned plan defers hooks until all versions are planned, and a partial raw plan never
  invokes them.
- Replacements enrich flat metadata only. `validateRagReplacement` keeps identity, text,
  headings, measurements, URL, pathname, locale, language, version and version group unchanged.
  Text changes belong in `page:transform`, before chunk planning.
- An invalid replacement or an isolated hook withholds the whole export (records and public RAG
  artifacts), never a partial one. After hooks, every RAG artifact is re-serialized and recounted,
  and a manifest whose locale lost its canonical artifact is dropped.
- A custom count failure on replacement metadata restarts all families and versions with the
  fallback counter and revalidates the hooks (in `../corpus-artifacts.js`).
- Private exports are staged separately from the sanitized snapshot and trace evidence
  (`src/base/cache/evidence.js`): every file has mode `0600`, is confined to the project root and
  the index carries the shared content-derived build digest, never a clock or timing value. File
  names are the hex of the `[locale, version]` tuple, so no source path enters a destination.
- Public RAG artifacts go through the ordinary output writer like every other corpus artifact.
- A public RAG file with no record is never planned (`planRagFamily` in `../plan-families.js`),
  so nothing lists it and the build and the middleware agree that it does not exist. The planner
  raises one `rag-no-eligible-pages` finding per plan; `../versions/version-corpus.js` merges the
  findings of all versions into one, `finishRagPlan` (`rag-plan.js`) removes a file whose every
  record a `rag:record` hook dropped and adds its path to that same finding, and
  `../build/emit-corpus.js` turns them into runtime reservations without a finding when middleware
  owns the corpus. Isolation is different: it withholds every RAG file with its own diagnostics
  and raises no `rag-no-eligible-pages`.
- `rag-record-v1` and `rag-index-v1` schemas are generated by `ops/generators/rag-schema.mjs`
  through `pnpm run schema:generate`; never hand-edit them.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `rag-records.test.js` | `unit` | Counts, hashes, stable identities, indivisible blocks and exclusions; split tables (Markdown and HTML), lists and fences as records of their own with unchanged neighbours, numbering and IDs after them, the headings of the first piece, the four over-budget messages and a non-additive counter. |
| `split-units.test.js` | `unit` | Table, HTML table (with a `colspan` header and `rowspan` rows kept together), bullet, numbered and nested lists, fences (closed and unclosed), prose and single-row blocks kept whole, the half-budget limit, headings that push the first or last piece over the budget, a single row over budget and a non-additive counter measured on complete candidates. |
| `html-table.test.js` | `unit` | The shapes `htmlTableShape` cuts (one-line and authored tables, caption, header from `<thead>` or leading `<th>` rows, no header, `rowspan` groups, a `<tr>` inside a quoted attribute) and every shape it leaves whole. |
| `rag-plan.test.js` | `unit` | Hooks after one tokenizer transaction, replacements, drops, manifest updates, isolation without a skip finding, and the single finding for files skipped for no eligible page or for hook drops across locales and versions, at build and request time, and the manifests skipped when a hook empties their canonical RAG file, the archive manifests included when only the current version's file is emptied (checked through `stageCorpusArtifacts` too). |
| `build/rag-store.test.js` | `unit` | `0600` modes, digest parity, partitioning, incompleteness, symlink safety, and no empty public file, gzip sibling, manifest entry or private file when no page is eligible or a hook drops every record, while another locale keeps its file. |
| `rag.ssr.test.js` | `ssr` | Builds a temporary `@astrojs/node` project under `.astro/rag-ssr-*` and checks request-time locale and version RAG, `HEAD` and runtime hooks. |

The corpus plan matrix (`../corpus-plan-matrix.test.js`) also pins the `*-plus-rag` cells.

```bash
pnpm test src/content/corpus/rag/
pnpm run test:ssr src/content/corpus/rag/rag.ssr.test.js
```
