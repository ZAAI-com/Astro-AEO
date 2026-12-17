# RAG records

RAG records are your pages cut into chunks for a retrieval system (RAG, retrieval-augmented generation): one line of JSON per page and per chunk, with the text, its token count, hashes and the headings it sits under. An ingestion script reads them and no longer has to crawl and split the site itself.

Records are off by default, and private when on. Read this page to turn them on, to read them from a script, to learn how a page is cut, or to publish them at `/llms/rag.jsonl`.

## Example

Records need a configured Astro `site` and one option:

```js
// astro.config.mjs
export default defineConfig({
  site: 'https://www.example.com',
  integrations: [aeo({ corpus: { rag: { enabled: true } } })],
});
```

The [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog), built with that option, gets two private files in `.astro/aeo-cache/rag-v1/`: an index, and one JSONL file (one JSON record per line) for its single locale. This is `index-v1.json`:

```json
{
  "buildDigest": "sha256:e3c9071da0b04b1017f2a3a900a27ab863ac88d0dc8d469cb968064ecc235612",
  "buildTimeIncomplete": false,
  "files": [
    {
      "contentVersion": null,
      "file": "5b22656e222c6e756c6c5d.jsonl",
      "hash": "sha256:b82b56f4bfb95173bda398fca0eb6669021003172f1398a5fd96e752e313ef40",
      "locale": "en",
      "records": 4
    }
  ],
  "inventoryComplete": true,
  "version": 1
}
```

The four records are a page record and a chunk record for each of the two pages. This is the chunk of `/blog/first-post/`:

```json
{
  "chunkIndex": 1,
  "hash": "sha256:0ac603e80d8a387bf48d0b998c4990847821bdebb613375bec4838972ff2e1d2",
  "headings": ["# Why Static Sites Still Win in Practice"],
  "id": "page:e1602b42ab06441cdec306a412298c46eaf99250f2a0e47294f98c6a4ee09964:chunk:0001",
  "kind": "chunk",
  "metadata": {
    "contentVersion": null,
    "language": "en",
    "locale": "en",
    "pathname": "/blog/first-post",
    "section": "Pages",
    "title": "Why Static Sites Still Win in Practice",
    "url": "https://www.example.com/blog/first-post/",
    "versionGroup": null
  },
  "oversized": false,
  "pageHash": "sha256:0ac603e80d8a387bf48d0b998c4990847821bdebb613375bec4838972ff2e1d2",
  "pageId": "page:e1602b42ab06441cdec306a412298c46eaf99250f2a0e47294f98c6a4ee09964",
  "text": "# Why Static Sites Still Win in Practice\n\nThis example page carries enough plain prose for a useful Markdown companion. ...",
  "tokenCount": 92,
  "tokenizer": { "approximate": true, "name": "astro-aeo-approx", "version": "1" },
  "version": 1
}
```

(Both files hold each object on one line; they are wrapped here, and the `text` is shortened.) The page is short, so its one chunk holds the whole page and has the same hash as the page.

## Check it works

```bash
astro build
ls .astro/aeo-cache/rag-v1/
npx astro-aeo report rag --format terminal
```

The folder holds `index-v1.json` and one `.jsonl` file per locale and version. The report reads them and starts like this:

```text
Astro-AEO rag

Source: private
Build digest: sha256:e3c9071da0b04b1017f2a3a900a27ab863ac88d0dc8d469cb968064ecc235612
Build-time incomplete: false
Records: 4
```

Without `--format terminal` the command prints the records themselves, one per line (see [Reports](../../../commands/reports/README.md)).

## Options

All three sit under `corpus.rag` in the integration's options, listed in the [configuration reference](../../../engine/config/README.md).

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `false` | Writes private page and chunk records under `.astro/aeo-cache/rag-v1/` |
| `maxTokens` | `512` | The token budget of one chunk, a positive integer |
| `publish` | `false` | Also publishes the records as `/llms/rag.jsonl` |

Records need absolute canonical URLs, so RAG requires a configured Astro `site`. Without one, the build reports the error `corpus-rag-origin-missing`. Under the default `validation` settings that error stops the build; with `validation.onBuild: 'off'` the build goes on and plans the other corpus files (the `llms.txt` family) without RAG.

## What does a record hold?

A file holds two kinds of record. A page record is the complete page and is not subject to the chunk budget. A chunk record is one piece of the page within `maxTokens`.

| Field | What it holds |
|---|---|
| `kind` | `'page'` or `'chunk'` |
| `id`, `pageId`, `chunkIndex` | Stable IDs. A page ID hashes the page's public canonical URL, route pathname, locale and version. A chunk ID appends its ordinal (`:chunk:0001`); `chunkIndex` is that number, or `null` on a page record |
| `text` | The published Markdown of the page or chunk |
| `tokenCount` | The count of exactly this `text`, by the tokenizer named in `tokenizer` |
| `tokenizer` | The counter's `name` and `version`. `approximate` distinguishes approximate counts from a configured counter |
| `tokenizerFallback` | Present only when a configured counter failed: `{ reason: 'preflight' }` or `{ reason: 'count' }` |
| `hash`, `pageHash` | The SHA-256 of this `text`, and of the text of the whole page |
| `headings` | The headings the text sits under and the ones inside it, as written (`## Hosts`) |
| `oversized` | `true` for a chunk that exceeds `maxTokens` and could not be split |
| `metadata` | Flat values: `url`, `pathname`, `title`, `locale`, `language`, `contentVersion`, `versionGroup` and `section`, plus what your hooks add |

- **Only published text.** The text is the published Markdown of the page, the same text its companion (the Markdown copy of the page, at the page's URL with `.md`) carries. Held MDX bodies and rendered HTML never enter the records.
- **Counts refer to the exact record text**, not a model prompt with extra instructions or metadata.
- **IDs do not depend on the text.** Distinct routes sharing an authored canonical remain distinct records. A chunk ID appends its ordinal, so preceding insertions can move later chunk identities. Hashes disclose changed text even when IDs remain stable.
- **Only public URL parts.** Query strings and fragments are removed from URL identity; a canonical URL with credentials or a non-HTTP(S) scheme fails RAG planning instead of being ignored.
- **Schemas and types.** Exported schemas are `astro-aeo/rag-record.schema.json` and `astro-aeo/rag-index.schema.json`; the root declarations of `astro-aeo` expose `RagRecordV1` and `RagIndexV1`.

<a id="rag-ingestion"></a>

## How do I read the records in an ingestion script?

Enable private exports with `corpus.rag.enabled: true` and a configured Astro `site`. Then:

1. Read `.astro/aeo-cache/rag-v1/index-v1.json`.
2. Read the JSONL files it lists, by their relative names. The filenames encode the locale and version of each file as hexadecimal, so no label is ever trusted as a filesystem path. Ignore orphaned files not listed by the current index.
3. Check `buildTimeIncomplete` and `inventoryComplete` before claiming full coverage.
4. Match `buildDigest` against the page snapshot or trace of the same build (see [Build cache](../../../base/cache/README.md)) when you need to prove which build the records come from.

The index identifies the file of each locale and version, its hash and record count, the build digest it shares with the snapshot and trace, and whether the build could see every page.

The records contain full-page and chunk text. Select only `kind: 'chunk'` for ordinary embedding ingestion, or only `kind: 'page'` if your application will do its own chunking. Embedding both kinds duplicates content.

An oversized table (Markdown or HTML), list or fence arrives in pieces, each after the first starting with `(continued)`; a chunk still flagged `oversized` (prose, a single row, item or code line, or a block whose repeated header or attached headings are too costly) exceeds the budget, so decide explicitly how your model handles it.

<a id="framework-mappings"></a>

### How do I load the records into LangChain or LlamaIndex?

These examples run in your ingestion application with its own framework dependencies. Astro-AEO adds neither framework. They only construct documents: no model requests, embeddings or uploads are performed. Select a file from the private index, or a public JSONL artifact after explicitly setting `publish: true`.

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

The mappings follow the [LangChain document reference](https://reference.langchain.com/python/langchain-core/documents/base/Document) and the [LlamaIndex document guide](https://developers.llamaindex.ai/python/framework/module_guides/loading/documents_and_nodes/usage_documents/). Filter null metadata values if your vector store does not accept them. Reuse the provided chunks to avoid silently splitting fences again in a framework's default splitter.

## How is a page cut into chunks?

A page is cut between blocks (a paragraph, a table, a list, a code fence), and a chunk gathers blocks for as long as they fit `maxTokens`.

- **Headings stay with their first block.** A whole heading section starts a new chunk when it fits there but not in the current one.
- **The budget is measured, not estimated.** The chunk budget counts complete candidate text, with the counter in use, so it also holds for a custom counter that is not additive (one where the count of two texts together is not the sum of their counts).
- **A table (Markdown or HTML), list or code fence that alone exceeds `maxTokens` is split**, where it can be, into records of its own: see the next section.
- **Prose and any other unit over the budget stay whole**, flagged `oversized`, with the warning `rag-chunk-over-budget`.
- **Page records are complete** and not subject to the chunk budget.

<a id="oversized-tables-lists-and-code"></a>

## How are oversized tables, lists and code split?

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

What every piece has in common:

- **The marker.** Every piece after the first starts with the line `(continued)` and a blank line, in English on every locale.
- **Filled greedily, measured whole.** Each candidate is measured with the configured counter on its complete text, marker and repeated header included, so a custom counter need not be additive.
- **Its own record.** Each piece is its own chunk record. The records before and after the block keep their text and hash; only the ordinals, and so the IDs, of later chunks move.
- **Headings.** Headings in front of the block go with the first piece, and every piece carries the heading path in `headings`.
- **Not a verbatim slice.** A piece of a split table is no longer a verbatim slice of the page, since the marker and the header rows are added.

For example, the second piece of an HTML table reads:

```
(continued)

<table><thead><tr><th scope="col">Integration</th><th scope="col">Connection</th></tr></thead><tbody><tr><th scope="row">Easee</th><td>Cloud API</td></tr><tr><th scope="row">Shelly</th><td>Cloud API</td></tr></tbody></table>
```

`oversized: true` and `rag-chunk-over-budget` remain for what cannot be split. Such a block stays whole as one record:

- a piece that is a single row, item or code line over the budget;
- a prose paragraph or heading (there is no safe place to cut prose);
- a block with a single row, item or code line;
- a table or fence whose repeated part (the marker plus the header and delimiter rows, or the marker plus the two fence lines) alone costs more than half of `maxTokens`, since most of every piece would be that repeat;
- a block whose first or last piece would exceed the budget only because of the headings it carries (those in front of the block, or those ending the page after it), since no cut makes that piece fit.

An HTML table also stays whole when the cut could not repeat or keep it intact:

- a nested table, a `<tfoot>`, a second `<thead>` or `<tbody>`, a comment, `<script>`, `<style>`, `<template>` or `<textarea>` inside it, a row without its end tag, text between body rows or around the table, or (without `<thead>`) a header `rowspan` that reaches the body;
- a table with a blank line inside it (a `<pre>` cell, say), because the corpus already reads it as several blocks.

Page records and the chunk files of `corpus.chunks` are never split this way.

## How do I publish the records?

Set `publish: true` explicitly:

```js
corpus: { rag: { enabled: true, publish: true } }
```

The build then also writes `/llms/rag.jsonl`, which holds the same records. Public JSONL uses the content type `application/x-ndjson; charset=utf-8`.

- **Ownership.** The public files go through ownership arbitration (the build's check of which feature or project file may write a path), like every other generated file.
- **Several locales or versions.** Global, locale, combined and automatic layouts follow the layout of the other corpus files (`i18n.indexes`): `/llms/rag.jsonl` for the whole site, `/<locale>/llms/rag.jsonl` per locale, or both. An archived version puts its prefix below the locale prefix, and the Astro base comes in front. See [llms.txt and llms-full.txt](../README.md#page-versions).
- **Gzip.** With `corpus.compression.gzip`, a static build adds a deterministic `.gz` file beside each public file; a server leaves compression to the host.
- **On a site with on-demand pages** (pages the server renders per request), a server generates the complete public file on request, subject to the same compatibility and completeness limits as `llms.txt` (see [When the server answers 503](../README.md#when-the-server-answers-503)). The build cannot know those pages, so its private index declares `buildTimeIncomplete: true`, even when it contains no records.

### When is a public file not published?

A file whose scope holds no eligible page (every page `noindex`, opted out with `no-llms` or `no-llms-full`, or excluded from the corpus) would hold no record, so it is not published at all: no file, no gzip sibling and no manifest entry, and a request for its path answers `404` like any other corpus path that does not exist.

- The same holds for a file whose every record a `rag:record` hook drops, at build and at request time.
- Each locale file is decided on its own, so a locale with records keeps its file.
- A static build reports the skipped files once, in one `rag-no-eligible-pages` finding (severity `info`) that counts them, names both causes and lists their paths.
- When a server builds the corpus on request, the build keeps the paths reserved and reports nothing, because the server decides per request.

## How do I add metadata to a record, or drop one?

Register a `rag:record` hook in a plugin (see [Plugins](../../../request/plugins/README.md)). A hook may drop one record or replace it to enrich flat metadata:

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

With `plugins: [labels]`, every record of the example gains the value:

```json
{"category":"documentation","contentVersion":null,"language":"en","locale":"en","pathname":"/blog/first-post","section":"Pages","title":"Why Static Sites Still Win in Practice","url":"https://www.example.com/blog/first-post/","versionGroup":null}
```

(The `metadata` of the record shown above.)

- **Only metadata may change.** Identity, URL/locale/version topology, text, headings, and measurements stay immutable: metadata replacements preserve URL/path/locale/version identity and all measured fields. Use `page:transform` for text changes before tokenization.
- **`drop` removes only the current record**, not its page's other records.
- **A bad replacement withholds the export.** Malformed replacements or explicit isolation withhold the affected export rather than pretending a partial answer is complete; only explicitly recoverable thrown exceptions keep the last valid record.
- **Hooks run on a finished count.** Hooks receive records that were all counted with one tokenizer. A custom counter failure on replacement metadata restarts every corpus file and version with the fallback counter and runs the hooks again.
- **On a server.** Trusted runtime hooks must register the same hook in an importable API-version-1 runtime module.

## Good to know

- **The files are private.** Every file under `.astro/aeo-cache/rag-v1/` uses mode `0600`. Unlike the sanitized evidence beside them (the page snapshot and trace), these exports contain published Markdown text. To publish records, use the `publish` option.
- **Which pages are left out.** RAG respects indexing, corpus and locale-fallback exclusions: a `noindex` page, a page with `no-llms` or `no-llms-full`, and a page excluded from the corpus (an untranslated Starlight page that shows the default language's content, for example) have no records. RAG does not inherit `full.mode` truncation, so a page that `llms-full.txt` leaves out for that reason still has records.
- **No private records yet?** `astro-aeo report rag` also reconstructs records from the built companions, without `corpus.rag`: see [Reports](../../../commands/reports/README.md).

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 3 under `corpus.rag`, none required. They are listed in the [configuration reference](../../../engine/config/README.md).
- **Rules:** 2 rule IDs start with `rag-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **JSON Schemas:** `rag-record.schema.json` and `rag-index.schema.json`, exported from the package.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
- The LangChain and LlamaIndex mappings in the user half were checked against the primary
  [LangChain document reference](https://reference.langchain.com/python/langchain-core/documents/base/Document)
  and [LlamaIndex document guide](https://developers.llamaindex.ai/python/framework/module_guides/loading/documents_and_nodes/usage_documents/)
  on 2026-10-03. Check them again when either framework changes its document class.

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
