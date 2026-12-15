# Audit and content advice

```bash
npx astro-aeo audit                          # audits the last build's folder
npx astro-aeo audit dist --format sarif --output aeo.sarif
npx astro-aeo audit https://example.com/ --max-pages 200
```

`audit` runs everything `validate` checks and adds site-wide rules: broken internal links and missing
anchors, duplicate titles, descriptions and canonicals, Markdown companion quality, JSON-LD validity
through the schema graph validator, and hreflang targets and return links. When the project's
`.astro/aeo-cache` manifests sit beside the build directory, the build's own diagnostics and ownership
conflicts are reported too. Every rule ID is listed in [docs/rules.md](../../../../docs/rules.md); an ID is the same
string the build and `validate` already use as `code`.

Offline audits resolve absolute and protocol-relative internal links, including hreflang, when the
local origin is known from the generated `llms/manifest.json` or, as a fallback,
`.well-known/domain-profile.json`. An explicit `auditDist(distDir, { siteUrl })` option takes precedence for
internal callers. Without this metadata, relative links are still checked, but absolute URLs are
skipped: a canonical link alone does not establish the deployment's origin. External links are
never fetched by an offline audit.

Without a target, `audit` reads the build folder the ownership ledger of the project it runs in
names: `dist` (a static build), `dist/client` (the static half of a server build) or
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also tried
with the base path appended, else `dist`. The base path is read decoded; one with a malformed
escape, or with an empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL,
is not appended. A folder that is missing (deleted since the build) or has a link at or below the
project is not used, so a ledger cannot lead the audit outside the project. When that ledger names
the folder being audited, given or not, the build evidence is read from the project the audit runs
in rather than from the folder's parent, so a nested build folder still has its diagnostics and
ownership checked, and the folder is audited with the build's base path unless `--base` names
another. Another spelling of that folder (`DIST` on a case-insensitive file system) counts as it; a
link to it does not, and is refused like any linked build folder. A corpus manifest that writes the
same base encoded (`/caf%C3%A9` for `/café`, as a config may spell it) is not reported as a base
mismatch; `validate` still compares the two spellings exactly.

Markdown quality checks use the generated companion paths (`/guide.md` for `/guide/index.html`).
An offline audit refuses a build directory reached through a symbolic link, including a linked parent.
Live audits report failed advertised companions and isolate response-body timeouts to the affected
request, so a broken linked page does not discard the rest of the report. Missing HTML language
attributes are checked both offline and live, except on noindex pages.

| Option | Meaning |
|---|---|
| `--format <name>` | `terminal` (default), `json`, `sarif`, `html`, `markdown`, `github`, or `junit`. All seven render the same report. `terminal` and `markdown` (also what `--summary-output` writes) show the first 5 findings of each rule ID and severity within its category, then one line such as `... and 168 more warning(s) [rule-id] (full list: --format json)`; the totals stay complete. Errors sort before warnings, so a rule's errors always show before its warnings. `json`, `sarif`, `html`, `junit` and `github` list every finding; `github` writes one annotation per finding, with a file and line where the finding has them. |
| `--output <file>` | Write the report to a file (temporary file, then rename) and print nothing to standard output. |
| `--fail-on <level>` | `error` (default), `warning`, or `none`. A `junit` report fails exactly these findings' cases; the others pass with their message in `<system-out>`. |
| `--github-output <file>` / `--summary-output <file>` | Export annotations and Markdown from the same audit, without another crawl. |
| `--sarif-root <path>` | Build directory only, with `--format sarif`, `--format github` or `--github-output`. The build directory's path from the repository root (`.` for the root itself), so GitHub code scanning and annotations find the files. See [SARIF paths](#sarif-paths). |
| `--discovery` | URL only. Opt in to bounded discovery, sitemap, and manifest/content checks. |
| `--discovery-base <path>` | URL only, requires `--discovery`. Deployment base (default `/`). |
| `--no-score` | Omit scores and per-finding deductions. |
| `--base <path>` | Base path of a build directory. Without it, the base the project's ledger records for the audited folder, if any. |
| `--max-pages <n>` | URL only. Page cap, default `500`, or `unlimited`. |
| `--allow-origin <origin>` | URL only, repeatable. Another origin the crawl may follow. |
| `--timeout <ms>` | URL only. Per-request timeout, default `10000`. |
| `--concurrency <n>` | URL only. Parallel requests from `1` to `32`, default `8`. |
| `--allow-loopback` | Accept a development build whose site origin is a loopback origin. See [Loopback development builds](#loopback-development-builds). |

Exit codes: `0` pass, `1` findings at or above `--fail-on`, `2` bad invocation or a target that cannot
be reached. Scores never affect the exit code.

A URL target is crawled anonymously: no cookies, no authorization, and no request to any origin outside
the start origin and `--allow-origin`, including through redirects. Queries and fragments are stripped
from page identities, at most five redirects are followed, and a response over 5 MiB is skipped. Pages
are fetched level by level in sorted order, so a capped crawl audits the same pages every time. A page
the crawl did not reach is unknown, never "broken". The JSON report records the crawl scope.

The JSON format is `AuditReportV1` (exported from `astro-aeo`, with a JSON Schema at
`astro-aeo/audit-report.schema.json`). It has no timestamp and no absolute path, so two audits of the
same input are byte-identical.

Scores use advisory `astro-aeo-readiness-v2`. Each **applicable, observed** category starts at
100. An error removes 15 points and a warning 5, with a 30-point cap per rule (errors first).
Unknown and not-applicable categories are disclosed but excluded from the overall mean. With no
applicable category, `overall` is `null`, displayed as `unknown`. Editorial hints do not change
applicability or scores. The eight categories remain unchanged. The report schema also accepts
existing readiness-v1 reports; severity, not readiness, controls failure.

Audit source regions refer to the **audited rendered HTML or companion Markdown**, never guessed
Astro/MDX source lines. Columns are one-based UTF-16, with exclusive end columns. Ambiguous locations
are omitted. SARIF file regions and GitHub annotations use paths relative to the audited build root
unless `--sarif-root` is given (see [SARIF paths](#sarif-paths)). URL-only findings keep URL evidence and receive Action
annotations/summary entries without a fictitious repository file. The composite Action creates
SARIF, annotations, and its summary from one audit.

### Loopback development builds

A build made with `site: 'http://localhost:4322'` puts that origin into every JSON-LD URL and ID,
and the schema graph validator rejects loopback hosts, so the audit reports an error for each of
them and exits `1`. With `--allow-loopback`, and only when the audited site origin (from the build
metadata, or the URL target) is a loopback origin, the page scan leaves out each finding of
`schema.invalid-validation-url`, `schema.unsafe-url`, `schema.invalid-id`,
`schema.invalid-reference` and `schema.relative-url-base-missing` whose only defect is that
origin: the offending value is checked again with the origin's host swapped for a public one, and
the finding is left out only if the value then passes. One info finding,
`audit-loopback-site-allowed`, says how many it replaced; it deducts nothing, and the replaced
findings count nowhere. A loopback URL on another origin, a value with a second defect
(credentials, an unsafe scheme) and every finding read from the build diagnostics manifest (which
carries no URL) keep their errors. On a site that is not loopback the flag changes nothing, and
without it the output is unchanged. The composite Action passes the flag through its `args` input.

### SARIF paths

GitHub code scanning reads a result's `artifactLocation.uri` as a path from the repository root and
matches it against the files committed to the repository; it does not look up `uriBaseId`. Without
`--sarif-root`, a SARIF `uri` is relative to the audited build directory, with the base `AUDITROOT`
left undefined, so in code scanning `blog/index.html` points to a file that does not exist in the
repository. With `--sarif-root`, every `uri` starts at the repository root, under the base
`%SRCROOT%`, which the run declares in `originalUriBaseIds` (described, without an absolute location):

```bash
# Run in site/, a project that builds to site/dist
npx astro-aeo audit dist --format sarif --output aeo.sarif --sarif-root site/dist
```

- A file of the build output gets the build directory's path: `site/dist/blog/index.html`.
- A source file named by a build diagnostic (read from `.astro/aeo-cache` beside the build
  directory) is relative to the project, the build directory's parent: `site/src/catalog.mjs`. With
  `--sarif-root .` that parent lies outside the repository, so such a finding gets no location and
  keeps its path in the result's `properties.file`.
- Separators are `/`, a trailing `/` is ignored, and `#`, `?` and spaces are percent-encoded. An
  absolute path, a drive, a URL or a `..` segment is a usage error (exit `2`), and so is the option
  with a URL target or with a format other than `sarif` or `github` (unless `--github-output` is
  given).
- GitHub annotations (`--format github` and `--github-output`) read their `file` from the repository
  root too, so the option writes the same paths there: `file=site/dist/blog/index.html` and
  `file=site/src/catalog.mjs`. A source file outside the repository gets no `file`, and its path is
  added to the message. Without the option, annotations keep their build-relative paths.

The limit: code scanning can only show a file that is in the commit. Build output is usually
git-ignored, so a finding in `dist/` still names a path the repository does not have; the option
makes that path correct, not present. Findings on committed files (a source file from a build
diagnostic, or build output you commit) resolve to the real file. GitHub's documentation does not
say how it shows an alert whose file is missing. The composite Action passes `--sarif-root` for you,
so with `astro-aeo` 2.3.0 or later its annotations name the same paths as its SARIF report.

Cross-page JSON-LD references use definitions in all observed pages; unvisited live targets stay
unknown. Exact duplicate visible main content is warned only for substantial, indexable pages within
the same locale/version, excluding shared chrome and shared-canonical aliases. Source bodies are not
included in duplicate findings.

`--discovery` anonymously checks robots, corpus discovery text, optional domain profile/manifest,
advertised sitemaps, identity-encoded manifest artifacts, and available companions. It never loads a
consumer tokenizer. Built-in token counts, identity artifact bytes, and normalized companion hashes are checked; custom counts,
compressed wire bytes, runtime-owned build omissions, and exhausted budgets are disclosed. Artifact
requests stay within the selected origin/base, reject credentialed/query/fragment advertisements, and
share the crawl's redirect, timeout and 5 MiB response limit. Discovery is capped at 100 resources,
16 MiB of inspected text, and 60 seconds before its last request starts. Missing optional profile/manifest files are not errors. These checks
are live HTTP evidence, not deployed-provider certification. Without this flag, discovery/corpus
coverage remains unknown unless findings establish an observed check.

## Optional publishing advice

```bash
astro-aeo audit dist --heuristics
astro-aeo audit https://example.com/ --heuristics
astro-aeo audit dist --schema-target google --fail-on warning
```

`--heuristics` adds deterministic English/German and language-neutral editorial advice at `info`
severity. Advice is score-neutral and cannot fail CI. The article review reminder compares dates
with the day the audit runs, so the same content can gain it on a later day. `--schema-target schema`
(the default) keeps existing graph checks; `google` adds documented field checks on final rendered
JSON-LD. Required Google fields produce warnings with the existing readiness deductions and
`--fail-on` behavior; recommendations remain informational. Both flags work for build directories
and live URLs, with all report formats. Neither flag changes the integration's on-build audit or
`validate`.

Every audit also checks schema.org property domains (`schema.property-outside-domain`, a warning):
a property on a JSON-LD node whose types do not define it, themselves or through a parent type,
such as `brand` on a `SoftwareApplication`. The message names up to five types that declare the
property. It reads every JSON-LD script of the rendered page, the integration's managed graph
included, and checks each node with an `@type` at any depth when the `@context` in force makes
schema.org the vocabulary: `https://schema.org` or `http://schema.org`, with or without a trailing
slash, as the context, as `@vocab` or as an entry of a context array. As in JSON-LD, a nested
`@context` extends the one in force (its terms and any `@vocab` it sets apply below it) and `null`
resets it. Any other remote context, or an `@import`, takes what it covers out of the check, since
the audit cannot see the terms it defines. It skips nodes with a type the vocabulary does not
know, keys that start with `@` or contain `:`, terms a context in force defines, the property a
Role node qualifies, and
`-input` and `-output` constraints on an Action whose base property the Action or the node holding
it defines (`query-input` on a `SearchAction`, `mathExpression-input` on a `SolveMathAction` under a
`MathSolver`). With several types, one defining type is enough.
The vocabulary is generated from the installed `schema-dts`, so it matches what the typed builders
accept, pending schema.org terms included. The build's `validation.onBuild: 'recommended'` does
not run it: its page model carries no `@context`.

Schema.org validity and Google support are distinct. `FAQPage` and `TechArticle` output remains
available, but neither receives a current Google profile here. Explicit `eligibility="google"`
requests explain this at `info` severity; site-wide Google checks skip unsupported types.
`Article` and `BlogPosting` receive documented recommendations, not universal required fields.
See [content optimization](#content-optimization) for examples and false positives, and
[Google profile scope](../../graph/schema/README.md#google-structured-data-profile-scope) for documentation references and limitations.

## Content optimization

Run `astro-aeo audit dist --heuristics` or `astro-aeo audit https://example.com/ --heuristics`
to request editorial advice. This is fixed-rule guidance, not an AI rewrite or a ranking model.
Every finding is informational, has a documentation link, adds zero score deductions, and cannot
fail a severity gate. Ordinary audits are unchanged. No article passages are copied into findings.

### Answer-first sections

Use descriptive headings and answer the question directly before adding context. A question heading
ending in `?` or `？` needs prose, a list, or a table before the next heading at the same or higher level.
Nested explanatory headings do not themselves count as an answer.

English:

```markdown
## How do I publish the site?

Run the production build, then deploy the generated directory.

1. Run `pnpm build`.
2. Deploy `dist/` with your hosting provider.
```

German:

```markdown
## Wie veröffentliche ich die Website?

Erstelle einen Produktions-Build und veröffentliche den Ausgabeordner.

1. Führe `pnpm build` aus.
2. Lade `dist/` beim Hosting-Anbieter hoch.
```

### Focused prose and structure

The first release uses fixed thresholds. Prose paragraphs longer than 150 words receive a reminder
to split them into focused sections. Code, quotations, lists, and tables are not measured as prose.
For explicit how-to titles, use an ordered list or numbered step headings. For explicit comparisons,
an accessible table can make differences easier to scan. An explicit FAQ should have question
headings followed by answers. These title patterns recognize English and German, including regional
tags such as `en-GB` and `de-DE`. Unknown or unsupported languages skip phrase detection; paragraph,
question-punctuation, attribution, dates, and percentage-symbol checks remain language-neutral.

```markdown
# Vergleich der Veröffentlichungsarten

| Variante | Geeignet für |
| --- | --- |
| Statisch | Seiten, die beim Build bekannt sind |
| Server | Inhalte, die zur Anfragezeit entstehen |
```

Do not force a table onto narrative content just to clear a finding. Keep genuine list semantics,
table headers, descriptive link labels, alternative text, and a meaningful heading hierarchy. Core
accessibility and technical audit rules remain independent of these editorial suggestions.

### Sources and attribution

Percentage and simple statistical claims receive advice when there is no source link in the same
paragraph. A link is only a citation signal: the audit does not verify evidence or visit that source.
Dates and version numbers are excluded. A citation in a different paragraph may not satisfy this
small, deliberately local heuristic.

Image destinations, URLs inside code, and contact links such as `mailto:` and `tel:` do not count
as citations. Hidden rendered descendants contribute neither prose nor citation links.

```markdown
In the sample, 42% chose the static option ([study](https://example.com/study)).

In der Stichprobe wählten 42 Prozent die statische Variante
([Studie](https://example.com/study)).
```

Articles should name their author in a Person/Organization JSON-LD author, visible author markup
(`rel="author"` or `itemprop="author"`), or author metadata. Same-page structured author references
are resolved where possible. A page counts as an article when it has an `Article`, `BlogPosting`,
`TechArticle` or `NewsArticle` entity, an `<article>` element, or `og:type` set to `article`; a page
with none of these is not checked. Starlight sets `og:type` to `article` on every page and its cards
render `<article>` elements, and `astro-aeo/starlight` adds a `TechArticle` (unless `techArticle:
false`), so every Starlight page counts, the splash home pages included. Naming the site's team or
organization once in configuration satisfies the rule for every page:
`metadata: { fillMissing: true, defaults: { author: { name: 'Docs team', url: 'https://example.com/team' } } }`
adds `<meta name="author">` (and `<link rel="author">` with a `url`) wherever a page has none.

### Genuine dates

An article whose latest valid publication/modification date is more than 365 UTC days old receives
a review reminder. Age alone does not make evergreen content outdated. Review factual accuracy,
examples, source links, and instructions; change modification dates only after a genuine edit.
Missing or invalid calendar dates do not trigger the freshness reminder. Future dates are not
treated as old. Offset-free datetimes are interpreted as UTC. Each audit captures one current date
for all pages. Freshness advice can change across audit dates for otherwise identical content;
programmatic callers and automated tests can pin the `now` option for reproducibility.

### Analysis scope and false positives

Editorial analysis prefers an available Markdown companion, then rendered `main`, then `article`.
The audit cannot always distinguish authored Markdown from a generated companion, so it treats an
available companion as the preferred content representation. Noindex pages are skipped. Without
either a companion or a reliable content region, no editorial advice is emitted.

Heuristics are signals, not verdicts: percentages can describe examples rather than factual claims;
navigation can look like a question; legitimate prose can exceed the threshold; attribution may
use an unrecognized custom byline. Markdown parsing is intentionally lightweight, not an MDX
evaluator. Inspect the visible page before making changes. The checker never rewrites content.

### Schema matching visible content

Choose Schema.org types that describe what visitors actually see. Do not fabricate offers, reviews,
prices, authors, credentials, or business details. Components accept typed inputs and safely serialize
them, but cannot verify that claims match visible content.

`astro-aeo audit dist --schema-target google` adds separate, opt-in provider field checks. Google
requirements produce warnings with existing score deductions; recommendations are informational.
Schema.org validity is not Google eligibility, and neither establishes indexing, search visibility,
rich results, or AI citations. See [Google profile scope](../../graph/schema/README.md#google-structured-data-profile-scope).

## Working on this code

This folder holds the audit engine and the frozen `validate` checks. The `validate` command is
documented in the [CLI README](../cli/README.md#validator-cli).

### File map

Paths are relative to this folder.

| File | Role |
|---|---|
| `rules.js` | The immutable rule registry: every `ruleId` with its category, default severity, help URL and where it applies (`build`, `offline`, `live`). Also `AUDIT_CATEGORIES`, whose order is the report order. |
| `finding.js` | Builds the public `Finding`, and adapts the older shapes (validator findings, build diagnostics, schema graph findings, sitemap findings) to it, keeping each `code` verbatim as `ruleId`. A build diagnostic's finding carries the `PROJECT_FILE` symbol: its `file` is relative to the project, not the build directory. |
| `facts.js` | Defines `PageFacts`, what the rules need to know about one page, and produces it from rendered HTML (`extractPageFacts`) or from a build page record (`factsFromPageRecord`). |
| `site-rules.js` | `auditPages`: the site-wide rules over `PageFacts` (titles, descriptions, canonicals, links and anchors, companion quality, JSON-LD, hreflang and version alternates), plus the opt-in Google profile and editorial checks. |
| `editorial.js` | The score-neutral editorial heuristics behind `--heuristics`: content blocks from Markdown or HTML, and the advice derived from them. |
| `regions.js` | Line and column locations inside the audited HTML or Markdown bytes, and `markdownCodeRanges`, the one reader of Markdown code (fenced blocks and code spans) that the companion rules skip. |
| `applicability.js` | Decides per category whether the audit observed enough to score it: `applicable`, `not-applicable` or `unknown`. |
| `score.js` | Advisory readiness scoring (`astro-aeo-readiness-v2`): a deduction per finding with a per-rule cap, a score per applicable category, and their mean. |
| `report.js` | Builds and serializes the deterministic `AuditReportV1`, with a total order over findings. |
| `local.js` | `auditDist`: the offline audit of a build directory. Runs `validateDist` and reads the private `.astro/aeo-cache` manifests when they exist. |
| `live.js` | `auditLive`: the anonymous, bounded crawl of a deployed site. |
| `vocabulary.js` | `propertiesOutsideDomain`: the `schema.property-outside-domain` check over one parsed JSON-LD script, reading the generated table. |
| `schema-vocabulary.js` | Generated, never edited: every schema.org type `schema-dts` declares, with its parent types and its own properties (`node ops/generators/generate-schema-vocabulary.mjs`). |
| `loopback.js` | `--allow-loopback`: decides whether a schema finding is caused only by the site's loopback origin, and collapses the marked findings into one `audit-loopback-site-allowed` note after deduplication. |
| `live-discovery.js` | The `--discovery` checks of a deployed site's advertised discovery and corpus artifacts. |
| `build.js` | `recommendedAuditDiagnostics`: the offline rules a build can answer from its page model, as diagnostics for `validation.onBuild: 'recommended'`. Build time. |
| `validate.js` | `validateDist` and `ValidateResult`: the frozen checks of `astro-aeo validate`. |
| `validate-corpus.js` | The validator's corpus checks: manifest or filesystem topology, locale families, hashes, token counts, aliases and gzip siblings. |
| `cli/audit.js` | `runAudit`: parses the `astro-aeo audit` flags, runs a local or live audit, renders and writes the outputs, and returns the exit status. |
| `cli/validate-report.js` | The frozen human and JSON output of `astro-aeo validate`. |
| `cli/formats/audit-formats.js` | The format table and dispatcher. |
| `cli/formats/terminal.js` | Terminal format, with repeated findings collapsed per rule and severity. |
| `cli/formats/collapse.js` | `collapseFindings`: the first `SHOWN_PER_RULE` (5) findings of each rule ID and severity per category, then one entry counting the rest, which all have that severity. Used by the terminal and Markdown formats only. |
| `cli/formats/github.js` | GitHub Actions annotations, with paths from the build root, or from the repository root under `--sarif-root`. |
| `cli/formats/repository-path.js` | `repositoryPath`: a finding's file from the repository root, shared by `sarif.js` and `github.js`. |
| `cli/formats/sarif.js` | SARIF 2.1.0, with paths from the build root, or from the repository root under `--sarif-root`. |
| `cli/formats/html.js` | A self-contained HTML page with no script and a hash-based CSP. |
| `cli/formats/markdown.js` | Markdown summary (also `--summary-output`), with repeated findings collapsed per rule and severity. |
| `cli/formats/junit.js` | JUnit XML, one suite per category. |

### Allowed imports

`audit` may import `cache`, `cli`, `corpus`, `discovery`, `markdown`, `output`, `page`, `schema` and
`shared` (`ALLOW` in [`architecture.config.js`](../../../testing/checks/architecture.config.js)). It is
imported by `integration` (`build.js`, through the build writer), `doctor` (`facts.js`) and the bin
entry `src/commands/cli/astro-aeo.js`. The whole folder is in the Node zone, so no edge-safe file
(anything built into SSR or edge output) may import it. `cli/` is a zone folder and `formats` a
declared sub-area of `audit`; by rule R11 only the bin entry and files inside `cli/` import `cli/`.
Enforced by `testing/checks/architecture.test.js`.

### Invariants

- `rules.js` is the immutable registry. A `ruleId` is an existing emitted `code`, spelled
  verbatim. `rules.test.js` fails when any emitter under `src/` gains a code the registry lacks, or
  when the registry lists a code no source mentions.
- `docs/rules.md` is generated from the registry (`node ops/generators/generate-rule-docs.mjs`,
  run in `astro-aeo/`) and `rules.test.js` compares it byte for byte. Never edit it by hand.
- `schema-vocabulary.js` is generated from the installed `schema-dts` and compared byte for byte
  by `ops/generators/schema-vocabulary.test.js`; after a `schema-dts` upgrade, regenerate it with
  `node ops/generators/generate-schema-vocabulary.mjs` in `astro-aeo/`. Only `vocabulary.js` reads
  it, and the whole folder is in the Node zone, so it never enters a server build.
- The order of `AUDIT_CATEGORIES` is part of the report contract.
- `site-rules.js` runs over `PageFacts`, which `local.js` (a build directory), `live.js` (an
  anonymous, origin-allowlisted crawl) and `build.js` (`validation.onBuild: 'recommended'`) each
  produce, so one rule set serves all three.
- `report.js` builds the deterministic `AuditReportV1`: `compareFindings` is a total order, so two
  audits of the same input serialize to the same bytes. `cli/audit.js` and `cli/formats/` only
  parse flags and render; no format recomputes anything.
- The exit status follows severities only (`--fail-on`, through `failsGate` in
  `src/commands/cli/formatting.js`); scores never gate. The JUnit report fails exactly the cases
  that fail the gate.
- Readiness v2 scores only categories whose applicability is `applicable`. `applicability.js`
  marks a category it did not observe `unknown`, never a success, and `score.js` leaves unknown
  and not-applicable categories out. `not-applicable` rests on an absence (no indexable page, no
  structured data, a single language, no rendered links), so it needs a complete inventory; a live
  crawl or an offline audit without complete build evidence reports such a category `unknown`.
- `regions.js` locations point only into audited bytes (rendered HTML or a Markdown companion),
  never into inferred Astro or MDX source.
- The companion rules ignore Markdown code through `markdownCodeRanges` alone: fenced blocks
  (indented up to three spaces within their list item or block quote, backticks or tildes, unclosed
  ones running to the end of their list item, block quote or document; a line with fewer quote
  markers ends one, since a fence has no lazy continuation) and code spans of any backtick run,
  across line breaks within a paragraph. A backtick run after an odd number of backslashes opens no
  code span (it can still close one), and an HTML block of CommonMark types 1 to 7 ends the
  paragraph and holds no code, so no backticks pair across it and no fence opens in it. Type 7, a
  line holding only one complete open or closing tag (such as `<custom-el>` or `</span>`), starts
  a block only where no paragraph is open, so a lazy continuation line is still paragraph text.
  Inside a block quote (a marker's optional space may be a tab) a fence is masked line by line after the quote markers, so masking blanks
  only code and every offset stays in place. `markdown-html-residue` searches the same masked text as `markdownRegion`, so the
  finding and its location always agree. Indented code blocks without a fence are not masked.
- `live.js` sends no cookie, authorization or caller header, contacts only allowlisted origins,
  checks every redirect hop against that list, and queues each breadth-first level in sorted
  order, so which pages fit under the cap never depends on response timing.
- Live discovery runs only with `--discovery` and is bounded (`DISCOVERY_LIMIT` resources,
  `DISCOVERY_BYTES`, one `DISCOVERY_DEADLINE_MS` deadline). It never imports a site's tokenizer, and
  an unvisited page target stays unknown rather than missing.
- `--github-output` and `--summary-output` render the same report object as the main output: one
  audit observation feeds every export.
- SARIF and GitHub annotations without `--sarif-root` keep their bytes (`AUDITROOT`, build-root
  paths). With it, both take every path from `repositoryPath` (`cli/formats/repository-path.js`),
  so they name the same files. The `PROJECT_FILE` symbol never reaches JSON; only that helper reads
  it, to place a source file under the project root.
- `local.js` refuses a build root reached through a symbolic link (`UnsafeAuditRootError`), and
  never reports an absolute path or a source body from the private manifests.
- Audit HTML gets its Content-Security-Policy from `src/commands/cli/csp.js`, with exact hashes and
  `script-src 'none'`.
- `validate.js`, `ValidateResult` and `cli/validate-report.js` are frozen, output included. New
  checks go to `audit`. Standalone validation never imports a configured custom tokenizer.

### Tests

All audit tests run in the `unit` project.

| Test | Covers |
|---|---|
| `rules.test.js` | Registry completeness against every emitter in `src/`, no stale or malformed entries, and a current `docs/rules.md`. |
| `finding.test.js` | Adapters from the older finding shapes to `Finding`. |
| `site-rules.test.js`, `closure.test.js` | Site-wide rules, and cross-page evidence: references, duplicates within a locale and version, unknown applicability (including metadata on a partial inventory of noindex pages). |
| `editorial.test.js` | Editorial heuristics. |
| `regions.test.js` | Source locations. |
| `score.test.js`, `report.test.js` | Scoring, report order, byte-stable serialization and the wire schema keys. |
| `local.test.js` | Offline audit over temporary builds and `fixtures/prebuilt/dist-broken`. |
| `vocabulary.test.js` | `schema.property-outside-domain`: own, inherited and multiple-parent types, several types, nesting, contexts (arrays, nested contexts, `null`, unreadable remote contexts), Role and Action exceptions. The table's freshness is checked by `ops/generators/schema-vocabulary.test.js`. |
| `loopback.test.js` | `--allow-loopback` offline and live: the note, a foreign loopback URL (also when a replaced finding repeats its error word for word), a second defect, a site that is not loopback, a manifest finding. |
| `live.test.js`, `live-discovery.test.js` | Crawl against a local HTTP server or an injected `fetch`, and bounded discovery. |
| `build.test.js` | Diagnostics for `validation.onBuild: 'recommended'`. |
| `validate.test.js`, `validate-corpus.test.js` | The validator, over `fixtures/prebuilt/` and temporary corpora. |
| `cli/audit-cli.test.js` | `audit` and `validate` through the bin (`CLI_BIN`), over `prebuilt/dist-valid` and `prebuilt/dist-broken`. |
| `cli/formats/audit-formats.test.js` | Every output format, and which ones collapse repeated findings. |
| `cli/validate-report.test.js` | The frozen validator text. |

`fixtures/prebuilt/dist-valid`, `dist-broken` and `dist-nollms` are frozen inputs:
`.gitattributes` disables line-ending conversion for them, and nothing regenerates them. Elsewhere,
`src/commands/reports/reports.test.js` pins the validator formatter and the audit HTML policy,
`examples/examples.test.js` requires every non-EmDash example to audit with no errors, and
`pnpm run benchmark:audit` holds audit performance on a generated site.

```bash
pnpm test src/commands/audit
pnpm run test:examples examples/examples.test.js
pnpm run benchmark:audit
```
