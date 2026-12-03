# Audit and content advice

```bash
npx astro-aeo audit                          # audits ./dist
npx astro-aeo audit dist --format sarif --output aeo.sarif
npx astro-aeo audit https://example.com/ --max-pages 200
```

`audit` runs everything `validate` checks and adds site-wide rules: broken internal links and missing
anchors, duplicate titles, descriptions and canonicals, Markdown companion quality, JSON-LD validity
through the schema graph validator, and hreflang targets and return links. When the project's
`.astro/aeo-cache` manifests sit beside the build directory, the build's own diagnostics and ownership
conflicts are reported too. Every rule ID is listed in [docs/rules.md](../../docs/rules.md); an ID is the same
string the build and `validate` already use as `code`.

Offline audits resolve absolute and protocol-relative internal links, including hreflang, when the
local origin is known from the generated `llms/manifest.json` or, as a fallback,
`.well-known/domain-profile.json`. An explicit `auditDist(distDir, { siteUrl })` option takes precedence for
internal callers. Without this metadata, relative links are still checked, but absolute URLs are
skipped: a canonical link alone does not establish the deployment's origin. External links are
never fetched by an offline audit.

Markdown quality checks use the generated companion paths (`/guide.md` for `/guide/index.html`).
An offline audit refuses a build directory reached through a symbolic link, including a linked parent.
Live audits report failed advertised companions and isolate response-body timeouts to the affected
request, so a broken linked page does not discard the rest of the report. Missing HTML language
attributes are checked both offline and live, except on noindex pages.

| Option | Meaning |
|---|---|
| `--format <name>` | `terminal` (default), `json`, `sarif`, `html`, `markdown`, `github`, or `junit`. All seven render the same report. |
| `--output <file>` | Write the report to a file (temporary file, then rename) and print nothing to standard output. |
| `--fail-on <level>` | `error` (default), `warning`, or `none`. A `junit` report fails exactly these findings' cases; the others pass with their message in `<system-out>`. |
| `--github-output <file>` / `--summary-output <file>` | Export annotations and Markdown from the same audit, without another crawl. |
| `--discovery` | URL only. Opt in to bounded discovery, sitemap, and manifest/content checks. |
| `--discovery-base <path>` | URL only, requires `--discovery`. Deployment base (default `/`). |
| `--no-score` | Omit scores and per-finding deductions. |
| `--base <path>` | Base path of a build directory. |
| `--max-pages <n>` | URL only. Page cap, default `500`, or `unlimited`. |
| `--allow-origin <origin>` | URL only, repeatable. Another origin the crawl may follow. |
| `--timeout <ms>` | URL only. Per-request timeout, default `10000`. |
| `--concurrency <n>` | URL only. Parallel requests from `1` to `32`, default `8`. |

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
are omitted. SARIF file regions use paths relative to the audited build root. URL-only findings keep
URL evidence and receive Action annotations/summary entries without a fictitious repository file.
The composite Action creates SARIF, annotations, and its summary from one audit.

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

Schema.org validity and Google support are distinct. `FAQPage` and `TechArticle` output remains
available, but neither receives a current Google profile here. Explicit `eligibility="google"`
requests explain this at `info` severity; site-wide Google checks skip unsupported types.
`Article` and `BlogPosting` receive documented recommendations, not universal required fields.
See [content optimization](#content-optimization) for examples and false positives, and
[Google profile scope](../schema/README.md#google-structured-data-profile-scope) for documentation references and limitations.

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
are resolved where possible. Generic pages are not automatically treated as articles.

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
rich results, or AI citations. See [Google profile scope](../schema/README.md#google-structured-data-profile-scope).
