# Reports: traffic, changes, inspect, graph and RAG

`astro-aeo report` answers five questions from data you already have: which crawlers asked for which pages (`traffic`), what changed since an earlier build (`changes`), what the build did with a page (`inspect`), how your structured data is connected (`graph`), and what your pages look like as records for a RAG index (`rag`).

Read this page when you want one of those answers. A report only reads: it never runs your configuration, your modules, plugin hooks or tokenizers, it never crawls a site, and it writes a file only when you pass `--output`.

## Example

One command per report:

```sh
astro-aeo report traffic observations.jsonl --from 2026-10-01 --to 2026-11-01 --format json
astro-aeo report changes --baseline previous-pages-v1.json
astro-aeo report inspect . --page '/guide/**' --format json
astro-aeo report graph dist/schema/graph.jsonld --output graph.html
astro-aeo report rag . --origin https://www.example.com --output private/rag.jsonl
```

The second one, run on the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog) after one post was edited and another added:

```text
Astro-AEO changes

Baseline digest: sha256:5dfe31bfbac91298d0a0d53fab1da29484aa4ffc3272fb478f5d782d19ba72c4
Current digest: sha256:45a553e1d13e0412a4a352f659236486d7ed0a139ca42184e9a6724473459037
Inventory: {"baselineComplete":true,"currentComplete":true}
RAG changed: false
Page /blog/first-post: {"pathname":"/blog/first-post","locale":"en","contentVersion":null,"status":"changed","components":["html","markdown","metadata"]}
Page /blog/second-post: {"pathname":"/blog/second-post","locale":"en","contentVersion":null,"status":"added","components":[]}
Artifact /blog/first-post.md: {"pathname":"/blog/first-post.md","locale":null,"contentVersion":null,"status":"changed","components":["etag","byteLength"]}
Artifact /blog/second-post.md: {"pathname":"/blog/second-post.md","locale":null,"contentVersion":null,"status":"added","components":[]}
Artifact /llms-full.txt: {"pathname":"/llms-full.txt","locale":null,"contentVersion":null,"status":"changed","components":["etag","byteLength"]}
Artifact /llms.txt: {"pathname":"/llms.txt","locale":null,"contentVersion":null,"status":"changed","components":["etag","byteLength"]}
```

Each report has its own section below, with its question, its command and its output.

## Check it works

```bash
astro build
npx astro-aeo report inspect .
```

The report prints the digest of the build, `Inventory complete: true`, and one `Page` line for each page of the site. Its exit status is `0`.

<a id="read-only-reports"></a>

## Flags

All five reports take these two:

| Flag | Default | What it changes |
|---|---|---|
| `--format <name>` | `terminal`, but `html` for `graph` and `jsonl` for `rag` | The format: `terminal`, `json`, `markdown` or `html`. `rag` also has `jsonl`. |
| `--output <file>` | none: the report goes to standard output | Writes the report to a file. See [Good to know](#good-to-know) for what an output file may not replace. |

Each report has its own input and flags:

| Report | Input | Flags |
|---|---|---|
| `traffic [file\|-]` | A file of events. `-`, or no input, reads standard input. | `--from <UTC date>`, `--to <UTC date>`, `--bucket day\|minute`, `--weighted` |
| `changes [snapshot]` | The current snapshot, `.astro/aeo-cache/pages-v1.json` by default | `--baseline <file\|URL>` (required), `--fail-on none\|added\|changed\|removed\|any` |
| `inspect [project]` | A project folder, `.` by default | `--dist <dir>`, `--manifest <file>`, `--page <glob>` (repeatable) |
| `graph [file]` | A JSON-LD file, `schema/graph.jsonld` of the build folder by default | `--type <type>`, `--node <ID>`, `--depth 0\|1\|2\|3` |
| `rag [project]` | A project folder, `.` by default | `--dist <dir>`, `--manifest <file>`, `--origin <origin>`, `--base <path>`, `--max-tokens <n>`, `--page <glob>` (repeatable) |

Exit codes: a report that succeeds exits `0`, unless a `changes` gate you set with `--fail-on` fails, which exits `1`. Malformed input and a bad invocation exit `2`.

Warnings are part of the report in every format but JSONL, and are also printed to standard error. So JSONL on standard output stays ready to ingest.

<a id="traffic"></a>

## Which crawlers asked for which pages?

`report traffic` counts the requests your server observed: per day, per path, per crawler, per representation (what was served: `html`, `markdown`, or `artifact` for a file such as `llms.txt`) and per status. The events come from [request analytics](../../request/analytics/README.md), which you turn on in the integration.

```sh
astro-aeo report traffic .astro/aeo-analytics/events-v1.jsonl
```

After seven requests to a local Node server that writes its events to that file (`analytics: { enabled: true, adapter: { type: 'jsonl' } }`):

```text
astro-aeo report: warning: Counts are observed events, not verified crawler visits or full-site traffic.
Astro-AEO traffic
warning: Counts are observed events, not verified crawler visits or full-site traffic.
Observed events: 7
Coverage: {"coverage":"observable-only","classification":"claimed","sampleRates":[1],"scopes":["agents"],"surfaces":["node"],"registryVersions":["2"],"weighted":false,"estimateBasis":"inverse-probability-not-verified-traffic"}
UTC filters (from inclusive, to exclusive): {"from":null,"to":null}
buckets: 2026-12-16: 7 observed
paths: (unlisted): 1 observed
paths: /: 1 observed
paths: /index.md: 1 observed
paths: /items/widget: 1 observed
paths: /items/widget.md: 1 observed
paths: /llms-full.txt: 1 observed
paths: /llms.txt: 1 observed
crawlers: ClaudeBot: 2 observed
crawlers: GPTBot: 3 observed
crawlers: PerplexityBot: 1 observed
crawlers: unknown: 1 observed
representations: artifact: 2 observed
representations: html: 1 observed
representations: markdown: 4 observed
statuses: 200: 6 observed
statuses: 404: 1 observed
```

Two more ways to run it, with a time window and from a log on standard input:

```sh
astro-aeo report traffic observations.jsonl --from 2026-10-01 --to 2026-11-01 --format json
cat server.log | astro-aeo report traffic - --weighted --bucket minute
```

- **Input.** JSONL events, or console lines that begin exactly with `astro-aeo:analytics-v1 `. Unmarked console chatter is ignored when marked events are present. A malformed marked event, or one with a forbidden request field, is rejected, not counted.
- **Time window.** `--from` is inclusive and `--to` is exclusive. A date alone means UTC midnight. A full timestamp must be `YYYY-MM-DDTHH:mm:ss.000Z`. `--bucket day` is the default, and `minute` is also available.
- **What it reports.** Observed totals, and buckets by time, bounded path, claimed crawler, representation and status. It discloses the sample rates, scopes, surfaces, registry versions and the `observable-only` coverage. The identity of a crawler is a claim in the `User-Agent` header, not authentication.
- **`--weighted`.** It also sums `1 / sampleRate` for the matched events. This is an inverse-probability estimate, not measured full-site traffic. Missing surfaces, failures and coverage gaps cannot be estimated from observations.
- **Privacy.** No IP, query, referrer, cookie, authorization or raw-header field is accepted. The report neither deduplicates nor infers visits that were not observed.
- **Limits.** At most 100,000 events, and 64 KiB per event line. Split a large log into windows. The report does not ingest host logs.

<a id="changes"></a>

## What changed since an earlier build?

`report changes` compares two page snapshots and lists the pages and files that were added, changed or removed. A snapshot is the private file `.astro/aeo-cache/pages-v1.json` that every build writes. To compare against an earlier build, keep a copy of its snapshot:

```sh
cp .astro/aeo-cache/pages-v1.json previous-pages-v1.json
# edit your content, then:
astro build
astro-aeo report changes --baseline previous-pages-v1.json
```

Its output is the [example at the top of this page](#example): one post `changed` in its HTML, Markdown and metadata, one post `added`, and the files that follow from both. `--format markdown` prints the same as a table.

- **What it compares.** The hashes of each page's components and the etags of the files the build owns. The current snapshot is `.astro/aeo-cache/pages-v1.json` unless you name another. A page is identified by its pathname, locale and content version, a file by its public pathname. Changes to source, HTML, Markdown, metadata, graph and directives are listed separately, and a change of the private RAG hash is disclosed too.
- **What a snapshot holds.** Hashes and public route patterns. It holds no source bodies, no absolute source paths, no timestamps and no raw diagnostics.
- **Failing a job.** The default `--fail-on none` never treats a content change as a failure. Choose `added`, `changed`, `removed` or `any` to gate on confirmed changes. With `--fail-on added`, the comparison above exits `1`.
- **Confirmed changes only.** A current inventory that is incomplete, or whose digest does not match, cannot confirm removals, and an incomplete baseline cannot confirm additions. Unconfirmed entries do not trip the gate. Digest warnings remain visible.
- **RAG changes.** A change of the private RAG hash (also when RAG was turned on or off, so that only one snapshot has the hash) trips `changed` and `any` only when both inventories are complete. Otherwise `ragChanged` is still reported but does not fail the command.
- **A baseline from a URL.** It must be an explicit `http:` or `https:` address without credentials or a fragment. The request has a two-second timeout, rejects redirects, enforces the byte cap, and resolves no references.

<a id="inspect"></a>

## What did the build do with a page?

`report inspect` shows, for each page, the hashes of its parts, the steps of the build that touched it and what they decided, and the files the build wrote.

```sh
astro-aeo report inspect . --page '/blog/**' --format json
```

On the blog example as it ships (shortened and reflowed: the full report holds six component hashes, eight stages and four files):

```json
{
  "version": 1,
  "type": "inspect",
  "buildDigest": "sha256:5dfe31bfbac91298d0a0d53fab1da29484aa4ffc3272fb478f5d782d19ba72c4",
  "inventoryComplete": true,
  "warnings": [],
  "pages": [
    {
      "snapshot": {
        "components": {
          "html": "sha256:bc0cfed21389fb30c5ff4650ffe3cfee8d0a1d8f1465dec159f9f374c4ee03a5",
          "markdown": "sha256:0ac603e80d8a387bf48d0b998c4990847821bdebb613375bec4838972ff2e1d2",
          "source": null
        },
        "locale": "en",
        "pathname": "/blog/first-post",
        "routePattern": "/blog/first-post",
        "version": null
      },
      "trace": {
        "diagnostics": {},
        "graphEntities": 3,
        "graphProvenance": { "authored-jsonld": 1, "inference": 2 },
        "htmlTransforms": ["semantic-head", "markdown-alternate"],
        "pathname": "/blog/first-post",
        "renderer": null,
        "source": "rendered"
      },
      "stages": [{ "outcome": "miss", "pathname": "/blog/first-post", "stage": "normalization" }],
      "companions": []
    }
  ],
  "artifacts": [
    {
      "byteLength": 362,
      "etag": "\"fe7f116f9f0d47ada6b6c0a9c80206576c1205514cbf75a0fa0abd99a1db86d4\"",
      "owner": "dotmd",
      "pathname": "/blog/first-post.md",
      "status": "emitted"
    }
  ]
}
```

- **What it joins.** The page snapshot, the processing trace when there is one, and the `llms/manifest.json` of the build folder when there is one. Use `--manifest <file>` for another manifest the build wrote, `--dist <dir>` for another build folder, and `--page <glob>`, as often as you like, to select routes.
- **What it shows.** Component hashes, sanitized stage outcomes, renderer and source strategies, counts of graph provenance, the owners of HTML transforms, diagnostic counts, and the hashes and token counts of companions (the Markdown copy of each page).
- **Which build folder.** Without `--dist`, `inspect` and `rag` read the folder the last build of the project recorded, else `dist` (see [The build folder](../cli/README.md#the-build-folder)). An explicit `--dist` always wins. The build's record, its ownership ledger, only names the folder: the reports still validate the folder, and a mismatch stays a warning, such as `Ownership and selected build output digest mismatch.`
- **Warnings are not assurances.** A missing trace, and identities that disagree between snapshot, trace, deployment facts and ownership, are warnings. A public manifest has no build digest, so its exact bytes are compared with the etags the snapshot recorded instead.
- **Nothing changes.** Selecting pages does not rewrite or delete anything.

<a id="graph"></a>

## How is my structured data connected?

`report graph` reads the JSON-LD graph of your site and shows its entities and the references between them, as a page you open in a browser or as a list.

```sh
astro-aeo report graph --output graph.html
astro-aeo report graph --format terminal
```

The second command on the blog example with the second post from above, built with `schema: { corpus: { enabled: true } }` so that the build writes `schema/graph.jsonld`:

```text
astro-aeo report: warning: JSON-LD identities and types are authored claims; remote references were not resolved.
Astro-AEO graph
warning: JSON-LD identities and types are authored claims; remote references were not resolved.
Node _:510d9602d7eb50e3289fb6a95bf9a3f77238666deb26645d3490281450d1b836: {"id":"_:510d9602d7eb50e3289fb6a95bf9a3f77238666deb26645d3490281450d1b836","label":"How to Deploy a Static Site","types":["Article"]}
Node _:7b3e51044baab6568270f5708a9b4b81dd996adf6da5376eed4b956e48fee5ac: {"id":"_:7b3e51044baab6568270f5708a9b4b81dd996adf6da5376eed4b956e48fee5ac","label":"Why Static Sites Still Win in Practice","types":["Article"]}
Node _:7d1d971c83c5f050cce9f20bcd222d4399462f5d3fdcfbb674be2f336347680e: {"id":"_:7d1d971c83c5f050cce9f20bcd222d4399462f5d3fdcfbb674be2f336347680e","label":"Field Notes","types":["Person"]}
Node https://www.example.com/#webpage: {"id":"https://www.example.com/#webpage","label":"Field Notes: A Blog About Static Sites","types":["WebPage"]}
Node https://www.example.com/#website: {"id":"https://www.example.com/#website","label":"https://www.example.com/#website","types":["WebSite"]}
Node https://www.example.com/blog/first-post/#webpage: {"id":"https://www.example.com/blog/first-post/#webpage","label":"Why Static Sites Still Win in Practice","types":["WebPage"]}
Node https://www.example.com/blog/second-post/#webpage: {"id":"https://www.example.com/blog/second-post/#webpage","label":"How to Deploy a Static Site","types":["WebPage"]}
Edge _:510d9602d7eb50e3289fb6a95bf9a3f77238666deb26645d3490281450d1b836: {"from":"_:510d9602d7eb50e3289fb6a95bf9a3f77238666deb26645d3490281450d1b836","to":"_:7d1d971c83c5f050cce9f20bcd222d4399462f5d3fdcfbb674be2f336347680e","property":"author"}
Edge _:7b3e51044baab6568270f5708a9b4b81dd996adf6da5376eed4b956e48fee5ac: {"from":"_:7b3e51044baab6568270f5708a9b4b81dd996adf6da5376eed4b956e48fee5ac","to":"_:7d1d971c83c5f050cce9f20bcd222d4399462f5d3fdcfbb674be2f336347680e","property":"author"}
```

Both articles point to one `Person` through `author`.

- **Which file.** Without an input, the report reads `schema/graph.jsonld` in the build folder of the project it runs in (found as for `inspect`, else `dist`). Name the file when your graph is written to another path.
- **What it extracts.** JSON-LD nodes and references, without resolving `@context` or fetching linked IDs. A typed or named entity without an `@id`, such as an embedded author, becomes its own node with a content-derived `_:` ID and an edge from the entity that contains it.
- **Selecting.** `--type <type>`, `--node <ID>` and `--depth 0|1|2|3` (default `1`) select types and undirected neighborhoods.
- **The HTML page.** It works offline: local search, type and neighborhood controls, and complete tables of the initial nodes and edges for readers without JavaScript. No remote assets are loaded.
- **Safe to open.** IDs and labels are inert text, never HTML built from the data and never executable URLs. The exact bytes of the inline script and style are pinned by SHA-256 in a restrictive Content-Security-Policy, and there are no inline handlers. The HTML of `audit` gets the same protection for its style. A graph URL that contains credentials or query values is refused. JSON-LD labels and identities remain claims of the author.
- **Limits.** The traversal is capped at 100,000 visits, 32 levels, 10,000 nodes and 50,000 edges.

<a id="rag"></a>

## How do I export my pages for a RAG index?

`report rag` writes your pages as records for a retrieval (RAG) index, one JSON object per line: each page whole, and each page cut into chunks of at most 512 tokens. It works on any build, also when `corpus.rag` was never turned on.

```sh
astro-aeo report rag . --origin https://www.example.com --output private/rag.jsonl
```

On the blog example as it ships, the command prints three warnings and writes four records, a page record and a chunk record for each of its two pages:

```text
astro-aeo report: warning: Companion discovery has no manifest: locale, version and index eligibility may be unavailable.
astro-aeo report: warning: Companion reconstruction cannot recover private index directives or plugin drop decisions.
astro-aeo report: warning: Companion reconstruction uses the disclosed built-in approximation, without loading consumer tokenizers or hooks.
```

The first record, as `--format json` prints it (JSONL holds the same fields on one line):

```json
{
  "version": 1,
  "kind": "page",
  "id": "page:93960cc33008bd22ffebd2a4a4ea228aaca818591039fb877319b83f3cc78ce2",
  "pageId": "page:93960cc33008bd22ffebd2a4a4ea228aaca818591039fb877319b83f3cc78ce2",
  "chunkIndex": null,
  "text": "# Field Notes: A Blog About Static Sites\n\nThis example page carries enough plain prose for a useful Markdown companion. It explains what the page is for, who it helps, and what a reader can do next, in ordinary sentences an answer engine can quote. Replace this text with your own content and keep each page focused on one question.\n\n[Read the first post](https://www.example.com/blog/first-post/)\n\n_Last modified: 2026-12-16_\n",
  "tokenCount": 132,
  "tokenizer": {
    "name": "astro-aeo-approx",
    "version": "1",
    "approximate": true
  },
  "hash": "sha256:51b85611f7be6741ff009b694e7259cc2d4b0607702e3901bb2e31fc1683f6aa",
  "pageHash": "sha256:51b85611f7be6741ff009b694e7259cc2d4b0607702e3901bb2e31fc1683f6aa",
  "headings": [
    "# Field Notes: A Blog About Static Sites"
  ],
  "oversized": false,
  "metadata": {
    "url": "https://www.example.com/",
    "pathname": "/",
    "title": "",
    "locale": null,
    "language": null,
    "contentVersion": null,
    "versionGroup": null,
    "section": null
  }
}
```

The report has two sources and uses the first it finds:

1. **The private records of the build.** With `corpus.rag` on, the build writes `rag-v1/index-v1.json` and the JSONL files of each locale and version it lists. The report validates the hashes of files and records, the identities of records, the count contracts and the counts of the built-in approximate counter. It warns when the digests of snapshot, index and content disagree, and says so when the build did not see every page (the server renders some on request, or the inventory was incomplete). Counts of a custom tokenizer are kept as declared measurements and are not recalculated. These records keep the token budget of their build.
2. **The companions of the build folder.** Without private records, the report rebuilds records from the companions it finds and, when there is one, the manifest of the corpus (`llms/manifest.json`), with the same heading-aware chunking as the build and the built-in `astro-aeo-approx@1` counter.

`--page <glob>`, as often as you like, filters the export from either source. The rest applies to the second source:

- **Its flags.** `--dist <dir>` selects the build folder (see [Which build folder](#inspect) above), `--manifest <file>` supplies the locale and version of each page, and `--max-tokens <n>` sets the size of rebuilt chunks (default 512).
- **Where the URL comes from.** Without a manifest, the URL in the published frontmatter of a companion is used. Without that too, pass `--origin https://www.example.com` and, if the site has one, `--base /docs`. Otherwise the report stops with `Companion export needs --origin or published URL frontmatter/manifest.`
- **Frontmatter.** Generated scalar frontmatter is removed from the rebuilt text.
- **What it cannot know.** Without a manifest, locale, version and index eligibility may be unavailable. Missing companions, and an inventory the server completes on request, are disclosed. A rebuild from companions cannot recover private index directives or the records a plugin dropped.
- **What it exports.** The published text that is available, not source that is not. It may differ from private records in the trailing newline and the footer metadata.
- **Chunks.** Records are chunked as in the build: an oversized table, list or code block is split into pieces when it can be (see [oversized tables, lists and code](../../content/corpus/rag/README.md#oversized-tables-lists-and-code) for the blocks kept whole), other blocks remain intact, and a chunk still over the budget is disclosed.
- **Limits.** The private RAG files share one 16 MiB budget. The search for companions is bounded to 100,000 directory entries, 32 levels, and 16 MiB of combined companion text.
- **Keep exports apart.** An export can contain the Markdown you wrote. Keep private RAG exports separate from the snapshot and trace evidence, which hold no content.

See [ingestion examples](../../content/corpus/rag/README.md#framework-mappings) for loading the records into a framework.

<a id="versioned-contracts"></a>

## Which JSON schemas describe the reports?

The package ships a JSON Schema for each report and for the data it reads. Their current wire version is 1.

| Schema subpath | Describes |
|---|---|
| `astro-aeo/analytics-event.schema.json` | One analytics event, the input of `traffic` |
| `astro-aeo/analytics-report.schema.json` | The `traffic` report |
| `astro-aeo/changes-report.schema.json` | The `changes` report |
| `astro-aeo/page-snapshot.schema.json` | The page snapshot, `pages-v1.json` |
| `astro-aeo/processing-trace.schema.json` | The processing trace, `trace-v1.json` |
| `astro-aeo/inspect-report.schema.json` | The `inspect` report |
| `astro-aeo/graph-report.schema.json` | The `graph` report |
| `astro-aeo/rag-report.schema.json` | The `rag` report |
| `astro-aeo/rag-record.schema.json` | One RAG record |
| `astro-aeo/rag-index.schema.json` | The private RAG index |

The matching TypeScript declarations of the reports and of the private evidence are exported from `astro-aeo`. The output of `validate` and `ValidateResult` remain frozen. Reports do not execute arbitrary JSON schemas.

## Good to know

- **Reports only read.** They consume observations, sanitized build evidence, and the public files that are available. They never run your configuration, your modules, hooks or tokenizers, never crawl a site and never write a migration. No report is proof of how a hosting provider behaves.
- **Where the evidence is.** The default evidence is `.astro/aeo-cache` beneath the selected project.
- **Input size.** Each input is limited to 16 MiB of UTF-8. Standard input and URL responses are capped while they are read.
- **Symbolic links.** Project evidence and discovered companions refuse symlinked folders and files. The check covers the selected project (or the working directory) and everything below it. Folders above it, such as a symlinked home directory, are the environment's choice and are not inspected.
- **Output files.** `--output` writes through a temporary file beside the target that is renamed into place, with mode `0600`. It refuses a target that is a symbolic link and does not modify inputs. An output cannot overwrite an input it read, a companion or the private build evidence: `Report output must not overwrite input or private build evidence.`

<!-- generated:numbers -->

## Numbers and proof

- **Reports:** 5 (`traffic`, `changes`, `inspect`, `graph` and `rag`).
- **JSON Schemas:** 5 report schemas exported from the package, one per report.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Paths are relative to this folder.

| File | Role |
|---|---|
| `run-report.js` | `runReport`: the `astro-aeo report` command. Parses the flags of each report kind, reads the inputs, builds and renders the report, and writes `--output` only when it is given. |
| `traffic.js` | The traffic report from analytics observations (JSONL or exactly marked console lines), with UTC filters, buckets and optional weighted estimates. |
| `changes.js` | The changes report between two page snapshots, and `changesFail` for `--fail-on`. |
| `inspect.js` | The inspect report: joins the private page snapshot, the optional processing trace and a corpus manifest. Also `readManifest`, which `rag.js` uses. |
| `graph.js` | The graph report: nodes and edges from a JSON-LD `@graph`, without fetching contexts, linked documents or remote assets. |
| `rag.js` | The RAG report: exports the private RAG records when they exist, otherwise rebuilds records from the published companions. |
| `contracts.js` | Validates inputs against the packaged `schema/*.schema.json` contracts (`assertContract`) and checks a snapshot's digest (`assertSnapshot`). |
| `report-formats.js` | Renders any data report as terminal text, JSON, JSONL (RAG only), Markdown or HTML, including the interactive graph page. |

### Allowed imports

`reports` may import `cache`, `cli`, `corpus`, `output`, `page` and `shared` (`ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)). Only the bin entry
`src/commands/cli/astro-aeo.js` imports it. The whole folder is in the Node zone. File access goes
through the `cli` helpers (`src/commands/cli/io.js`), and HTML uses `src/commands/cli/csp.js` and
`src/commands/cli/formatting.js`. Enforced by `testing/checks/architecture.test.js`.

### Invariants

- No report executes consumer configuration, user modules, plugin hooks or tokenizers. RAG
  reconstruction counts tokens with the built-in approximation only (`BUILTIN_TOKENIZER_IDENTITY`).
- Every file input is read through `src/commands/cli/io.js`, so its byte limit and symbolic link
  rules apply to every report.
- Output goes to stdout unless `--output` is given. `runReport` refuses an `--output` that would
  overwrite an input, private build evidence under `.astro/aeo-cache`, or a build companion.
- Shipped data contracts validate report inputs. `contracts.js` loads only the packaged
  `schema/<name>.schema.json` files, never a remote reference, and requires every `pathname` to
  pass `inspectRootPathname`. Those files are generated by `pnpm run schema:generate` from
  `ops/generators/report-schemas.mjs` and its sibling scripts; never edit them by hand.
- Graph HTML embeds its data as escaped JSON in a `type="application/json"` script, its controls
  use only `textContent` and DOM construction, its node and edge tables are complete without
  JavaScript, and its CSP lists the exact hashes of its one style and two scripts.
- RAG content exports stay separate from content-free evidence. Missing runtime inventory must be
  disclosed: in `rag.js` an incomplete or unestablished inventory produces a warning and sets
  `buildTimeIncomplete` or `inventoryComplete: false`.
- `changesFail` trips only on confirmed changes. An incomplete or digest-mismatched snapshot turns
  an addition or removal into `unconfirmed-addition` or `unconfirmed-removal`, which never fails
  the gate. `ragChanged` counts only when the report's `baselineComplete` and `currentComplete`
  are both true.
- The frozen `validate` formatter lives in `src/commands/audit/cli/validate-report.js`;
  `reports.test.js` pins its output.

### Tests

| Test | Project | Covers |
|---|---|---|
| `reports.test.js` | `unit` | Every report kind, input limits and symbolic link refusals, atomic `0600` exports, URL baselines, graph and audit HTML policies, the published contracts, and the frozen validator formatter. |
| `cli.test.js` | `unit` | `report` and `--help` through the bin (`CLI_BIN`). |

The tests build their inputs in temporary directories; there is no shared fixture.
`pnpm run schema:check` fails when a generated contract in `schema/` is stale.

```bash
pnpm test src/commands/reports
pnpm run schema:check
```
