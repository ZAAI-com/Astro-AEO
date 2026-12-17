# Audit: check a build or a deployed site

`astro-aeo audit` reads the pages and files a build wrote, or crawls a deployed site, and lists what keeps a search engine or an AI assistant from reading it well: broken internal links, duplicate titles, thin companions (the Markdown copies of your pages), invalid structured data and more. It also scores each area.

Read this page to understand the report and its scores, to choose a report format, to fail a CI job on findings, to audit a deployed URL, to ask for editorial advice, or to run the audit as a GitHub Action. The audit needs no configuration: run it after `astro build`.

## Example

On a build of the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog):

```bash
astro build
npx astro-aeo audit                          # audits the last build's folder
```

```text
metadata
  ! [og-description-length] og:description length should be 50-200 characters (found 36): / (/)
  ! [og-description-length] og:description length should be 50-200 characters (found 34): /blog/first-post (/blog/first-post)

  discovery                100
  metadata                  90
  markdown                 100
  structured-data          100
  links                    100
  build                    100
  corpus: unknown (Corpus artifacts were not inspected.)
  internationalization: not-applicable (A multilingual inventory was not established.)
  overall (advisory)     98.33

astro-aeo audit: 0 error(s), 2 warning(s), 0 note(s) across 2 page(s) in dist
```

The findings come first, grouped by category. `x` marks an error, `!` a warning and `i` a note. The name in brackets is the rule ID, and the place in parentheses is the page or file, with a line and column where the audit knows them. Then come the scores, and a last line with the totals and the folder that was audited.

The target can also be a folder you name, or the address of a deployed site:

```bash
npx astro-aeo audit dist --format sarif --output aeo.sarif
npx astro-aeo audit https://www.example.com/ --max-pages 200
```

## Check it works

```bash
npx astro-aeo audit; echo "exit: $?"
```

The last line of the report names the folder that was audited (`in dist`), and the exit status is `0` when no finding is an error.

## What does the audit check?

`audit` runs everything [`validate`](../cli/README.md#validator-cli) checks and adds rules that look at the whole site:

- broken internal links and missing anchors;
- duplicate titles, descriptions and canonicals;
- the quality of the Markdown companions;
- JSON-LD validity, through the schema graph validator, and [properties that do not belong to their type](#when-a-json-ld-property-does-not-belong-to-its-type);
- hreflang targets and return links;
- a missing language attribute on the HTML, for build folders and URLs alike, except on `noindex` pages.

When the private records of the build (the manifests in `.astro/aeo-cache`) sit beside the build folder, the audit also reports the build's own diagnostics and its ownership conflicts (two producers that claimed the same path).

Every rule ID is listed in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md). An ID is the same string the build and `validate` use as `code`.

## What the scores mean

The scores are advice. They never change the exit status: only the severity of the findings does.

- The scheme is named `astro-aeo-readiness-v2`. Its categories are `discovery`, `metadata`, `markdown`, `corpus`, `structured-data`, `internationalization`, `links` and `build`.
- Each category that applies and was observed starts at 100. An error removes 15 points and a warning 5, and one rule can remove at most 30 points (its errors count first). In the example, two warnings of one rule take `metadata` to 90.
- A category the audit could not observe is `unknown`, and one that does not apply to the site is `not-applicable`. Both are shown with the reason, and both are left out of the overall score. In the example, `corpus` is `unknown` because the build has no `llms/manifest.json` to inspect (`corpus.manifest.enabled` writes one).
- `overall` is the mean of the scored categories. With no applicable category it is `null`, shown as `unknown`.
- Editorial hints (`--heuristics`) change neither which categories apply nor any score.
- `--no-score` leaves out the scores and the deduction of each finding.

## Flags

| Flag | Default | What it changes |
|---|---|---|
| `[distDir\|URL]` | the last build's folder, else `dist` | What to audit: a build folder, or the address of a deployed site. See [Which build folder does the audit read?](#which-build-folder-does-the-audit-read) |
| `--format <name>` | `terminal` | The format of the report: `terminal`, `json`, `sarif`, `html`, `markdown`, `github` or `junit`. See [Report formats](#report-formats). |
| `--output <file>` | none | Writes the report to a file (a temporary file, then a rename) and prints nothing to standard output. |
| `--fail-on <level>` | `error` | The severity from which the audit exits `1`: `error`, `warning` or `none`. A `junit` report fails exactly these findings' cases; the others pass with their message in `<system-out>`. |
| `--github-output <file>`, `--summary-output <file>` | none | Also write GitHub annotations and a Markdown summary from the same audit, without another crawl. |
| `--sarif-root <path>` | none | Build folder only, with `--format sarif`, `--format github` or `--github-output`. The build folder's path from the repository root (`.` for the root itself), so GitHub code scanning and annotations find the files. See [SARIF paths](#sarif-paths). |
| `--heuristics` | off | Adds editorial advice as notes. See [How do I get editorial advice?](#content-optimization) |
| `--schema-target <target>` | `schema` | `google` adds checks of the fields Google documents. See [How do I check the fields Google documents?](#how-do-i-check-the-fields-google-documents) |
| `--no-score` | off | Omits scores and per-finding deductions. |
| `--base <path>` | the base the last build recorded for the audited folder, if any | Base path of a build folder. |
| `--allow-loopback` | off | Accepts a development build whose site origin is a loopback origin (`localhost`). See [Loopback development builds](#loopback-development-builds). |
| `--discovery` | off | URL only. Opts in to bounded discovery, sitemap, and manifest and content checks. See [How do I audit a deployed site?](#how-do-i-audit-a-deployed-site) |
| `--discovery-base <path>` | `/` | URL only, requires `--discovery`. The deployment base. |
| `--max-pages <n>` | `500` | URL only. The page cap, or `unlimited`. |
| `--allow-origin <origin>` | none | URL only, repeatable. Another origin the crawl may follow. |
| `--timeout <ms>` | `10000` | URL only. The timeout of each request. |
| `--concurrency <n>` | `8` | URL only. Parallel requests, from `1` to `32`. |

Exit codes: `0` pass, `1` findings at or above `--fail-on`, `2` bad invocation or a target that cannot be reached. Scores never affect the exit code. A URL-only flag with a build folder, or `--base` with a URL, is a bad invocation.

To fail a job on warnings too:

```bash
npx astro-aeo audit --fail-on warning
```

## Report formats

All formats render the same report.

| Format | What you get |
|---|---|
| `terminal` | The text shown above. It shows the first 5 findings of each rule ID and severity within its category, then one line such as `... and 168 more warning(s) [rule-id] (full list: --format json)`. The totals stay complete. |
| `markdown` | A Markdown summary, which is also what `--summary-output` writes. It shortens long lists as `terminal` does. |
| `json` | Every finding, as `AuditReportV1`. |
| `sarif` | Every finding, as SARIF 2.1.0 for GitHub code scanning. |
| `html` | Every finding, as one self-contained page with no script. |
| `junit` | Every finding, as JUnit XML with one suite per category. |
| `github` | One GitHub Actions annotation per finding, with a file and line where the finding has them. |

Errors sort before warnings, so a rule's errors always show before its warnings.

The JSON report of the example (shortened and reflowed: the full report lists six scored categories, eight applicability entries and both findings):

```json
{
  "version": 1,
  "tool": { "name": "astro-aeo", "version": "2.4.0" },
  "target": { "kind": "dist", "value": "dist" },
  "summary": { "errors": 0, "warnings": 2, "infos": 0, "pagesChecked": 2 },
  "scores": {
    "rubric": "astro-aeo-readiness-v2",
    "overall": 98.33,
    "categories": [{ "category": "metadata", "score": 90, "findings": 2 }],
    "applicability": [{ "category": "corpus", "status": "unknown", "reason": "Corpus artifacts were not inspected." }]
  },
  "findings": [
    {
      "version": 1,
      "ruleId": "og-description-length",
      "severity": "warning",
      "category": "metadata",
      "message": "og:description length should be 50-200 characters (found 36): /",
      "file": "/",
      "helpUrl": "https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md#og-description-length",
      "deduction": 5
    }
  ]
}
```

- **The JSON format is `AuditReportV1`.** The type is exported from `astro-aeo`, with a JSON Schema at `astro-aeo/audit-report.schema.json`. The report has no timestamp and no absolute path, so two audits of the same input are byte-identical. The schema also accepts reports scored with the earlier `astro-aeo-readiness-v1`. Severity, not readiness, controls failure.
- **Where a finding points.** A location refers to the audited rendered HTML or companion Markdown, never to a guessed line of your Astro or MDX source. Columns are one-based UTF-16, with exclusive end columns. An ambiguous location is omitted.
- **Paths in SARIF and annotations.** SARIF file regions and GitHub annotations use paths relative to the audited build folder unless `--sarif-root` is given (see [SARIF paths](#sarif-paths)). A finding that has only a URL keeps its URL as evidence and gets an annotation and a summary entry without a made-up repository file.

## GitHub Action

The [Astro-AEO action](https://github.com/marketplace/actions/astro-aeo), listed on the GitHub Marketplace, audits your build in a workflow:

<!-- generated:action -->

```yaml
permissions:
  contents: read
  security-events: write   # only needed for the SARIF upload
steps:
  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  - run: npm ci && npm run build
  - uses: ZAAI-com/Astro-AEO@2.5.1
    with:
      fail-on: error          # error, warning or none
```

<!-- /generated:action -->

The action runs the `astro-aeo` your project installed, so the audit matches the version that built the site. It writes a SARIF report, uploads it to GitHub code scanning, adds a Markdown summary to the job, and only then reports the audit's exit status, so findings are uploaded even when they fail the job. The SARIF report, the annotations and the summary all come from one audit.

Its inputs, as [`action.yml`](https://github.com/ZAAI-com/Astro-AEO/blob/main/action.yml) defines them:

| Input | Default | What it changes |
|---|---|---|
| `target` | empty | The build folder or deployed URL to audit. Empty means the folder the last build recorded, as `astro-aeo audit` picks it without a target (`dist`, `dist/client` for a server build, or the assets folder of an `@astrojs/cloudflare` 15 build), else `dist`. |
| `working-directory` | `.` | The folder of the Astro project, where `astro-aeo` is installed. |
| `fail-on` | `error` | Fails the step on findings at this level: `error`, `warning` or `none`. |
| `upload-sarif` | `'true'` | Uploads the SARIF report to GitHub code scanning. This needs the `security-events: write` permission. |
| `sarif-file` | `astro-aeo.sarif` | Where to write the SARIF report, relative to the working directory or absolute. |
| `args` | empty | Extra arguments for `astro-aeo audit`, such as `--base /docs` or `--max-pages 200`. |

It has two outputs: `sarif-file`, the path of the SARIF report, and `exit-code`, the exit code of the audit (`0` pass, `1` findings at or above `fail-on`, `2` bad invocation).

- **Workflows without `security-events: write`.** Set `upload-sarif: 'false'` there. A pull request from a fork is such a workflow.
- **Which folder is audited.** Without `target`, the action audits the folder your last build recorded, as `astro-aeo audit` does without one: `dist`, `dist/client` for a server build, or the assets folder of an `@astrojs/cloudflare` 15 build. It audits `dist` when no build is recorded, when the record cannot be used (its folder was deleted since the build, for one), or when your `astro-aeo` is older than 2.4.0. Set `target` for a build folder of your own (a custom `outDir`) or a deployed URL.
- **Paths in code scanning.** Code scanning reads SARIF file paths from the repository root, and GitHub reads annotation paths the same way. When the audited folder is inside the repository and your project has `astro-aeo` 2.2.0 or later, the action passes that folder's path from the repository root as `--sarif-root`, so `working-directory: site` with `target: dist` reports `site/dist/blog/index.html`, and a source file named by a build diagnostic as `site/src/...`. With `astro-aeo` 2.3.0 or later the pull request annotations use the same paths. A URL target has no files, and an older `astro-aeo` gets the earlier, build-relative paths.
- **Alerts without a file.** Code scanning can only show a file that is in the commit: build output is usually git-ignored, so those alerts name the right path but have no file to open. See [SARIF paths](#sarif-paths).

## How do I audit a deployed site?

Give the audit an address instead of a folder:

```bash
npx astro-aeo audit https://www.example.com/ --max-pages 200
```

The audit crawls the site from that page, anonymously. An audit of an address is called a live audit, and an audit of a build folder an offline audit.

- It sends no cookies and no authorization. It makes no request to any origin outside the start origin and the origins you add with `--allow-origin`, also when a redirect points elsewhere.
- Queries and fragments are stripped from page identities, at most five redirects are followed, and a response over 5 MiB is skipped.
- Pages are fetched level by level in sorted order, so a capped crawl audits the same pages every time.
- A page the crawl did not reach is unknown, never "broken". A JSON-LD reference to something defined on such a page stays unknown too.
- A companion that a page advertises but that cannot be loaded is reported. A timeout while a response body is read affects that request only, so one broken linked page does not discard the rest of the report.
- The JSON report records the crawl scope.

### Checking llms.txt, robots.txt and sitemaps of a deployed site

A live audit reads pages. Without `--discovery`, its `discovery` and `corpus` categories stay `unknown` unless a finding establishes an observed check. With `--discovery`, it also reads these files, anonymously: `robots.txt`, the corpus discovery text (`llms.txt` and `llms-full.txt`), the optional domain profile (the identity file at `/.well-known/domain-profile.json`) and manifest (`llms/manifest.json`), the advertised sitemaps, the files the manifest lists as uncompressed (encoding `identity`), and the companions that are available.

- **What it checks.** Token counts of the built-in counter, the bytes of the uncompressed files, and the normalized hashes of companions.
- **What it only discloses.** Counts of a custom tokenizer, the compressed bytes of `.gz` files as sent, files the build left out because the server builds them on request, and a limit that ran out. It never loads a tokenizer of the site.
- **Where it may go.** Requests for these files stay within the selected origin and base (`--discovery-base`, `/` by default). An advertised address with credentials, a query or a fragment is rejected. The requests share the crawl's redirect, timeout and 5 MiB response limits.
- **How much it reads.** Discovery is capped at 100 resources, 16 MiB of inspected text, and 60 seconds before its last request starts.
- **Optional files.** A missing domain profile or manifest is not an error.

These checks are live HTTP evidence, not a certification of the hosting provider.

<a id="optional-publishing-advice"></a>
<a id="content-optimization"></a>

## How do I get editorial advice?

Add `--heuristics`. It works for a build folder and for a deployed site, with every report format:

```bash
astro-aeo audit dist --heuristics
astro-aeo audit https://www.example.com/ --heuristics
```

The advice comes from fixed rules. It is not an AI rewrite and not a ranking model.

- Every piece of advice is a note (severity `info`) with a documentation link. It deducts nothing from a score and cannot fail a `--fail-on` gate, so it cannot fail CI.
- The rules are deterministic. Some recognize English and German phrases, the others work in any language.
- No passage of your articles is copied into a finding.
- Without the flag the audit is unchanged. The flag changes neither the audit the integration runs during a build nor `validate`.
- The review reminder for old articles compares dates with the day the audit runs, so the same content can gain it on a later day.

For example, a post with this in its body:

```html
<h2>How do I publish the site?</h2>
<h2>Results</h2>
<p>In our sample, 42% of the teams chose the static option.</p>
```

gets two notes (shortened to the new lines):

```text
markdown
  i [editorial-unanswered-question] Follow question headings with answer text, a list, or a table. (/blog/first-post/index.html)
  i [editorial-unsourced-number] Add a source link in the paragraph for numerical claims. A link signals a citation, not verified evidence. (/blog/first-post/index.html)
```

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

The thresholds are fixed. Prose paragraphs longer than 150 words receive a reminder to split them into focused sections. Code, quotations, lists, and tables are not measured as prose. For explicit how-to titles, use an ordered list or numbered step headings. For explicit comparisons, an accessible table can make differences easier to scan. An explicit FAQ should have question headings followed by answers. These title patterns recognize English and German, including regional tags such as `en-GB` and `de-DE`. Unknown or unsupported languages skip phrase detection; paragraph, question-punctuation, attribution, dates, and percentage-symbol checks remain language-neutral.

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

<a id="schema-matching-visible-content"></a>

## How do I check the fields Google documents?

Add `--schema-target google`:

```bash
astro-aeo audit dist --schema-target google --fail-on warning
```

`--schema-target schema` (the default) keeps the schema graph checks of every audit. `google` adds checks of the fields Google documents, on the final rendered JSON-LD. They are separate from the schema graph checks, and you opt in to them.

- A field Google requires produces a warning, with the usual score deduction and `--fail-on` behavior.
- A field Google recommends produces a note.
- The flag works for build folders and deployed sites, with all report formats. It changes neither the audit the integration runs during a build nor `validate`.

On the blog example, the `Article` of the post gets three notes (shortened to the new lines):

```text
structured-data
  i [google-schema-recommended] Article: author.url should identify the author with a URL or sameAs. See https://developers.google.com/search/docs/appearance/structured-data/article (/blog/first-post/index.html)
  i [google-schema-recommended] Article: dateModified is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/article (/blog/first-post/index.html)
  i [google-schema-recommended] Article: image is missing or has an unsupported value shape. See https://developers.google.com/search/docs/appearance/structured-data/article (/blog/first-post/index.html)
```

- **Valid schema.org is not Google support.** `FAQPage` and `TechArticle` output remains available, but neither receives a current Google profile here. Explicit `eligibility="google"` requests explain this at `info` severity; site-wide Google checks skip unsupported types. `Article` and `BlogPosting` receive documented recommendations, not universal required fields.
- **Neither is a promise.** Schema.org validity is not Google eligibility, and neither establishes indexing, search visibility, rich results, or AI citations.
- **Describe what visitors see.** Choose Schema.org types that describe what visitors actually see. Do not fabricate offers, reviews, prices, authors, credentials, or business details. Components accept typed inputs and safely serialize them, but cannot verify that claims match visible content.

See [Google profile scope](../../graph/schema/README.md#google-structured-data-profile-scope) for documentation references and limitations.

## When a JSON-LD property does not belong to its type

Every audit checks schema.org property domains (`schema.property-outside-domain`, a warning): a property on a JSON-LD node whose types do not define it, themselves or through a parent type, such as `brand` on a `SoftwareApplication`. The message names up to five types that declare the property.

- **What it reads.** Every JSON-LD script of the rendered page, the integration's managed graph included. It checks each node with an `@type`, at any depth, when the `@context` in force makes schema.org the vocabulary: `https://schema.org` or `http://schema.org`, with or without a trailing slash, as the context, as `@vocab` or as an entry of a context array.
- **Nested contexts.** As in JSON-LD, a nested `@context` extends the one in force (its terms and any `@vocab` it sets apply below it) and `null` resets it. Any other remote context, or an `@import`, takes what it covers out of the check, since the audit cannot see the terms it defines.
- **What it skips.** Nodes with a type the vocabulary does not know, keys that start with `@` or contain `:`, terms a context in force defines, the property a Role node qualifies, and `-input` and `-output` constraints on an Action whose base property the Action or the node holding it defines (`query-input` on a `SearchAction`, `mathExpression-input` on a `SolveMathAction` under a `MathSolver`).
- **Several types.** With several types, one defining type is enough.
- **The vocabulary.** It is generated from the installed `schema-dts`, so it matches what the typed builders accept, pending schema.org terms included.
- **Not during a build.** The build's `validation.onBuild: 'recommended'` does not run this check: its page model carries no `@context`.

## Which build folder does the audit read?

Without a target, `audit` reads the folder the last build of the project it runs in recorded, else `dist`. [The build folder](../cli/README.md#the-build-folder) explains how that folder is found. The record is the build's ownership ledger (the private file `.astro/aeo-cache/ownership-v1.json`), and the audit uses it for more than the folder:

- **Build evidence.** When the ledger names the folder being audited, whether you passed that folder or not, the build evidence is read from the project the audit runs in and not from the folder's parent. So a nested build folder, such as `dist/client`, still has its diagnostics and ownership checked.
- **Base path.** That folder is audited with the base path of the build, unless `--base` names another.
- **Spelling.** Another spelling of that folder (`DIST` on a case-insensitive file system) counts as it. A link to it does not, and is refused like any linked build folder.
- **Encoded base.** A corpus manifest that writes the same base encoded (`/caf%C3%A9` for `/café`, as a config may spell it) is not reported as a base mismatch. `validate` still compares the two spellings exactly.
- **Links.** An offline audit refuses a build folder reached through a symbolic link, including a linked parent.
- **Links quoted in code.** A page may quote a link inside a fenced code block or a code span, such as a sample `llms.txt`, and `llms-full.txt` carries that text. The audit reads it as text and does not report its target as missing (`missing-md`, `corpus-link-missing`). `validate` still follows every link, in code or not.

<a id="loopback-development-builds"></a>

## How do I audit a build made for localhost?

Add `--allow-loopback`.

A build made with `site: 'http://localhost:4322'` puts that origin into every JSON-LD URL and ID, and the schema graph validator rejects loopback hosts, so the audit reports an error for each of them and exits `1`:

```text
structured-data
  x [schema.invalid-validation-url] Document canonical is invalid or unsafe (/blog/first-post/index.html:1:502)
  x [schema.unsafe-url] Schema URL is invalid or unsafe (/blog/first-post/index.html:1:502)

astro-aeo audit: 2 error(s), 6 warning(s), 0 note(s) across 2 page(s) in dist
```

With `npx astro-aeo audit --allow-loopback`, the same build passes:

```text
structured-data
  i [audit-loopback-site-allowed] The site http://localhost:4322 is a loopback development build: --allow-loopback replaced 2 page-scan finding(s) caused only by that origin (1 schema.invalid-validation-url, 1 schema.unsafe-url). Build diagnostics are not replaced. (http://localhost:4322)

astro-aeo audit: 0 error(s), 6 warning(s), 1 note(s) across 2 page(s) in dist
```

(Both shortened. The six warnings stay: two are about metadata, and four are build diagnostics, which the flag never replaces.)

- **When it applies.** Only when the audited site origin is a loopback origin. The audit takes that origin from the build metadata (`llms/manifest.json`, else the domain profile) or from the URL target. A build folder with neither file has no known origin, so the flag changes nothing there.
- **What it leaves out.** Each finding of `schema.invalid-validation-url`, `schema.unsafe-url`, `schema.invalid-id`, `schema.invalid-reference` and `schema.relative-url-base-missing` whose only defect is that origin. The offending value is checked again with the origin's host swapped for a public one, and the finding is left out only if the value then passes.
- **What you see instead.** One info finding, `audit-loopback-site-allowed`, says how many findings it replaced. It deducts nothing, and the replaced findings count nowhere.
- **What keeps its error.** A loopback URL on another origin, a value with a second defect (credentials, an unsafe scheme) and every finding read from the build diagnostics manifest (which carries no URL).
- **Everywhere else.** On a site that is not loopback the flag changes nothing, and without it the output is unchanged.
- **In the GitHub Action.** Pass the flag through the `args` input.

<a id="sarif-paths"></a>

## How do I make GitHub code scanning find the files?

Pass `--sarif-root` with the build folder's path from the repository root:

```bash
# Run in site/, a project that builds to site/dist
npx astro-aeo audit dist --format sarif --output aeo.sarif --sarif-root site/dist
```

GitHub code scanning reads a result's `artifactLocation.uri` as a path from the repository root and matches it against the files committed to the repository; it does not look up `uriBaseId`. Without `--sarif-root`, a SARIF `uri` is relative to the audited build folder, with the base `AUDITROOT` left undefined, so in code scanning `blog/index.html` points to a file that does not exist in the repository:

```json
"artifactLocation": { "uri": "blog/first-post/index.html", "uriBaseId": "AUDITROOT" }
```

With `--sarif-root`, every `uri` starts at the repository root, under the base `%SRCROOT%`, which the run declares in `originalUriBaseIds` (described, without an absolute location):

```json
"artifactLocation": { "uri": "site/dist/blog/first-post/index.html", "uriBaseId": "%SRCROOT%" }
```

(Both lines are cut from real reports and reflowed.)

- A file of the build output gets the build folder's path: `site/dist/blog/index.html`.
- A source file named by a build diagnostic (read from `.astro/aeo-cache` beside the build folder) is relative to the project, the build folder's parent: `site/src/catalog.mjs`. With `--sarif-root .` that parent lies outside the repository, so such a finding gets no location and keeps its path in the result's `properties.file`.
- Separators are `/`, a trailing `/` is ignored, and `#`, `?` and spaces are percent-encoded. An absolute path, a drive, a URL or a `..` segment is a usage error (exit `2`), and so is the option with a URL target or with a format other than `sarif` or `github` (unless `--github-output` is given).
- GitHub annotations (`--format github` and `--github-output`) read their `file` from the repository root too, so the option writes the same paths there: `file=site/dist/blog/index.html` and `file=site/src/catalog.mjs`. A source file outside the repository gets no `file`, and its path is added to the message. Without the option, annotations keep their build-relative paths.

The limit: code scanning can only show a file that is in the commit. Build output is usually git-ignored, so a finding in `dist/` still names a path the repository does not have; the option makes that path correct, not present. Findings on committed files (a source file from a build diagnostic, or build output you commit) resolve to the real file. GitHub's documentation does not say how it shows an alert whose file is missing. The [GitHub Action](#github-action) passes `--sarif-root` for you, so with `astro-aeo` 2.3.0 or later its annotations name the same paths as its SARIF report.

## Good to know

- **External links are not followed.** An offline audit never fetches an external link.
- **Absolute links need a known origin.** An offline audit resolves absolute and protocol-relative internal links, hreflang included, when it knows the site's origin from the generated `llms/manifest.json` or, as a fallback, from `.well-known/domain-profile.json`. Without either, relative links are still checked, but absolute URLs are skipped: a canonical link alone does not establish the deployment's origin.
- **Companion paths.** Markdown quality checks use the generated companion paths (`/guide.md` for `/guide/index.html`).
- **JSON-LD across pages.** A reference from one page to an entity defined on another is resolved against the definitions on all observed pages.
- **Duplicate content.** Exact duplicate visible main content is warned only for substantial, indexable pages within the same locale and version, excluding shared chrome and shared-canonical aliases. Source bodies are not included in duplicate findings.

<!-- generated:numbers -->

## Numbers and proof

- **Rules:** 271 rules in 8 categories: 143 errors, 107 warnings and 21 notes. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Where a rule is raised:** 132 by the build, 159 by the audit of a build folder and 71 by the audit of a deployed site. A rule can be raised in more than one place.
- **Report formats:** 7 (`terminal`, `json`, `sarif`, `html`, `markdown`, `github` and `junit`), all from one audit.
- **GitHub Action:** 6 inputs and 2 outputs.
- **Performance:** a release fails if auditing a generated site of 10,000 pages takes more than 30 seconds or more than 512 MiB of memory.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
- `auditDist` learns the site's origin from the build (`llms/manifest.json`, else
  `.well-known/domain-profile.json`). An explicit `auditDist(distDir, { siteUrl })` option takes
  precedence, for internal callers.
- Audit HTML gets its Content-Security-Policy from `src/commands/cli/csp.js`, with exact hashes and
  `script-src 'none'`.
- `validate.js`, `ValidateResult` and `cli/validate-report.js` are frozen, output included. New
  checks go to `audit`. Standalone validation never imports a configured custom tokenizer.
- Where the audit must differ from `validate` inside a shared check, it passes an option that
  `validate` never sets: `skipCodeLinks` makes `validate-corpus.js` leave a link quoted in code
  unfollowed (`maskMarkdownCode` of `regions.js` finds the code). The set of referenced companions,
  which decides `orphan-md`, is the same either way.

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
