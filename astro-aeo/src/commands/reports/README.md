# Read-only data reports

Use `astro-aeo report traffic|changes|inspect|graph|rag` to inspect existing observations,
private build evidence and published artifacts without executing consumer configuration.
Traffic discloses observed counts, sampling and coverage; changes defaults to no failure gate.
Inspection warns on evidence mismatches. Graph HTML is offline, escaped and hash-CSP protected,
with filters and a no-JavaScript table. RAG exports private records or available companions
without requiring prior RAG enablement, and discloses build-time incompleteness.

```sh
astro-aeo report traffic observations.jsonl --from 2026-10-01 --to 2026-11-01 --format json
astro-aeo report changes --baseline previous-pages-v1.json
astro-aeo report inspect . --page '/guide/**' --format json
astro-aeo report graph dist/schema/graph.jsonld --output graph.html
astro-aeo report rag . --output private/rag.jsonl
```

Inputs are bounded and project evidence refuses symlinks. Outputs are stdout unless explicitly
exported with `--output` (atomic, mode `0600`). See [report options, limits and contracts](#read-only-reports).

## Read-only reports

Reports consume observations, sanitized build evidence, and available public artifacts. They
never execute consumer configuration, user modules, hooks or tokenizers, crawl a site, or
write migrations. No report is proof of deployed provider behavior.

```sh
astro-aeo report traffic observations.jsonl --from 2026-10-01 --to 2026-11-01 --format json
cat server.log | astro-aeo report traffic - --weighted --bucket minute
astro-aeo report changes --baseline previous-pages-v1.json --format markdown
astro-aeo report inspect . --page '/guide/**' --format json
astro-aeo report graph dist/schema/graph.jsonld --output graph.html
astro-aeo report rag . --format jsonl --output private/rag.jsonl
```

All five commands support `--format terminal|json|markdown|html` and `--output <file>`.
Graph defaults to HTML; RAG additionally supports JSONL and defaults to it. Other defaults
are terminal output. Warnings are available in report envelopes and on stderr, so JSONL
stdout remains ingestion-ready. Malformed-input or invocation failures exit 2. Successful
reports exit 0 unless an explicitly configured changes gate fails, which exits 1.

Each input is limited to 16 MiB of UTF-8. Streaming stdin and URL responses are capped while
reading. Traffic accepts at most 100,000 events and 64 KiB per event line. Private RAG files
share one 16 MiB budget. Companion discovery is bounded to 100,000 directory entries, 32
levels, and 16 MiB of combined companion text. Graph traversal is capped at 100,000 visits,
32 levels, 10,000 nodes and 50,000 edges. Split large observation logs into bounded windows;
this release does not ingest host logs or execute arbitrary JSON schemas.

Project evidence and discovered companions refuse symlinked directories and files. The check
covers the selected project (or the working directory) and everything below it; folders above
it, such as a symlinked home directory, are the environment's choice and are not inspected. Explicit
output uses an atomic sibling transaction and mode `0600`, refuses symlink targets, and
does not modify inputs. Outputs cannot overwrite consumed inputs, companions or private build evidence. Default evidence is `.astro/aeo-cache` beneath the selected project.
Exported content can contain authored Markdown: keep private RAG exports separate from
content-free snapshot and trace evidence.

### Traffic

`report traffic [file|-]` accepts JSONL events or console lines beginning exactly
`astro-aeo:analytics-v1 `. Unmarked console chatter is ignored when marked events are present.
Malformed marked events and forbidden request fields are rejected, not counted.

`--from` is inclusive; `--to` is exclusive. Date-only filters use UTC midnight. Full timestamps
must be `YYYY-MM-DDTHH:mm:ss.000Z`. `--bucket day` is the default, with `minute` also available.
Reports include observed totals and buckets by time, bounded path, claimed crawler,
representation and status. They disclose sample rates, scopes, surfaces, registry versions
and `observable-only` coverage. Crawler identity is a User-Agent claim, not authentication.

`--weighted` additionally sums `1 / sampleRate` for matched events. This is an
inverse-probability estimate, not measured full-site traffic. Missing surfaces, failures and
coverage gaps cannot be estimated from observations. No IP, query, referrer, cookie,
authorization or raw-header fields are accepted. Reports neither deduplicate nor infer
unobserved visits.

### Changes

`report changes [current-snapshot] --baseline <file|URL>` compares snapshot v1 page component
hashes and artifact ownership etags. The default current snapshot is
`.astro/aeo-cache/pages-v1.json`. Page identity is pathname, locale and content version.
Artifact identity is public pathname. Source, HTML, Markdown, metadata, graph and
directive changes are listed separately; private RAG hash changes are also disclosed.

The default `--fail-on none` never treats a content change as an invocation failure.
Choose `added`, `changed`, `removed` or `any` to gate on confirmed changes. Incomplete or
digest-mismatched current inventories cannot confirm removals; incomplete baselines cannot
confirm additions. Unconfirmed entries do not trip the gate. Digest warnings remain visible.
A private RAG hash change (including RAG turned on or off, so only one snapshot has the hash)
trips `changed` and `any` only when both inventories are complete; otherwise `ragChanged` is
still reported but does not fail the command.

URL baselines must be explicit HTTP(S), without credentials or fragments. Requests have a
two-second timeout, reject redirects, enforce the byte cap, and resolve no references.
Snapshots contain hashes and public route patterns, not source bodies, absolute source paths,
timestamps or raw diagnostics.

### Inspect

`report inspect [project]` joins snapshot v1, optional trace v1, and the build folder's
`llms/manifest.json` when available. Use `--manifest <file>` for another emitted manifest,
`--dist <dir>` for a custom output location, and repeatable `--page <glob>` to select routes.

Without `--dist`, `inspect` and `rag` read the build folder the ownership ledger names, out of
`dist` (a static build), `dist/client` (the static half of a server build) and
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also tried
with the base path appended. The base path is read decoded; one with a malformed escape, or with an
empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL, is not appended. A
folder that is missing (deleted since the build) or has a link at or below the project is not used,
so a ledger cannot lead a report outside the project. When none of them is used, or there is no
ledger, they read `dist`. An explicit `--dist` always wins. The ledger only names the folder: the reports
still validate it, and a mismatch stays a warning.

The report exposes component hashes, sanitized stage outcomes, renderer/source strategies,
graph provenance counts, transform owners, diagnostic counts, companion hashes and token
counts. Missing trace and inconsistent snapshot/trace/deployment/ownership identities are
warnings, not assurances. Public manifests have no build digest: their exact bytes are
compared with snapshot ownership etags instead. Selection does not rewrite or delete anything.

### Graph

`report graph [file]` defaults to `schema/graph.jsonld` in the build folder of the project it runs
in (found as for `inspect`, else `dist`); choose an explicit path when your graph artifact uses a
custom destination. It extracts JSON-LD nodes and references
without resolving `@context` or fetching linked IDs. A typed or named entity without an
`@id`, such as an embedded author, becomes its own node with a content-derived `_:` ID and
an edge from the entity that contains it. `--type <type>`, `--node <ID>`, and
`--depth 0|1|2|3` select types and undirected neighborhoods.

HTML provides local search, type and neighborhood controls, plus complete initial nodes
and edges tables for readers without JavaScript. IDs and labels are inert text, never
data-derived HTML or executable URLs. No remote assets are loaded. Exact inline script
and style bytes are SHA-256 pinned in a restrictive CSP; there are no inline handlers.
Audit HTML receives equivalent style-only CSP protection. Graph URLs containing credentials
or query values are refused; JSON-LD labels and identities remain authored claims.

### RAG

`report rag [project]` first reads private `rag-v1/index-v1.json` and its indexed locale
and version JSONL files. It validates file and record hashes, record identities, count
contracts, and built-in approximate counts. It warns on snapshot/index/content digest
mismatch and discloses runtime-owned or incomplete build inventories. Custom-tokenizer
counts are preserved as declared measurements, not independently recalculated.

Without private records, it reconstructs records from available build companions and an
optional corpus manifest, using the shared heading-aware block planner and built-in
`astro-aeo-approx@1` tokenizer. It works without prior `corpus.rag` enablement.
`--dist <dir>` selects output, `--manifest <file>` supplies page locale/version metadata,
and `--max-tokens <n>` controls reconstructed chunks (default 512). Existing private
records retain their build-time budget. Repeatable `--page <glob>` filters exports.

Generated scalar frontmatter is removed from reconstructed text. Without a manifest,
published URL frontmatter is used; otherwise supply `--origin https://example.com` and an
optional `--base /docs`. Without a manifest, locale/version/index eligibility may be
unavailable. Missing companions and unestablished runtime inventory are disclosed.
Companion reconstruction cannot recover private index directives or plugin drop decisions.
Reconstruction exports available published text, not unavailable source, and may differ
from private records in trailing newline/footer metadata. Records are chunked as in the
build: an oversized table, list or fence is split into pieces when it can be (see
[oversized tables, lists and code](../../content/corpus/rag/README.md#oversized-tables-lists-and-code)
for the blocks kept whole), other blocks remain intact, and a chunk still over the budget is
disclosed. See [ingestion examples](../../content/corpus/rag/README.md#framework-mappings).

### Versioned contracts

Package schema subpaths include `analytics-event.schema.json`, `analytics-report.schema.json`,
`changes-report.schema.json`, `page-snapshot.schema.json`, `processing-trace.schema.json`,
`inspect-report.schema.json`, `graph-report.schema.json`, `rag-report.schema.json`,
`rag-record.schema.json` and `rag-index.schema.json`. Their current wire version is 1.
Corresponding report and private evidence declarations are exported from `astro-aeo`.
Existing `validate` and `ValidateResult` output remain frozen.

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
