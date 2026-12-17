# Changelog

All notable changes to this project are documented here. This project follows [Semantic Versioning](https://semver.org/).

## 2.5.1

### Patch Changes

- Split the copyable Quick start prompt into two lines and use the canonical setup prompt URL throughout the documentation.

  Benchmark regression explanation: The 2.3.0 baseline still shows the package size increase
  documented in 2.5.0, primarily from the expanded feature READMEs shipped for offline reference.
  This patch slightly reduces both package sizes compared with 2.5.0, and both remain below the
  absolute release ceilings.

## 2.5.0

### Minor Changes

- aa42e63: RAG records now also split an HTML table that alone exceeds `corpus.rag.maxTokens`, as they split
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

### Patch Changes

- a544f9d: `astro-aeo audit` no longer reports a link that a page only quotes in code as a missing file. A
  page that shows a sample `llms.txt` in a fenced code block, or a link in a code span, puts that
  text into `llms-full.txt`, and the audit followed it as a real link: `missing-md` or
  `corpus-link-missing` for a file the site never meant to have. The audit now follows only targets
  that a link outside code names. `astro-aeo validate` is unchanged and still follows every link.
- a1c32e7: The README is a new front page: a header image, a quick start that is one prompt for an AI coding
  assistant, pictures of what a build contains and of a page before and after, features grouped by
  what they do, a documentation table grouped by task, and a short FAQ. It says plainly that making a
  site ready for AI search is the first step, as on-site work is for SEO. Apart from the GitHub
  Action workflow and the 2.0 migration notes it holds no code any more: every other snippet moved to
  the page of its feature, and each of those pages (`src/<area>/<feature>/README.md`, shipped in the
  package) now opens the same way, with the smallest example and its real output, how to check it
  works and an options table. The GitHub Action example, also on the audit page
  (`src/commands/audit/README.md`), pins `actions/checkout` v7.0.1 by commit SHA (was `@v4`). No
  behavior changes.
- 858d15e: The README no longer says that a Markdown copy is "roughly 20 to 30 percent smaller in tokens"
  than its HTML, a figure nothing in the repository measured. It now quotes a measurement: the
  static example projects are built and their pages compared as HTML and as Markdown, in bytes and
  in tokens counted with the package's approximate counter (`pnpm run measure:examples`, in the
  repository). The front page shows the range over those sites with the date and version of the
  measurement, and each example's README shows its own figures. The full release gate fails when an
  example's build no longer matches what its README quotes. No behavior changes.
- 19ffa6e: The README and every feature page (`src/<area>/<feature>/README.md`, shipped in the package) now
  back their claims with numbers: the front page ends each section with a line "In numbers", and
  each feature page has a section "Numbers and proof" with its options, its audit rules, the standard
  it follows and the limits a release must pass. A generator reads every number from the code (the
  rule registry, the configuration shape, the CLI, `action.yml`, the benchmark ceilings), and a test
  fails when a README is out of date, so none is typed by hand. The GitHub Action example on the
  front page and on the audit page comes from the same generator and always names the current
  version. No behavior changes.

  Benchmark regression explanation: The npm tarball is about 11% larger packed and 10% larger
  unpacked than the 2.3.0 baseline, primarily because it ships expanded feature READMEs. We keep
  the examples and troubleshooting guidance available to installed-package users; the tarball
  remains under the 1 MB packed and 3 MB unpacked release ceilings.

- a327041: Starlight: a page that falls back to its rendered content (`authored-source-fallback`, for example
  MDX that renders a component or an expression) now gets the same frame in its companion as a page
  whose source is converted. The page title comes first as the top-level heading, and the
  Previous, Next, edit and source links follow the content as `links` configures them. Before,
  such a companion started with the first paragraph, so the audit raised `markdown-no-h1` for it,
  and it had no footer. Rendered content that already has a top-level heading keeps its own,
  once. Companions, `llms-full.txt`, chunk files and RAG records change for these pages only.
  A converted page now follows the same rule: when its Markdown body has its own `# ` heading
  outside code fences, the title is no longer added above it, so the companion has one top-level
  heading, not two.

  Companions extracted from rendered HTML drop a heading's permalink: a link whose fragment names
  the heading it sits in or beside. Starlight puts such a link after every heading, and its hidden
  label came through as a line like `[Section titled “Current integrations”](#current-integrations)`
  (`[Abschnitt betitelt „…“](#…)` in German) under each heading. The same applies to a `#` or `¶`
  link inside a heading from other tools. An inline permalink with letters or numbers of its own,
  not counting hidden icons or screen-reader labels, stays a link. Links to other fragments stay
  too. This changes the companions of every site whose headings carry such links; the extraction
  cache is recomputed.

  The audit README now says which pages `editorial-missing-attribution` (an `audit --heuristics`
  note) treats as articles. Every Starlight page counts, because Starlight sets `og:type` to
  `article` and the plugin adds a `TechArticle`, and `metadata: { fillMissing: true, defaults: {
  author } }` satisfies the rule for the whole site. It used to say that generic pages are not
  treated as articles.

## 2.4.0

### Minor Changes

- Finding the build folder:

  - `doctor`, `audit`, `report inspect`, `report rag`, `report graph` and `indexnow prepare` find the build folder when none is given. They read the folder the last build's ownership ledger names, out of `dist`, `dist/client` (the static half of a server build) and `.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build), each also with the base path appended, and fall back to `dist`. A folder given on the command line, such as `--dist`, still wins. Before, they always read `dist`, so on a server build or a Cloudflare 15 build `audit` stopped with "build directory not found: dist" or audited both halves of a server build together, `doctor` reported the build evidence as `conflicting`, `report inspect` warned "Ownership and selected build output digest mismatch." and `report rag` failed, until the right folder was named.
  - `audit` reads the build evidence from the project it runs in whenever that project's ledger names the audited folder, given or not. Before, it looked in the folder's parent, so an audit of `dist/client` or of a Cloudflare 15 assets folder reported "Private build evidence is unavailable." and skipped the build's diagnostics and ownership checks. Such an audit can now report build findings and a `build` score.
  - `audit` also takes that build's base path when `--base` is not given, so a build under a `base` such as `/docs/` is audited with it. Before, it was audited as if at the root unless `--base` was passed. The folder counts as the recorded one however the command line spells it, such as `DIST` on a case-insensitive file system, but a link to it is refused like any linked build folder. A corpus manifest that writes the same base encoded (`/caf%C3%A9` for `/café`) is not reported as a base mismatch.
  - The recorded base path is read decoded, so a Cloudflare 15 build under a base such as `/café/` is found. A base with a malformed escape, or with an empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL, is never appended, and a folder that is missing (deleted since the build) or has a link at or below the project is never used, so a ledger cannot lead these commands outside the project or to a folder that is gone; they read `dist` instead.
  - `validate` keeps `./dist` as its default.

- The GitHub Action's `target` input defaults to empty: the action audits the folder the last build recorded, as `astro-aeo audit` does without a target, so a server build or an `@astrojs/cloudflare` 15 build needs no `target`. Before, it audited `dist`. It still audits `dist` when no build is recorded, when the recorded folder cannot be used (deleted since the build, for one), or with an `astro-aeo` older than 2.4.0 installed.

- Cloudflare adapter 15:

  - `doctor` and `fix` recognize a project with a `cloudflare.config.ts`, the file that replaces the Wrangler configuration from `@astrojs/cloudflare` 15 on, as a Cloudflare project. They read or edit `public/_headers` for it, as they do for a Wrangler project. Before, such a project counted as having no provider configuration.
  - Astro-AEO's build output needs no change: its companions, `llms.txt` and the other artifacts already land in `.cloudflare/output/v1/workers/default/assets`, the folder Cloudflare 15 deploys.

### Patch Changes

- The GitHub Action is now named Astro-AEO, ready for its GitHub Marketplace listing, and the README's action example uses `@2.4.0`.
- `@astrojs/sitemap` is required at `^3.7.8` (was `^3.7.6`).

## 2.3.0

Benchmark regression explanation: against 2.2.0 the package tarball grows by about 59 kB packed
(600,148 to 659,125 bytes, 9.8 percent) and 196 kB unpacked (2,209,673 to 2,405,240 bytes, 8.9
percent), with seven more files. About 21 kB packed is the schema.org vocabulary table of the new
property-domain audit rule, which only the audit loads, so it never enters a server or edge build.
The rest is the code of the features and fixes listed below (typed multi-type entities, RAG block
splitting, locale and path section rules, the IndexNow JSON output) and the README updates that
ship. The growth is accepted for what it carries.

### Minor Changes

- Structured data:

  - `FaqJsonLd` and `HowToJsonLd` accept an optional `inLanguage` prop. It is emitted only when set, so existing output is unchanged.
  - New `createThing(type, input)` in `astro-aeo/schema` builds an entity of any Schema.org type, and in TypeScript it checks each property against that type, which `createEntity` never does.
  - `createThing` now accepts a list of two or more types, such as `createThing(['SoftwareApplication', 'Product'], input)`. The components that write one entity (ProductJsonLd, SoftwareApplicationJsonLd, ReviewJsonLd, DatasetJsonLd, ServiceJsonLd, LocalBusinessJsonLd, OrganizationJsonLd, ArticleJsonLd) take a new `additionalTypes` prop that writes further types after their own. A type name that is blank, repeated or has whitespace around it throws a `TypeError`. With `eligibility="google"` and in `astro-aeo audit --schema-target google`, every type of a node that has a Google profile is now checked, so JSON-LD with a hand-written type list such as `["SoftwareApplication", "Product"]` may get new findings for its second type, and these can fail a CI that runs `--fail-on warning`.
  - `astro check` now checks the props of every component in `astro-aeo/components`. A site that passes a misspelled or wrongly typed prop gets an `astro check` error after upgrading; builds and output are unchanged. An inline literal `additionalTypes` list such as `['Product']` now also lets `entity` take that type's properties.

- RAG and corpus:

  - A RAG file with no record is no longer published as an empty file, whether no page in its scope is eligible or a `rag:record` hook dropped every record. The build reports one info diagnostic, `rag-no-eligible-pages`, listing the skipped paths, and request time answers 404 for them.
  - Chunk planning with the built-in counter is about 25 times faster on large corpora, with identical output. Intermediate chunk candidates are no longer written to the processing cache.
  - With `corpus.manifest` on, a site where no page is eligible for the corpus (every page noindex, opted out with no-llms or no-llms-full, or excluded) no longer fails the build: no manifest is written, one `corpus-manifest-no-eligible-pages` info is reported, and the manifest path answers 404. Indexable pages that the configuration leaves without a canonical artifact still fail with `corpus-manifest-canonical-missing`.
  - RAG records now split a table, list or code fence that alone exceeds `corpus.rag.maxTokens`: tables between rows with the header repeated, lists between top-level items with their numbers kept, and fences between lines with the opening and closing fence lines repeated. Each piece is its own record, and every piece after the first starts with the line `(continued)`. Only pages with such a block get different records (that block's text and hashes, and the ordinals and IDs of the chunks after it); every other page keeps its records byte for byte. Prose stays whole, and so does a block whose attached headings alone would push its first or last piece over the budget. `rag-chunk-over-budget` now flags only what is kept whole, and the `astro-aeo report` warning reads "Oversized Markdown units that could not be split were retained whole." The processing cache stage moves to `rag-records-v2`, so records cached by 2.2.0 are recomputed.
  - An `llms.txt` section rule can now match pages by locale, by path, or both, without a function: `{ title: 'English', match: { locale: 'en' } }`, or `{ locale: 'fr', path: '/blog/**' }` for the French blog. Each key also takes a list. Until now, grouping by locale needed a predicate such as `(page) => page.locale === 'en'`, which cannot reach the server build: every build warned about it, and `astro dev` and request-time `llms.txt` put those pages in the default section instead. The new form works the same in `astro build`, in `astro dev` and at request time, and needs no warning. A match object with an unknown key, no key, or an empty value fails the configuration with its path, such as `corpus.index.sections[0].match`.

- Audit:

  - `astro-aeo audit --allow-loopback` accepts a development build whose site is a loopback origin such as `http://localhost:4322`. Schema findings caused only by that origin are replaced by one info note, so the audit can pass; other defects still fail, including an identical finding from another origin on the same page.
  - Terminal and Markdown audit reports show the first five findings of each rule and severity and one line counting the rest by severity; `--format json` still lists every finding.
  - The audit warns when a JSON-LD node uses a property its schema.org type does not define, such as `brand` on `SoftwareApplication`, and names types that do. It reads an array `@context` and a nested `@context` as JSON-LD does, and skips what a remote context it cannot read covers. The new warning lowers audit scores and can fail a CI that runs `--fail-on warning`.

- IndexNow:

  - `astro-aeo indexnow prepare` warns when an origin's pages are all queued again because the previous release's acknowledgments were not carried over, and the IndexNow README explains how to carry them in CI with a cache.
  - `astro-aeo indexnow submit` accepts `--json` (one versioned object) and `--summary-output <file>` (a Markdown summary for CI step summaries, also written when the run stops with an error and exits 2, so a step that continues on error still shows why). `--summary-output` refuses a path that reaches the queue, its journal or `.astro/aeo-cache/indexnow/`, also through a linked folder. Exit codes and the default output are unchanged.

- Doctor and documentation:

  - `astro-aeo doctor` now checks the Markdown content type in `public/_headers` when no provider file is in the project, and accepts `--provider <name>` to name the host. A hand-written `_headers` rule for `/*.md` that already sets `text/markdown; charset=utf-8` now counts as correct: `doctor` reports it as serving Markdown and `fix` reports nothing to change. With an absolute `--public-dir`, `doctor` now reads the same file as `fix`, and a `--public-dir` other than `public` is repeated in the `fix` command its hint suggests.
  - The `AeoHead` README no longer calls `author` a 1.x alias: the prop was removed in 2.0, and a leftover value is ignored with the `aeo-head-author-removed` warning.
  - The JSON-LD components README states that the components ship no CSS, so the position of the `astro-aeo/components` import adds no stylesheet to a page.

- Stricter or more lenient configuration:

  - Any configuration section set to `null` now means that section's defaults, exactly like leaving it out, and logs no warning. Sixteen sections, such as `cache`, `analytics`, `i18n`, `corpus.rag`, `discovery.robots` and `discovery.indexNow`, used to stop the build with "must be an object" or a field error instead, which made a pattern like `cache: production ? { enabled: true } : null` fail. A single option (not a section) set to `null` is checked as before.
  - A `discovery.sitemap.options` that is not a plain object, such as `options: 42`, now logs a configuration warning and is ignored, so `@astrojs/sitemap` gets its defaults. It used to be forwarded as it was, and `@astrojs/sitemap` then failed the build.
  - A `discovery.sitemap.alias.outputFilename` that contains `?`, `#`, `%` or a control character, such as `sitemap?.xml`, now logs the configuration warning that the sitemap alias will not be written, and the build no longer writes it. Such a file could not be requested under its own name (`/sitemap?.xml` asks for `/sitemap` with a query), so the alias silently did not work.

- The project README is at the repository root again (it was in `docs/`), so the GitHub Action can be listed on the GitHub Marketplace, which requires a README there. The README inside the package is unchanged.

### Patch Changes

- Bug fixes:

  - `astro-aeo audit` now reads code inside a block quote in a Markdown companion: a fenced block in a quote (backticks or tildes, closed by a longer run, or left open until the quote ends, also after a `>` followed by a tab) no longer causes a false `markdown-html-residue` warning for the example markup it shows. The check also no longer misses real layout HTML in two cases: a backtick on each side of an HTML block line (such as `<div class="layout">` right after a paragraph line), and two escaped backticks (`` \` ``, which Turndown writes for a literal backtick) around inline markup. Hand-written or third-party companions notice this; only the audit's findings change, not the build output.
  - `astro-aeo audit` no longer counts the numbers of an ordered list (`1.`, `2)`) as words of a Markdown companion, so ordered and bullet lists count alike. A companion holding only a numbered list item with a code block is now reported as `markdown-empty`, as its bullet version already was, and the word count in a `markdown-thin` warning drops by one for each numbered item. A number in a sentence, such as "version 2.", still counts.
  - `astro-aeo audit --github-output` (and `--format github`) now takes `--sarif-root` too, and with it names each annotation's file from the repository root, exactly as the SARIF report does: for a project in `site/` building to `dist`, a build file is annotated as `site/dist/about/index.html` and a build diagnostic's source file as `site/src/catalog.mjs`, where they used to be `about/index.html` and `src/catalog.mjs`, which GitHub could not attach to a file. The GitHub Action already passes both options, so its pull request annotations for a project in a subfolder now point at the right files. Without `--sarif-root` the annotations are unchanged, and an empty `--github-output ""` with `--sarif-root` is a usage error unless `--format sarif` or `github` is given.
  - `schema: null` and `validation: null` now mean the defaults of those sections, as the configuration reference says, instead of stopping the build with a raw `TypeError` (`Cannot read properties of null`).
  - The `$id` of the published audit report schema (`astro-aeo/audit-report.schema.json`) and analytics event schema (`astro-aeo/analytics-event.schema.json`) now points at the schema's address in the repository (`https://raw.githubusercontent.com/ZAAI-com/Astro-AEO/main/astro-aeo/schema/...`). It named a path that no longer exists since 2.1.0 moved the package into the `astro-aeo/` folder, so an editor or validator that fetched the schema by its `$id` got a 404. A validator that looks these schemas up by their old `$id` needs the new one.
  - The published configuration schema (`astro-aeo/schema.json`), RAG record schema (`astro-aeo/rag-record.schema.json`) and RAG report schema (`astro-aeo/rag-report.schema.json`) now accept a URL port written with leading zeros, such as `https://example.com:00080/`, as the URL parser and the configuration itself do. A validator that used these schemas alone rejected a zero-padded port of five or more digits.
  - Four statements in the feature READMEs shipped in the package are now accurate: `astro-aeo indexnow prepare --source config` filters origins by the current configuration only when the loaded Astro config has a usable `site` (otherwise it keeps the cached eligibility); the diagnostics manifest's refusal of a symlinked `.astro` or `aeo-cache` folder is a check at the time of the write, not a guarantee against a process that swaps the folder at the same moment; the Markdown alternate link is added only to pages with HTML that has a `<head>`; and only a bad sitemap alias `outputFilename` gets the configuration warning, while a bad `sourceFilename` is reported by the build. Behavior is unchanged.
  - The analytics README no longer says that the OpenTelemetry sink's OTLP endpoint receives contiguous delta points. The intervals are contiguous when generated, but events are posted concurrently, so points with the same attributes can arrive out of order, and a failed post leaves a gap. The README now says so, notes that a collector that needs ordered delta points can drop a late one, and points to a meter-backed sink for ordered, batched export. Behavior is unchanged.
  - A plugin diagnostic whose `severity` is a getter that returns a different value on each read could pass validation as `warning` and then be recorded with an invalid severity, so the diagnostic was later dropped without a word. Each diagnostic's `code`, `message` and `severity` are now read once, and the diagnostic keeps the value that was checked. Only plugins that return such changing objects notice.
  - The GitHub Action now removes a file already at `sarif-file` before it runs the audit. Before, when the audit failed before writing its report (a configuration error, or `npx` failing to start it), a report left from an earlier run (committed, cached, on a self-hosted runner's workspace, or from a second run of the action in one job) was uploaded to code scanning as if it were new. Now only a report written by this run is uploaded; the job still fails with the audit's exit status. A `sarif-file` that is a symbolic link or holds a line break, or an old report that cannot be removed, stops the step with exit code 2 before the audit, so nothing stale is uploaded and the path cannot add a step output.
  - `site.defaultLocale: null` now resolves exactly like an omitted key: the resolved configuration holds `undefined`, as its type says, instead of `null`. Generated output was already the same either way; only code that reads the resolved configuration, such as a plugin, notices.
  - A sitemap alias `outputFilename` with a space or a non-ASCII character, such as `site map.xml` or `plan-du-site-é.xml`, is now recognized in the percent-encoded spelling a URL carries (`/site%20map.xml`), as it already was in its plain spelling. A catalog page that names that path in URL spelling is now excluded at build time with the warning `catalog-owned-artifact-excluded`, as request-time corpora already excluded it, and a `discovery.robots.sitemapPath` written as `/site%20map.xml` now gets its `Sitemap:` line in `robots.txt` instead of losing it. Names without such characters, like the default `sitemap.xml`, behave as before.
  - `astro-aeo audit` now reads a Markdown companion line that holds only one complete HTML tag, such as `<custom-el>` or `</span>`, as the start of an HTML block, as CommonMark does (where no paragraph is open), up to the next blank line. Backticks and fence lines inside that block are no longer taken for code, so layout HTML after them is now reported by `markdown-html-residue` instead of being skipped, and backticks no longer pair across such a block.

## 2.2.0

Benchmark regression explanation: the release benchmark still compares against the published 1.6.0
baseline, so it reports again the growth that 2.0.0 and 2.1.0 explained: the Cloudflare build output
(`linkedom` 0.18.15's prebuilt worker) and the package tarball (code added in 2.0.0 and 2.0.1, and
the feature READMEs that ship since 2.1.0). Against 2.1.0 this release adds about 12 kB packed and
38 kB unpacked to the tarball (600 kB and 2.2 MB, one more file) and about 2.5 kB raw and 0.8 kB
gzip to Astro-AEO's share of the Cloudflare bundle: the fixes and checks listed below. Every absolute
ceiling still holds.

### Minor Changes

- SARIF paths for code scanning:

  - `astro-aeo audit --format sarif` takes a new `--sarif-root <path>` option: the build directory's path from the repository root. With it, every SARIF file location starts at the repository root, which is how GitHub code scanning reads it: a built file as `site/dist/blog/index.html`, and a source file named by a build diagnostic as `site/src/catalog.mjs`, relative to the project that holds the build directory. Without the option the SARIF report is unchanged. Code scanning can only show files that are in the commit, so findings in git-ignored build output name the right path but still have no file to open.
  - The GitHub Action passes `--sarif-root` for you when `target` is a folder inside the repository and the project's `astro-aeo` is 2.2.0 or later, so its code scanning alerts name files from the repository root (`site/dist/blog/index.html` for `working-directory: site` and `target: dist`). With an older `astro-aeo` or a URL target the report is as before. An absolute `sarif-file` no longer skips the upload without a message: the report is uploaded whenever it was written.

- Stricter checks and warnings:

  - A plugin artifact claimed with a runtime module (`runtime: true`) whose `artifact:generate` or `artifact:validate` hook returns a content type the request handler refuses (no `/`, longer than 200 characters, or a control character, such as `contentType: 'text'`) is now reported at build time as the error `plugin-artifact-missing` (which fails the build under the default `validation.onBuild`), instead of building without a word and then answering every request for that path with a 500.
  - `astro-aeo indexnow prepare --source config` now limits the origins it handles to the ones the loaded configuration may notify, as the build does: an origin whose override was removed since the build, or any origin but the primary one in `public` mode, is no longer fetched for its state file (with a warning when that failed) or given an empty queue entry.
  - A `discovery.sitemap.alias.outputFilename` that is not a bare filename, such as `maps/sitemap.xml`, now logs a configuration warning that the sitemap alias will not be written (the build refuses such a name). Its path is no longer treated as an Astro-AEO artifact, so a project or catalog page at that path is no longer excluded.
  - With the schema corpus enabled, a `schema.corpus.graphPath` or `mapPath` ending in `.gz` now logs a configuration warning: the file written there is plain JSON-LD or XML, not gzip, and Astro-AEO does not serve a `.gz` path at request time. Such a path still builds as before.
  - When every page an audit reached is `noindex` but the inventory is incomplete (any live audit, whose crawl is capped, or an offline audit without complete build evidence), the `metadata` category is now `unknown` ("No indexable page was observed in this inventory.") instead of `not-applicable`, as the structured-data, internationalization and links categories already were. This changes that one applicability value in the audit's JSON report; the score is unchanged, because neither value is scored.
  - In Starlight companions, the previous and next page links now percent-encode `(` and `)`, so a hand-written sidebar or `prev`/`next` link with an unbalanced parenthesis, such as `/a)b/`, no longer breaks the Markdown link, and a hand-written link that is already percent-encoded (such as `/caf%C3%A9/`) keeps its escapes instead of having `%` turned into `%25`. Companion bytes change only for hand-written links that contain parentheses or percent escapes; links Starlight generates from page slugs are unchanged.

### Patch Changes

- Analytics sinks:

  - The OpenTelemetry sink's OTLP endpoint now receives delta points with a real time interval. Each point starts where the previous point with the same attributes ended (the first one when the server started), instead of a zero-length interval that the OpenTelemetry data model reads as a reset. Two requests in the same millisecond now produce distinct points one nanosecond apart, so a collector no longer sees them as duplicates.
  - A webhook or OpenTelemetry `headers` entry named `content-type` (any letter case) is now skipped when the sink resolves header secrets, and the configuration logs a warning that it is ignored. The sink always sends its own content type, so the header was never used, but when its environment variable was unset every event logged "analytics delivery failed".
  - On macOS and Linux, a `jsonl` path with a backslash in a folder name, such as `logs\archive/events.jsonl`, now writes to the folder named `logs\archive`. The sink used to create `logs/archive/` instead and then fail every delivery.
  - The analytics README now says that the `jsonl` sink's symlink refusal is best effort: a folder on the path swapped for a symlink while an event is being written can still be followed, which needs write access to the project directory while the server runs. Behavior is unchanged.

- Bug fixes:

  - A code block whose `<pre>` starts with an HTML comment, such as the hydration markers Svelte and Vue render (`<!--[-->`), now becomes a fenced code block with its language and line breaks in the `.md` companion and the corpora, instead of one line of inline code.
  - A runtime plugin whose hook returns an object with a throwing getter or a Proxy is now isolated with `plugin-invalid-diagnostics` or `plugin-invalid-result`, as the build already did, instead of failing the request with a 500 on `.md` companions and the corpora. At build time, a diagnostics list that throws when read is now reported as `plugin-invalid-diagnostics` instead of `plugin-invalid-result`.
  - `astro-aeo report changes --fail-on changed` (or `any`) no longer fails because the private RAG hash changed when the baseline or the current inventory is incomplete. The report still shows `ragChanged`.
  - The audit no longer warns about `markdown-html-residue` for HTML inside Markdown code: fences indented up to three spaces or inside list items (how code blocks in lists are written), unclosed fences, fences containing a line like ` ```js `, code spans of two or more backticks and code spans that continue on the next line. The finding and its location now always agree, and the word counts and the `markdown-raw-html` check skip the same code.
  - Audit reports and exports now remove credentials from URLs of any scheme in messages and evidence, such as `ftp://user:secret@host/`, not only from `http://` and `https://` URLs.
  - In the audit's Markdown format, also used for the GitHub Action's job summary, `~` and `&` in messages are now escaped, so `~~x~~` no longer renders struck through and `&amp;` no longer renders as `&`. In SARIF, a file name containing `#` or `?` is now percent-encoded in the artifact URI, so it is no longer read as a fragment or query.
  - A configuration section set to something other than an object, such as `corpus: { runtime: 'unlimited' }`, now logs a warning that names the option and says its defaults apply, instead of silently using the defaults. This covers `corpus.runtime`, `corpus.urlMap`, `corpus.index`, `corpus.full`, `discovery.sitemap`, `discovery.sitemap.alias`, `site.profile`, `pages`, `markdown`, `markdown.extraction`, `schema`, `schema.corpus`, `metadata`, `validation`, `artifacts` and the top-level `corpus`, `site` and `discovery`. `corpus.runtime.maxPages` now rejects numbers above `Number.MAX_SAFE_INTEGER`, like the other numeric options.
  - A `URL` given as `corpus.tokenizer.module` no longer makes the build warn that a function option is skipped at request time. The tokenizer already worked at request time; only the warning was wrong.
  - A page catalog whose `module` is a `file:` URL with spaces around it that names no local path (such as `file://server/share/catalog.ts` on Linux or macOS) is now read like the same URL without the spaces: an uncompiled `.ts` catalog gets the unsupported-format warning instead of a load failure.
  - The private build diagnostics manifest (`.astro/aeo-cache/diagnostics-v1.json`) keeps only the documented extraction diagnostics fields of a page. Other keys a page catalog or a plugin put in a page's `extraction` object are no longer copied into it.
  - Two different strings that English collation treats as equal (for example the composed and decomposed forms of `café`) now always sort in the same order, so the schema graph, the schema map and the build's ownership records no longer depend on the order their inputs arrived in for such names.
  - The list of `public/` files embedded in server builds is now sorted, so the server bundle bytes no longer depend on the order the build machine's filesystem lists directories in.
  - The Vercel edge handler now releases the body of a manifest response that is not OK before it tries again on the next request, as the Cloudflare and Netlify handlers already did.
  - The edge README now says correctly what happens on Vercel when a stale edge manifest lists a companion that is gone: the handler checks the companion first and falls back to the HTML, rather than the platform answering `404`.
  - The Markdown companions reference shipped in the package no longer says every page links to its companion when `markdown.alternateLink` is `'never'`, and says exactly what companions share with the full corpora and chunks.
  - The private build diagnostics manifest is no longer written outside the project when `.astro` or `.astro/aeo-cache` is a symbolic link, and its temporary file is never written through a link. Such a build now stops with `diagnostics manifest destination ancestry is unsafe` instead of failing later at the commit with `transaction destination ancestry is unsafe`.
  - The published analytics event schema (`astro-aeo/analytics-event.schema.json`) now applies the same pathname rule as the traffic report and the RAG schemas: a validator that uses the schema alone now rejects a `path` that starts with `//`, contains a `.` or `..` segment or contains a backslash, none of which the package ever produced.
  - The published RAG record schema (`astro-aeo/rag-record.schema.json`) and the RAG report schema that embeds it (`astro-aeo/rag-report.schema.json`) now accept a URL port only from 0 to 65535, with the host and port rule of the configuration schema: a validator that uses these schemas alone now rejects a `url` such as `https://example.com:99999/`, which the package never produced. Bracketed IPv6 hosts are still accepted.
  - The license, the README and the package's `author` field now name the same copyright holder, Manuel Gruber (ZAAI). The license terms (MIT) are unchanged.

- Hardening:

  - A runtime plugin entrypoint or Markdown renderer module written as a Windows path without a drive letter, such as `\site\plugin.mjs`, is no longer read as a network share name in a build on macOS or Linux. A runtime plugin now stops the build with an error that says the drive letter is missing, instead of a Vite error about a file URL host, and the `markdown-renderer-load-failed` warning for a renderer now says why it was omitted.
  - The audit's JUnit and HTML formats, and the HTML and Markdown formats of `astro-aeo report`, now replace U+FFFE, U+FFFF and unpaired surrogates, which XML 1.0 forbids, with `?`. A page title containing `&#xFFFF;` no longer makes the JUnit report unparseable.

## 2.1.0

### Minor Changes

- Reorganize the package's internal source layout by feature. Public import paths, the `astro-aeo`
  command, the GitHub Action and all generated output are unchanged. The feature folders are grouped
  into areas (`src/<area>/<feature>/`, for example `src/base/output/`). The entry files that belong
  to no feature now sit in `src/entries/`, and the `exports` map points there under the same
  subpaths.

  The documentation moved with the code. The repository README, now `docs/README.md`, is a short
  landing page, and each feature has its own reference in its folder's `README.md`, which ships in
  the package (the maintainer notes of `output` and `shared` excepted). The setup prompt, the standards and compatibility page and the upgrade notes for 1.2
  to 1.4 moved to `astro-aeo/docs/`. The guides that earlier READMEs linked to as separate
  pages (content optimization, doctor, Google schema profiles, RAG ingestion and reports) are now
  sections of the audit, doctor, schema, RAG and reports READMEs; their old GitHub addresses, linked
  from the READMEs of earlier releases, no longer resolve.

  The package now lives in the `astro-aeo/` folder at the root of the repository, beside the example
  projects. Installing from npm is unchanged. A git dependency on the repository root
  (`"astro-aeo": "github:ZAAI-com/Astro-AEO"`) no longer works with npm, yarn or Bun; install from
  the npm registry, or with pnpm use `pnpm add "github:ZAAI-com/Astro-AEO#path:/astro-aeo"`.

  Benchmark regression explanation: the release benchmark compares against the published 1.6.0
  baseline, so it still reports the Cloudflare build output growth that 2.0.0 explained (`linkedom`
  0.18.15's prebuilt worker). This release moves and splits source files and adds no runtime behavior.
  The package tarball is also larger than the baseline (588 kB packed and 2.2 MB unpacked, against
  495 kB and 1.9 MB in 1.6.0). Part of that is code added in 2.0.0 and 2.0.1; the rest is the
  feature READMEs, which now ship with their reference and maintainer sections and never reach a
  consumer's build output. Both sizes stay under the package size ceilings.

### Patch Changes

- Bug fixes:

  - `corpus.tokenizer.module` and `analytics.adapter.module` accept Windows paths such as `C:\site\tokenizer.mjs`, like the other module options. They were rejected as remote URLs. `analytics.adapter.module` also accepts `FILE:` URLs in any letter case, and a remote URL with leading spaces is now rejected when the configuration is read instead of disabling delivery during the build.
  - A page catalog whose `module` has spaces around it now loads instead of being skipped with a warning.
  - Setting only `discovery.indexNow.state: 'stateless'` no longer warns about a `submit: "changed"` you did not set.
  - With a custom corpus tokenizer, companion pages are counted only when `corpus.manifest` is on, the only place that count is used. Live corpus requests call the tokenizer less, and a tokenizer that fails only on a companion page no longer switches the whole corpus to the built-in tokenizer.
  - The `corpus-tokenizer-fallback` warning no longer says the plan was restarted when the configured tokenizer failed to load.
  - The live schema corpus (`/schema/graph.jsonld`, `/schema/schema-map.xml`) now lets unexpected errors through to Astro, like the text corpora, so `astro dev` shows them and servers log them. Expected failures still answer the short plain-text 500 or 503.
  - Builds keep two schema graph findings that differ only by their JSON pointer, and two graph plugin diagnostics that differ only by the plugin that reported them, as request time already did.
  - When the schema corpus fails because two pages disagree about the same entity, the finding now names the page and keeps its JSON pointer.
  - The order of entries in the schema graph, the schema map and the build's ownership records no longer depends on the language setting of the machine that builds or serves the site.
  - An artifact commit error now names the transform that returned a non-string value, not the first transform of the page.
  - A failed build whose diagnostics manifest could not be updated now says so, instead of reporting a marker cleanup failure.
  - The diagnostics manifest now also records a marker cleanup failure that happens while a validation error stops the build.
  - When a build fails during or after Astro-AEO's own build step, Astro-AEO still removes its private source markers from the built HTML and releases its build locks.

## 2.0.1

Benchmark regression explanation: the release benchmark still compares against the published 1.6.0
baseline, so it reports the Cloudflare bundle growth that 2.0.0 explained. Astro-AEO's share is
1,592,252 raw and 366,092 gzip bytes against 1.6.0's 1,305,826 and 306,547, within 16 raw and 6 gzip
bytes of 2.0.0's measurement (the bundle embeds its absolute build path, so the exact count moves by
a few bytes with the build directory). The growth remains `linkedom` 0.18.15's bundled worker; 2.0.1
adds no runtime bundle code of note. Every absolute ceiling still holds, and the baseline moves at 2.1.0.

### Patch Changes

- Fix review findings deferred from the 2.0.0 release:

  - A configuration key set to `undefined` is no longer reported as an unknown key, at any depth. It
    is ignored exactly like an omitted key, as the README already promised.
  - The error for removed 1.0 keys can no longer crash while it is being built. A BigInt value is
    explained (`1n becomes "auto"`) instead of throwing a `TypeError`, a value that contains itself
    prints as an `undefined /* circular */` placeholder instead of overflowing the stack, and a value
    that cannot be read still produces the error with every removed path, without the replacement
    block. A class instance that contains itself gets the same placeholder, and a mapped value stays
    on its one `from -> to` line.
  - The removed-key error now names each canonical section your config already has (for example an
    existing `pages` block) and each key you set in both spellings, so pasting the printed block cannot
    silently replace either one. `starlightAeo()` and `emdashAeo()` check your own options before they
    add their defaults, so these notes never point at blocks the plugin added.
  - A processing-cache lock that cannot be read when a build releases it is now reported as
    `processing-cache-lock-unavailable` instead of being kept without a word.
  - `.astro/aeo-cache/diagnostics-v1.json` now includes a lock-release failure. Release happens after
    the manifest is written, so the failure used to reach only the build log.
  - An IndexNow notification lock that cannot be released is now reported as
    `indexnow-lock-unavailable`: in the build log and diagnostics manifest, and as a warning from
    `astro-aeo indexnow prepare` and `astro-aeo indexnow submit` (their exit status is unchanged).
    The failure used to be silent, and the lock it leaves behind keeps every later build's IndexNow
    state read-only until it is removed. The warning is printed even when the command itself fails.
  - Nine IndexNow diagnostic codes, the new one included, are now listed in the rule registry and
    `docs/rules.md`, so their audit findings link to documentation: `indexnow-canonical-conflict`,
    `indexnow-canonical-invalid`, `indexnow-canonical-unsafe`, `indexnow-fingerprint-failed`,
    `indexnow-origin-unconfigured`, `indexnow-state-in-progress`, `indexnow-state-invalid`,
    `indexnow-state-locked` and `indexnow-lock-unavailable`.

## 2.0.0

The compatibility-cleanup release that closes the 1.x roadmap. It removes the 1.0 configuration
aliases that 1.x accepted with a deprecation warning and raises the floors to Astro 6 and Node
22.22.1. Canonical configuration, defaults, generated output, subpath exports, the plugin API
(`apiVersion: 1`), CLI commands and components are unchanged: a canonical configuration builds the
same bytes on 2.0.0 as on 1.6.1. See "Migrating to 2.0" in the README.

Benchmark regression explanation: Astro-AEO's share of the Cloudflare server bundle grows from
1,305,826 to 1,592,236 raw bytes (306,547 to 366,100 gzip) against the 1.6.0 baseline because
`linkedom` 0.18.15 replaces `cssom` with `cssomnom` and its bundled `linkedom/worker` grows from
411,521 to 692,635 bytes; Astro-AEO's own code adds about 5 KB. The Node bundle share is unchanged
(533,287 to 534,070 bytes) because the Node adapter leaves dependencies external. Fresh 1.6.x
installs already resolve `linkedom` 0.18.15 through `^0.18.13`, so pinning the older release would
not shield existing users and would keep the unmaintained `cssom`. Every absolute ceiling still
holds: the Cloudflare bundle is 2,172,244 raw and 525,698 gzip bytes, and Worker startup is 70.9 ms.

### Behavior changes worth reading before upgrading

- A configuration that still uses a 1.0 key (`include`, `exclude`, `respectNoindex`,
  `stripTitleSuffix`, or the `dotmd`, `llmsTxt`, `llmsFullTxt`, `urlMap`, `sitemap`,
  `sitemapAlias`, `robotsTxt` and `domainProfile` blocks, including `dotmd.dotmdMetadata` and
  `domainProfile.contact`) stops the build. The error names every removed path with its canonical
  path and prints a paste-ready canonical block. `AEO_PRINT_MIGRATION=1 astro build` on 1.6.x prints
  the same block before you upgrade. `starlightAeo()` and `emdashAeo()` report these keys through
  the same error.
- Astro 5 and Node 20 are no longer supported. `peerDependencies.astro` is `>=6.0.0` and
  `engines.node` is `>=22.22.1`, because the required `@astrojs/sitemap` dependency now
  installs `sitemap` 10, which declares that floor. Stay on 1.6.x until you can move.
- The `AeoHead` `author` prop is removed; use `authors`. A leftover `author` is ignored and reported
  as the new `aeo-head-author-removed` build warning instead of rendering author tags.
- The first build after upgrading extracts every page again and logs the processing cache reset
  once, because the cache producer records the astro-aeo version.
- Private-state locks now release by their captured nonce and PID even if the local hostname
  changes during a build, preventing intermittent cold processing-cache builds. Foreign-host
  locks are still never reclaimed based on a local PID check. Cache lock warnings include
  sanitized failure causes and lock facts, and failed removals are reported without exposing
  paths, PIDs, hostnames or nonces.
- With the Node adapter on Astro 6 or Astro 7.4, add the site and any configured locale hosts to
  `security.allowedDomains`. Otherwise Astro can see `localhost` instead of the request host, and
  request-time `llms.txt`, `llms-full.txt` and corpus paths can return 404. Node builds with a
  request-time corpus now warn about missing hostnames and show the configuration to add. The
  check matches entries the way Astro does (protocol, hostname as written, and port together),
  covers every enabled corpus family, and runs whichever order Astro resolves routes and config in.
- A `__proto__` key in the Astro-AEO configuration is now kept as an ordinary key during merging
  instead of reaching the object prototype.
- On Cloudflare Workers, revalidating catalogs now finish their background refresh through
  `locals.cfContext.waitUntil`, so newly published entries can appear after the `revalidate` window.

### Major Changes

- Remove the 1.0 configuration aliases and `AEO_PRINT_MIGRATION` from 2.0. Using a removed key is a
  build-stopping `AeoConfigError` that lists every removed path, its canonical path and the
  replacement block; a key set to `undefined` is still ignored. The published JSON schema drops
  the 12 deprecated top-level properties.
- Remove the `LegacyAeoConfig`, `ResolvedAeoConfig`, `DotmdOptions`, `LlmsTxtOptions`,
  `LlmsFullTxtOptions`, `UrlMapOptions`, `RobotsTxtOptions`, `SitemapOptions`,
  `SitemapAliasOptions`, `DomainProfileOptions` and `CatalogPage` declarations and the
  `AeoHeadProps.author` prop. `AstroAeoConfig` is now exactly the canonical configuration.
- Require Astro 6 or newer and Node 22.22.1 or newer. The Astro 5 request-pipeline branch is
  removed; Astro 6.0 through 6.2 keep failing closed with `503` for request-time corpora.
- The flat `AeoPageRecord` fields (`url`, `mdHref`, `title`, `description`, `markdown`,
  `lastModified`, `aeoTokens`) and `source.strategy` are retained as stable fields and are no
  longer marked deprecated.

### Dependencies

- Update `@astrojs/sitemap` to 3.7.6 (which installs `sitemap` 10 and sets the Node 22.22.1 floor), `linkedom` to 0.18.15, `schema-dts` to 2.1.0 and `turndown` to 7.2.5.
- Development only, with no effect on the published package: Vitest 5, `@astrojs/react` 7,
  Changesets 3, wrangler 4.170, EmDash 1.6 and Starlight 0.43.
- The recipes now depend on `astro-aeo` `^2.0.0`, and the `ssr` recipe lists its site in
  `security.allowedDomains`.

## 1.6.1

### Patch Changes

- 756e278: Fix review findings left open on the 1.6.0 release:

  - `audit` export destinations and `report --output` now refuse a path that names the same file as
    another export or an input under a different letter case (on macOS and Windows) or through a hard
    link, instead of overwriting it.
  - `audit --discovery` stops issuing new requests after 60 seconds and reports `live-discovery-limit`,
    so a slow origin can no longer hold discovery for 100 sequential request timeouts.
  - `report inspect` warns when the ownership ledger lists an artifact the snapshot lacks, or when
    their byte lengths differ.
  - Runtime plugins receive only the `requested` and `source` fields of a page's locale fallback marker.
  - The Vercel edge handler applies the manifest cache policy to a direct `.md` request only after
    the asset answers `200`, so a missing companion is no longer made cacheable.
  - Edge handlers match direct companion requests against the manifest after decoding, so an
    equivalent percent-encoding receives the same cache policy.
  - `doctor` reports emitted artifacts as `missing` when the build folder no longer exists, instead
    of calling them unverified behind a symbolic link.
  - Analytics records requests for published `rag.jsonl.gz` siblings as artifacts, and reads the
    build's gzip decision from one runtime flag instead of re-deriving it.

## 1.6.0

Benchmark regression explanation: Opt-in analytics and RAG, private processing evidence, versioned topology, exported report schemas and read-only audit/report commands increase published source bytes against reconstructed commit 29729bb. The five mandatory dependencies and Node/Astro floors are unchanged. The measured package exception to 500,000 packed / 1,900,000 unpacked bytes was explicitly approved on 2026-10-04; all runtime, memory, request and bundle ceilings remain fixed. Reference-runner relative timing is not certified by these local measurements.

### Minor Changes

- b0c2d5a: Keep doctor serving checks unverified until a URL probe succeeds, add bounded read-only provider and package-overlap evidence with manual `--print` advice, and compare local ownership digests and emitted artifact etags without executing consumer configuration.

  Repair Render Markdown MIME coverage with both root and nested wildcard rules in the existing one-file transaction, preserving YAML formatting, refusal behavior, and idempotence.

- f3c4bd1: Keep headings with indivisible first content blocks and prefer fitting heading-section chunk boundaries. Disclose sanitized tokenizer fallback reasons in corpus manifests, enforce explicit unresolved-language policies and x-default agreement, and add inherited per-origin domain-profile overrides. Version claimed observable crawler identities separately without changing default robots policy.
- e9ddbb7: Separate extraction, pure plugin transformation, graph, tokenizer, and artifact cache identities so unsafe stages do not disable unrelated reuse. Preserve identical output mtimes, restore cleaned owned output, and withhold stale deletion after incomplete inventories. Add private redacted snapshots and processing traces with shared deterministic build digests and versioned declaration contracts.
- bae0c9e: Apply explicit Markdown Cache-Control to generated request-time representations and static edge manifests while preserving inherited policy when omitted. Verify Vercel companions with an anonymous HEAD before rewriting or redirecting, falling back to HTML when an asset is missing or unavailable.

  Run request-time semantic enrichment through the same internal node-free plugin, preserving authored precedence and trusted diagnostic deduplication.

  Attach exact JSON pointers to authored graph provenance without copying source values, and clarify that unresolved scalar conflicts must be reconciled by their producer rather than suggesting an integration configuration policy.

- 5088613: Add opt-in privacy-first request analytics, bounded claimed crawler identities,
  console, private Node JSONL, runtime-secret webhooks, optional OpenTelemetry and
  validated module sinks. Generate middleware only when enabled and allow explicit
  provider observer injection with supported request lifetimes. Preserve response
  identity, exclude collection and fan-out, and keep disabled bundles analytics-free.
- 25ba43e: Generate opt-in private locale/version RAG records with stable IDs, exact text hashes, tokenizer
  counts and approximation/fallback identity. Publish JSONL and deterministic static gzip only
  with explicit ownership-managed opt-in. Validate record metadata replacement/drop hooks in
  build and runtime, and disclose build-time incompleteness through a versioned private index.
  Export RAG record and index schemas and declarations without framework dependencies.
- 1c8e76b: Add bounded, read-only traffic, changes, inspection, offline graph and RAG CLI reports with exported versioned data schemas. Preserve validator formatter output and apply hash-pinned CSP to offline graph and audit HTML.

  Recognize equivalent trailing-separator output directory identities in local doctor and inspection evidence, without changing the writer's existing digest format.

- 9367026: Add validated opt-in contracts for versioned corpora, RAG exports, privacy-first analytics, and Markdown Cache-Control. Existing version labels remain metadata-only until corpus versioning is configured. Keep analytics configuration out of ordinary runtime projection.

  Allow explicit recoverable hook exceptions while retaining fail-closed malformed results and build/runtime manifest parity. Add the RAG record replacement/drop lifecycle and publish the actual artifact claim/representation/envelope types, retaining Artifact as the envelope alias.

- 042b3c4: Retain available authored source bodies in internal page records and compute SHA-256 from actual content rather than trusting catalog claims. MDX remains renderer input only and never becomes published raw Markdown.

  Publish analytics configuration in the generated schema and retain omission of corpus version partitioning rather than implying it is enabled by default.

- 3c3fa1d: Add explicit Starlight current/archived versions with configurable route prefixes, conflict validation, and automatic corpus current-version configuration. Add opt-in repository source links and known reciprocal version footers. Preserve authored markers while carrying route-version and fallback-locale facts, and exclude untranslated fallbacks from requested locale corpora without disabling companions. Permit an empty runtime-owned versioned build inventory to defer its manifest to complete runtime collection while retaining static manifest validation.
- bf91253: Add audited-byte rendered HTML and companion Markdown regions, complete SARIF regions and URL-target Action annotations. Generate Action summaries and annotations from the same audit observation.

  Use applicability-aware readiness-v2 without rewarding unknown coverage, resolve observed cross-page graph definitions, and warn on substantial exact duplicate main content within locale/version groups. Add opt-in bounded anonymous live discovery, sitemap and manifest hash/token checks with explicit unverified coverage. Preserve the eight audit categories and frozen validator contracts.

  Omit credentials and associated queries from authored URL evidence in audit exports without changing validator bytes.

- ac962b7: Partition opt-in corpora by documentation version while preserving current-version paths. Add versionGroup and discriminated reciprocal version alternatives, aggregate and archive-scoped manifests, and one shared base/locale/version path planner for ownership, runtime matching, fallback routes, aliases, gzip and public RAG paths. Validate known version relationships in audits and expose complete collected version metadata to build and live-corpus hooks.

### Patch Changes

- 29729bb: Return a sanitized, non-cacheable 503 when a known live-corpus page cannot be rendered or its HTML cannot be read completely. Preserve anonymous authorization, redirect, missing-route, non-HTML and page opt-out exclusions, along with existing plugin and semantic validation failures.
- Preserve encoded question marks, hashes, and percent characters in runtime semantic page records without relaxing catalog or traversal validation. Add reproducible compatibility, install, and release measurement evidence.

  Replace pairwise transaction and artifact-claim overlap checks with ancestor indexes so large persistent-cache transactions retain symlink, rollback and ownership safety without quadratic validation cost.

- d9de290: Preserve rendered inactive ARIA tab panels as labelled Markdown sections, including Starlight tabs when source conversion falls back to HTML. Keep panel order, remove redundant controls, and continue removing unrelated hidden chrome and explicitly excluded content.
- Report RAG without a configured Astro `site` as `corpus-rag-origin-missing` and plan the other corpus families, instead of failing the build with an invalid URL error.
- Never delay a visitor response while analytics waits for an in-flight catalog listing. A settled listing still classifies the same request; a pending one refreshes the inventory in the background.
- Accept report inputs and audit/report outputs in projects reached through a symlinked folder above the project, while still refusing symlinks inside the project, linked project roots and linked destinations.
- Install the pinned `.tool-versions` Deno in the release workflow, matching the exact version the adapter runtime contract requires.
- Let `astro-aeo doctor` accept a project path through a symlinked parent folder by resolving it to its real location and matching either spelling of the build output. A project folder that is itself a link is still refused, and the fix hint explains that `fix` must run from inside such a project.
- Report deployment facts and page snapshots over the same artifact list the ownership ledger records, so `astro-aeo doctor`, the local audit and `report inspect` no longer report a build mismatch after a build keeps stale outputs.
- Apply `markdown.cacheControl` only to successful and `304` Markdown responses. Markdown rendered from an error page and a negotiated `303` redirect keep the project's own policy.
- Keep an embedded `report graph` entity without an `@id` as its own `_:` node with an edge from its parent, and reject credentialed graph URLs in any scheme case.
- Include a plugin's declared `runtime.options` in pure hook cache keys, and reuse the stage cache when RAG artifacts are recounted.
- Validate versioned corpus manifests with one locale record per version in `astro-aeo validate` and the offline audit, and reject a locale canonical artifact or page chunk from another version.
- Record `inventoryComplete: false` in snapshots and traces when a project page renders on demand, so `report changes` marks such pages unconfirmed rather than removed. `report rag` keeps companions whose names start with `llms`.
- Redact credentials embedded in another URL's query from audit exports while keeping ordinary queries, never follow a linked corpus manifest in the local audit, keep a `doctor --dist` folder reached through a link inside the project unread (reported as unverified with a `--dist` hint), and allow report and audit output under macOS `/tmp`.
- Accept a domain profile that names the site origin above the deployment base during live discovery, and resolve relative page canonicals before comparing them with the sitemap.
- Require page alternates to be objects, send a fractional OTLP sample rate as `doubleValue`, check JSONL parent paths with Windows separators, and reject a sparse `sameAs` array.
- Add trailing headings to a RAG record's `headings`, label tab panels through `aria-labelledby` and ancestor-dependent `removeSelectors`, and locate an `entity: false` graph node as it is collected.
- Compare audit languages case-insensitively, and skip `<template>` contents, indented fences and multi-backtick code spans when locating audit findings.
- Encode producer rules in the published schemas: kind-specific RAG ids, public HTTP(S) URLs, safe root-relative pathnames, at least one record per RAG index file, an uncapped trace stage list, safe traffic path keys, analytics event pairings and the analytics adapter constraints, including valid ports and project-relative JSONL paths.
- Use lowercase repository and issue tracker URLs in npm package metadata.
- Classify `.gz` corpus paths as analytics artifacts only when the build wrote static gzip siblings. A runtime-owned corpus answers them `404`, so they are now `unlisted`.
- Never start an inline code span inside a longer unclosed backtick run when locating audit findings in Markdown, so literal markup after it keeps its line and column.

### Implementation details

- Add audited-byte HTML/Markdown source regions, URL Action annotations from one audit,
  applicability-aware readiness-v2, full-site graph references, exact duplicate-content
  findings, and opt-in bounded live discovery/corpus verification. Preserve validator contracts.

- Add read-only traffic, changes, inspect, graph and RAG reports, versioned report/evidence schemas, and hash-pinned offline HTML CSP while retaining frozen validator formatting.

- Generate private locale/version RAG page and chunk records with stable IDs, actual tokenizer
  counts, content hashes and immutable measurement fields. Publish ownership-managed JSONL and
  deterministic static gzip only with explicit opt-in, and disclose incomplete build-time exports.
- Validate `rag:record` metadata replacement/drop hooks in build and runtime, preserving fail-closed
  isolation and explicitly authorized exception recovery. Export versioned record/index schemas.

- Add opt-in privacy-first request analytics with claimed crawler classifications, bounded
  paths, sampling, private Node JSONL, runtime-secret webhooks, optional OpenTelemetry and
  module sinks. Keep disabled bundles analytics-free and preserve response identity.

- Interpret explicit Starlight version prefixes through public route data, populate corpus
  current versions, and add opt-in source-view and known version links. Keep untranslated
  fallback companions available while excluding those pages from requested locale corpora.

- Keep local doctor results unverified, add bounded provider and package-overlap evidence,
  and offer read-only `--print` advice without executing consumer configuration.
- Compare deployment ownership digests and emitted artifact etags, withholding conclusions
  when evidence is mismatched, malformed or unsafe.
- Repair both root and nested Render Markdown MIME rules in one backed-up transaction,
  preserving YAML formatting and refusing ambiguous rules before writing.
- Apply explicit Markdown Cache-Control to generated representations and known static
  companions, with inherited behavior when omitted. Vercel checks companion availability
  before negotiating. Request-time semantic enrichment uses the internal node-free plugin.

- Separate incremental processing identities, preserve unrelated caches after unsafe stages,
  and restore missing owned output without rewriting identical bytes. Private snapshots and
  traces share content-derived digests and omit raw content and diagnostic values.

- Keep heading sections intact where budgets permit, disclose tokenizer fallback reasons,
  enforce explicit locale policies and x-default agreement, and inherit per-origin profiles.
  Version observable crawler identities without changing default robots output.

- Partition opt-in versioned corpora beneath existing base/locale paths, retain current paths,
  and emit reciprocal same-locale version alternatives with authored logical identity overrides.
  Use one topology for manifests, ownership, fallback routes, aliases, gzip, and runtime matching.

## 1.5.5

### Patch Changes

- Teach the AI-assisted setup prompt (`docs/SETUP_PROMPT.md`) to install Starlight sites with `starlightAeo()` in Starlight's `plugins` instead of `aeo()`, and switch its example configuration to current option names (`pages`, `discovery.robots`, `site.profile`, `corpus.index.sections`) so a new install logs no 1.0 migration warnings. The README now says the prompt handles Starlight and EmDash sites.

### Package size and benchmark rationale

Benchmark regression explanation: this patch measures 401,198 packed bytes and 1,527,074
unpacked bytes across 185 files. A clean archive of the 1.5.4 release, packed with the same Node 24
toolchain, measures 401,167 and 1,526,979 bytes: increases of 31 and 95 bytes, all from one README
sentence. `docs/SETUP_PROMPT.md` is not published. No runtime, component, or CLI source changed, so
growth over the committed 1.4 baseline (350,713 packed and 1,358,848 unpacked bytes) and the Node
integration gzip comparison are the 1.5 features explained under 1.5.4 and 1.5.3. The 450,000 packed
and 1,530,000 unpacked ceilings, runtime limits, and benchmark baseline stay unchanged.

## 1.5.4

### Patch Changes

- Preserve inactive semantic tab panels hidden with `hidden` or `aria-hidden="true"`, including nested text and images, in extracted Markdown. Explicit removals and unrelated hidden chrome remain excluded.
- Return sanitized `503` responses with `Cache-Control: no-store` when production or preview live corpus collection fails, instead of successful partial artifacts. Apply this to all corpus variants, manifests, chunks, aliases, and schema graph/map while preserving intentional exclusions, development diagnostics, and direct authenticated Markdown responses.

### Package size and benchmark rationale

Benchmark regression explanation: this patch measures 401,167 packed bytes and 1,526,979
unpacked bytes across 185 files. A clean archive of the current 1.5.3 baseline, packed with the same
Node 24 toolchain, measures 400,227 and 1,523,723 bytes: increases of 940 and 3,256 bytes for panel
retention, shared collection checks, HTTP failure handling, and documentation. Growth over the
committed 1.4 baseline (350,713 packed and 1,358,848 unpacked bytes) principally carries forward
1.5.3's schema components, Google field profiles, editorial rules, and documentation. The Node
integration includes the new collection and panel-cleanup checks alongside inherited 1.5 runtime
features; its gzip comparison also crossed 10 percent in the initial Node 26 verification. The
450,000 packed and 1,530,000 unpacked ceilings, runtime limits, and benchmark baseline stay unchanged.

## 1.5.3

Add opt-in editorial audit advice, eight typed JSON-LD components, extended Article publishing
props, and shared Google field profiles. Preserve default audits and existing output while fixing
opt-in schema and editorial edge cases. The release owner selected 1.5.3 for this complete scope.

- Contain oversized Google schema graphs with page-scoped warnings, resolve offline references
  against the deployment origin, and correct URL, graph, author, and offer-currency checks.
- Fix editorial Markdown exclusions, references, visible citations, and UTC freshness checks.
  Skip optional editorial extraction by default, reject unsupported Article types, and omit
  empty authors and missing-entity component output.
- Add opt-in `audit --heuristics` editorial advice for English, German, and language-neutral
  structure, attribution, and date checks. Informational advice is score-neutral and cannot fail CI.
- Add eight typed JSON-LD components for Product, SoftwareApplication, Review, ItemList, Dataset,
  ProfilePage, Service, and LocalBusiness without inventing data or IDs.
- Extend ArticleJsonLd with Article/BlogPosting/TechArticle variants, Person/Organization author
  arrays, publisher, image arrays, keywords, and language while retaining default output.
- Add shared opt-in Google field profiles through `audit --schema-target google` and component
  `eligibility="google"`. Requirements are warnings with existing score deductions; unsupported
  profiles and recommendations are informational. FAQPage and TechArticle output stays intact.
- Document publishing practices, profile scope, official references, and September 30, 2026
  verification. Default audits, on-build validation, and existing report contracts remain unchanged.
- Resolve complementary same-ID Google entities once, distinguish reviewed subjects from standalone
  profiles, honor direct Product prices, and accept CreativeWork Dataset licenses. Preserve entity
  identity so local and live provider findings receive consistent readiness deductions.
- Keep editorial advice focused on visible prose and genuine citation links, and resolve equivalent
  relative and absolute same-page author references without changing default audits.

- Keep Google component checks for unresolved cross-component `@id` references provisional until
  the final rendered page is audited. Share one internal body across the eight entity components
  without changing their public props or emitted JSON-LD.
- Prevent multi-line inline-code examples from hiding later editorial prose, retain a valid page
  URL when its canonical is unusable, and document that review reminders depend on the audit date.

### Package size and benchmark rationale

Benchmark regression explanation: against the committed 1.4 baseline, the feature snapshot before
the review fixes grows from 350,713 to about 397,368 packed bytes (about 13 percent) and from
1,358,848 to about 1,515,305 unpacked bytes (about 12 percent; about 4 percent over 1.5.2) across
184 files. The growth is the eight new JSON-LD components, the shared Google field checker with
immutable same-ID consolidation and subject identity, the editorial audit rules with visible-prose
and citation filtering, and their documentation. Only components a page imports and the checker
reach a consumer bundle. The unpacked ceiling moved to 1,520,000 bytes for that snapshot; packed,
runtime bundle and performance limits stay unchanged.

Benchmark regression explanation: the final review-fix snapshot measures 400,193 packed bytes and
1,523,619 unpacked bytes across 185 files. Bounded schema processing, offline URL bases, Markdown
filtering, component guards and the shared internal entity component explain the growth. The
unpacked ceiling moves from 1,520,000 to 1,530,000 bytes; packed, runtime bundle and performance
limits stay unchanged.

## 1.5.2

A patch release on top of 1.5.1 that keeps Markdown companions free of raw Starlight tags, raw MDX
and glued table words, stops a bad `FaqJsonLd` `id` from failing a render, and types `page.locale`
for section predicates. It also fixes stale titles after a RegExp `stripTitleSuffix` change, stale
deletion by a build whose cache is read-only, and request-time manifests without companions. The
`validate` and `audit` checks no longer fail on Astro-AEO's own Content Signals or on sibling
JSON-LD references, JUnit reports follow `--fail-on`, the Apache snippet scopes its charset to
`.md`, the local-business recipe emits its domain profile, and three documented guarantees are
corrected.

### Starlight components over several lines

- Read a Starlight component tag whose attributes span several lines, as Prettier formats a long
  `<LinkCard>`, `<Card>`, `<Aside>` or `<TabItem>`, as one tag. Before, the opening `<LinkCard`
  line slipped past the unknown-component check, so the raw tag and its attribute lines were
  copied into the Markdown companion without an `authored-source-fallback` diagnostic. A known
  component now converts as it does on one line, and an unknown component, a computed attribute,
  or a tag that never ends falls back to rendered extraction.

### Words in tables kept as HTML

- Keep words apart when a table kept as HTML unwraps styling-only `<div>` and `<span>` wrappers.
  Two spans that CSS laid out as separate blocks, such as
  `<span>Pilot</span><span class="block">Fleet</span>`, used to read "PilotFleet" once their
  classes were stripped. Adjacent wrappers now get one space between them, using the same tag rule
  definition terms use since 1.5.0. Inline tags such as `<b>`, `<a>` and `<code>`, plain text next
  to a wrapper, and closing punctuation stay attached. A word split across two bare spans gains a
  space.

### `FaqJsonLd` `id`

- A malformed `id`, such as `"http://["`, no longer fails the page render, and `id=""`, `"   "` or
  `"./"` no longer gives the FAQPage the page's own URL as its `@id`, which collided with the
  page's `WebPage` `@id`. Such an `id` is now omitted, and the existing
  `schema-map-anonymous-entity` warning reports the anonymous FAQPage. A valid `id`, such as
  `#faq` or an absolute URL, resolves as before, and without a `site` a non-blank `id` is still
  emitted as written.

### Section predicate types

- Type the page a `corpus.index.sections` predicate receives as the new exported `SectionPage`,
  an `AeoPage` with `locale?: string | null`. Predicates already received the locale at run time,
  but a `// @ts-check` or TypeScript config rejected `match: (page) => page.locale === 'en'`.
  `AeoPage` itself is unchanged.

### MDX content entries

- Stop publishing raw MDX from `defineAeoPage({ source })`, `contentPage()`, `contentDescriptor()`
  and `defineContentCatalog()`. The `body` of an `.mdx` content entry, with its `import` lines and
  JSX, used to become the page's `.md` companion and corpus text verbatim, even with
  `astro-aeo/mdx` registered. An MDX body now goes to a registered Markdown renderer as
  `source.body`, so `astro-aeo/mdx` converts it, and without one the page's rendered HTML is
  extracted. Explicit `markdown` still wins, and `.md` entries are unchanged.

### RegExp title suffixes and the processing cache

- Key a RegExp `pages.stripTitleSuffix` by its source and flags in the processing cache. Every
  RegExp used to reduce to `{}` in the cache key, so changing only the pattern let a warm build
  reuse the titles the old pattern produced in `.md` frontmatter, `llms.txt`, `llms-full.txt` and
  page records until the page HTML changed. String, array and `false` suffixes keep their existing
  cache keys.

### Stale outputs during a read-only build

- Keep stale outputs when the processing cache is read-only. A build whose cache was locked by
  another process, or whose cache state was invalid, still deleted the outputs the previous build
  wrote and this one no longer claims, although the README promises such a build has no stale
  deletion authority. It now keeps them, records them in the ownership ledger again, and warns
  once, so the next build with a writable cache removes them. A disabled cache
  (`cache.enabled: false`) still deletes stale outputs as before.

### Request-time corpus manifests

- List `.md` companions in corpus manifests served at request time. Under `astro dev`, or a server
  build whose corpus the middleware owns, `/llms/manifest.json` gave every page
  `markdownUrl: null` and no `tokenCount` or `hash`, although the middleware serves each page's
  `.md`. Such a manifest now lists the companion URL, its token count and its hash. Pages opted
  out with `no-dotmd`, `generateMarkdown: false` or `markdown.enabled: false` stay `null`, and
  build manifests are unchanged.

### Content Signals in `robots.txt` checks

- Accept `Content-Signal` lines in the `robots.txt` checks of `astro-aeo validate` and
  `astro-aeo audit`. With `discovery.robots.contentSignals` set, the `robots.txt` Astro-AEO writes
  drew a `robots-unknown-line` warning for every group, so `validate --strict` and
  `audit --fail-on warning` failed on Astro-AEO's own output. A `Content-Signal` line whose value is
  a comma-separated list of `search`, `ai-input` and `ai-train` set to `yes` or `no`, each at most
  once, is now accepted. A malformed one still warns with the same code and message.

### JSON-LD references in `audit`

- Resolve JSON-LD references across the whole page in `astro-aeo audit`. The audit validated each
  entity on its own, so a reference to a sibling in the same `@graph`, such as a `WebPage` whose
  `breadcrumb` points at the page's `BreadcrumbList`, drew a false `schema.unresolved-reference`
  warning, as did a reference to an entity in another script on the page. Each entity is still
  checked alone for errors, and references are now resolved once over every valid entity of the
  page, as the build does. A reference nothing on the page defines still warns.

### JUnit failures follow `--fail-on`

- Mark a JUnit test case as failed only when its finding fails `--fail-on`, the same rule as the
  exit status of `astro-aeo audit`. Every warning used to be a `<failure>` even when the audit
  exited `0` under the default `--fail-on error`, and `--fail-on none` still reported every error
  and warning as failed, so CI test reporters failed a passing run. A finding below the gate is now
  a passed case with its severity and message in `<system-out>`, and the `failures` counts follow
  the same rule. Under `--fail-on warning` the report is unchanged, and other formats and exit
  codes are unchanged.

### Apache snippet charset

- Scope the charset in the Apache snippet that `astro-aeo fix --provider apache` prints to `.md`
  files. The snippet paired `AddType text/markdown .md` with `AddDefaultCharset utf-8`, which adds
  a charset only to `text/plain` and `text/html` responses: `.md` companions were still served
  without one, and every HTML and text response on the host was relabeled as UTF-8. It now prints
  `AddCharset utf-8 .md`, so companions are served as `text/markdown; charset=utf-8` and nothing
  else changes. If you copied the old snippet, replace its `AddDefaultCharset utf-8` line.

### Local-business recipe

- Fix the `local-business` recipe so it emits the domain profile its README promises. Its config
  set a nonexistent `discovery.domainProfile` with a `contactEmail`, which was ignored with an
  unknown-key warning, so `/.well-known/domain-profile.json` was never written. It now uses
  `site.profile`. The recipe suites now fail when any recipe logs an unknown config key.

### Documented guarantees

- The README said the static edge handlers fail closed to the HTML on a stale manifest everywhere.
  On Vercel, where the handler rewrites to the companion, a companion that a stale manifest still
  lists but that is gone gets the platform's `404`; the README now says so.
- The README said request contracts run for the Vercel and Netlify handlers. The full contract runs
  for Node, Cloudflare in workerd and Deno; the Vercel and Netlify handlers run in process against
  a smaller set, which the README now lists.
- `SECURITY.md` now names the development-only loopback that re-requests one page from the dev
  server's own address after an in-process rewrite fails, and the README's cache-lock paragraph
  says what a read-only build does with stale files and when a lock or an invalid state clears.

## 1.5.1

A patch release on top of 1.5.0 that lets multilingual sites run locally without hreflang errors,
and lets builds that fail on warnings keep a token-budgeted small corpus and FAQ structured data.

### Local hreflang alternates

- Accept plain `http:` hreflang alternates on `localhost`, `127.0.0.1` and `[::1]` in a local
  context: the page is served from one of those hosts (for example `site: 'http://localhost:4321'`,
  or `astro dev` without a `site`), or `astro dev` or `astro preview` is running. Before, a page
  served locally failed the build with `hreflang-invalid`, and a dev or preview server answered
  `llms.txt`, `llms-full.txt` and the corpus artifacts with `500`, including on an https site whose
  hreflang tags are built from `Astro.url`.
- Apply the same rule to sitemap `xhtml:link` alternates in the build and in `astro-aeo validate`
  and `astro-aeo audit`, so a sitemap built for a local origin no longer reports
  `sitemap-hreflang-url-invalid`.
- A production build for an https site still rejects a stray localhost alternate, in page markup and
  in its sitemap. Credentials, fragments, other schemes and public `http:` hosts stay rejected
  everywhere.

### Crawler registry

- Add `Applebot-Extended`, `Meta-ExternalAgent`, `Amazonbot` and `CCBot` to the frozen crawler
  registry, each as a training crawler with its first-party documentation URL. Preset policies now
  address them: `search-open-training-closed` adds a `Disallow: /` group for each, and
  `retrieval-only` and `closed` keep them behind the wildcard `Disallow`. Overrides for these
  tokens are now matched case-insensitively and rendered in their canonical spelling. The `custom`
  policy is unchanged.
- Undocumented tokens such as `anthropic-ai` and `cohere-ai` stay out of the registry. Name them
  in `allow` or `disallow` to address them explicitly.

### Small corpus truncation

- `small-corpus-truncated` is now an `info` diagnostic instead of a `warning`. `llms-small.txt` is
  built from each page's leading blocks, so dropping the rest of a page once the budget runs out is
  the feature working, not a defect. Before, a site larger than its `corpus.small.maxTokens` budget
  got one warning per cut page, which failed every build with `validation.failOn: 'warning'` and
  every `astro-aeo audit --fail-on warning`.
- `small-corpus-first-block-omitted`, `small-corpus-wrapper-omitted` and
  `small-corpus-preamble-over-budget` stay warnings: each means content the corpus was meant to
  carry is missing.
- Audit reports count the truncations as `infos`, and the `build:complete` plugin summary moves them
  from `warning` to `info`.

### FaqJsonLd id

- `FaqJsonLd` accepts an optional `id`. A page-relative value such as `id="#faq"` resolves against
  the page URL on the configured `site`, so `/faq/` emits `"@id":"https://example.com/faq/#faq"`.
  Before, every FAQPage from the component was anonymous, and with `schema.corpus.enabled` each one
  reported `schema-map-anonymous-entity`, a warning no project could clear without dropping the
  component. Without `id` the output is byte-identical to 1.5.0.

## 1.5.0

The cache-integrity, Markdown-fidelity, and EmDash release. The incremental processing cache now
resets itself whenever the extractor changes and stops growing without bound, and Markdown companions
keep meaningful separators, intact bold definition terms, both images of a before/after figure, and
languages on code fences. The new `astro-aeo/emdash` integration sets up an EmDash CMS site in one
line, and page catalogs gain one optional key, `pages.catalogs[].revalidate`.

### Behavior changes worth reading before upgrading

- The first build after upgrading extracts every page again and logs the cache reset once. A cache
  written by 1.4.0 or earlier has no producer record, so the line reads
  `astro-aeo: processing cache reset after an extractor change (an earlier astro-aeo -> astro-aeo 1.5.0); 24 cached page(s) will be extracted again`.
- Markdown changes on pages that use the affected markup: `aria-hidden` separators and tree glyphs,
  icons inside `<dt>` terms, multi-image figures, and code blocks. The same changes apply to
  on-demand and SSR Markdown and to `astro-aeo/extract`, not only to build companions.
- IndexNow resubmits each page whose Markdown changed, once.
- A `<pre>` whose `<code>` starts after a newline now becomes a fenced block instead of inline code.
- Kept separator glyphs also appear inside raw HTML kept through `extraction.keepSelectors` and in
  heading text, so a heading such as `Step 1 · Install` changes its `llms` chunk title.
- Pages whose only `<article>` elements are a grid or list of cards (a blog index, a pricing or
  contact page) now convert from `<main>`, so their companions gain the heading and intro they
  used to drop. A post followed by related-post cards now keeps only the post.

### Processing cache

- The private `.astro/aeo-cache/processing-v1` state now names its producer: the astro-aeo version
  plus the `turndown` and `linkedom` versions it extracts with. The producer is also part of every
  cache key. When it changes (an upgrade, a downgrade, or a lockfile refresh of either dependency),
  the cache drops its entries once and logs the change, for example `(astro-aeo 1.5.0 -> 1.5.1)` or
  `(turndown 7.2.3 -> 7.2.4)`, so a local build can no longer emit Markdown produced by another
  version of any of the three.
- A missing or malformed producer record resets the entries instead of making the cache read-only,
  so it never blocks IndexNow state from advancing.
- A complete build keeps only the entries it used. Pages that were deleted or became excluded stop
  occupying the cache, and their blobs are swept with the same confined-delete authority as before.
  A build whose page inventory is incomplete keeps the entries it could not see.
- Git modification dates are merged after the cached extraction, so a cache hit no longer freezes a
  page's modified date at its first extraction. An invalid cached entry is now replaced instead of
  being rebuilt on every build.

### Markdown companions

- Meaningful `aria-hidden="true"` glyphs are kept. A separator such as `→`, `·`, `|`, or a dash
  between two runs of text in the same line is unwrapped and spaced (`1 user · 2 orgs`, `Status:
Stable`), and a box-drawing tree prefix such as `├──` or `│` is kept before its entry, with no-break spaces so
  nested rows keep their depth. Arrows in
  or directly after links, glyphs inside buttons, labels, `pre` and `code`, emoji, stars and check
  marks, "Copied" labels, empty dots, svgs, and `[hidden]` elements are still removed.
- A block-level icon inside a `<dt>` no longer splits the bold term across lines, and a term that
  already wraps its text in `<strong>` no longer doubles to `****Term****`. New strong and emphasis
  rules keep any bold or italic run on one line: line breaks at its edges move outside the
  delimiters, blank-line runs inside collapse to one space, and a run without line breaks converts
  exactly as before. Term parts that CSS lays out apart, such as a step number in
  `<span>1</span>Configure`, are spaced (`**1 Configure**`), and a list or other block inside a
  term follows the bold term instead of breaking it.
- Figures keep every shown image. Only alternates of another shown image are dropped: images hidden
  from assistive technology or with `[hidden]`, the dark variant of a light/dark pair
  (`hidden dark:block`, Starlight's `light:sl-hidden`), in either order. A dark-mode border no longer
  collapses a before/after slider to one image. Adjacent images and labels are separated by spaces
  (`![...](...) ![...](...) Dots only Google original`) without indenting figures inside inline
  wrappers, and syntax-highlighted code inside a figure is no longer split by inserted spaces.
- Repeated extraction matches are a listing, not the page. Two or more top-level matches whose
  item boxes share a parent (a grid of `<article>` cards, or `<li>` items that each hold one) are
  set aside, and the next selector decides; a lone match next to such a grid is kept on its own.
  Before, the default `article` selector took every card and dropped the rest of `<main>`.
- Code fences carry their language, taken from a `language-*` or `lang-*` class, `data-language` on
  the `pre` or `code` (Astro's Shiki, Expressive Code), or a filename at the start of the caption of
  a figure holding one code block (`index.html (what most bots see)` gives an `html` fence). An
  explicit `language-*` class is used as written. `plaintext`, `text`, `txt`, and `plain` from the
  other sources give a bare fence. Expressive Code lines keep their line breaks.

### EmDash

- New `astro-aeo/emdash` subpath. `emdashAeo()` goes next to `emdash()` in `integrations` and
  registers Astro-AEO itself: it excludes `/_emdash/**` and `/404`, turns on
  `markdown.negotiation: 'response'`, leaves `robots.txt` and sitemaps to EmDash, and adds a page
  catalog. Options set in `emdashAeo({ aeo })` win. It throws when `aeo()` is also registered, when
  `emdash()` is missing, for legacy 1.0 option names, and for IndexNow, which has no build-time
  inventory to compare on an EmDash site.
- The catalog lists every published entry of every collection with a URL pattern, at the URL EmDash
  builds from it (`{slug}`, `{id}`, and date tokens in UTC), following EmDash's sitemap rules:
  collections with SEO turned off, drafts, deleted entries, entries without a slug, and noindex
  entries are left out. Collections without a pattern, such as the Marketing template's `pages`,
  are skipped rather than guessed. It reads EmDash's public plugin read API through a virtual
  module served from the project's own `emdash` install, so `emdash` is an optional peer, and the
  catalog never opens a database itself.
- Options: `collections` (`false` to leave one out, or a `section` heading whose URLs come from the
  seed's `urlPattern`), `taxonomies` (archive routes to list, for terms with published entries),
  `revalidate` (default 10 seconds), and `maxEntries` (default 50,000). With i18n enabled, only the
  default locale is listed, with one warning.
- Works on Node and Cloudflare. On Cloudflare the catalog reads D1 through EmDash's per-request
  session, so the options are the same.
- Six recipes: `emdash-blog`, `emdash-marketing`, `emdash-portfolio`, and `emdash-starter` mirror
  EmDash 1.0.1's templates, `emdash` is a marketing site with a blog and customer stories that
  mixes them, and `emdash-cloudflare` is that site on D1 and R2. `test/recipes/emdash.test.js`
  seeds, builds, audits, and serves each one (the Cloudflare one in workerd through
  `astro preview`), and proves an entry published while the server runs appears in `llms.txt`. The
  README's new "EmDash CMS" section and `docs/SETUP_PROMPT.md` document the integration.

### Page catalogs

- `pages.catalogs[].revalidate` lists a catalog again at request time once that many seconds have
  passed since its last listing, so a CMS catalog picks up published entries without a server
  restart. `0` lists on every use, and `false` or omitting it keeps today's behavior of one listing
  per process. A revalidating catalog whose first listing fails is retried on its next use
  instead of staying empty, a failed refresh keeps the last listing and retries after another
  window, a refresh runs in the background while the last inventory is served, a listing in
  flight is shared, and a catalog without `revalidate` is never re-listed because another one
  refreshed. Development and builds are unchanged.

### Package size

The published package measures 377,711 packed and 1,443,195 unpacked bytes across 173 files, up from
355,650 and 1,375,031 in 1.4.0 (about 6 and 5 percent). The growth is the cache producer record, the
extraction passes, and the `astro-aeo/emdash` integration with their documentation. Only a project
that uses `emdashAeo()` bundles anything new: the EmDash catalog. The unpacked ceiling moves from
1,380,000 to 1,460,000 bytes.

## 1.4.0

The quality and ecosystem release: a site-wide audit with seven report formats, deployment checks and
fixes, a Starlight plugin, content and CMS helpers, and opt-in static edge negotiation. No
configuration key changes. Markdown extraction also changes existing companions as described below,
even without enabling the new features. Node and Cloudflare bundle sizes remain within the release
limits.

### Behavior changes worth reading before upgrading

- `validation.onBuild: 'recommended'` also gates on the audit rules a build can answer from its page
  model. With the default `failOn: 'error'` the one new blocking rule is `markdown-empty`, a Markdown
  companion with no text. `'artifacts'` and `'off'` are unchanged.
- A catch-all page rendered on demand (`/[...slug]`) no longer owns every `.md` companion and text
  artifact path. Those requests answered a bodyless `404` before and are served now.
- On a site with more than one Astro i18n locale, the inferred site-wide `WebSite` entity no longer
  carries `inLanguage`, which previously failed the build with `schema.scalar-conflict`.
- Repeated `<meta name="generator">` tags no longer report `metadata-conflict`.
- Every build writes a private `.astro/aeo-cache/deployment-v1.json`. It is never published.
- `yaml` is a new runtime dependency, loaded on demand by `astro-aeo fix` alone.

### Review fixes before release

- Refuse symlinked project and build-directory roots, including linked parents, before editing
  provider configuration or reading an offline audit target.
- Make edge declarations match each public subpath's runtime exports and reject duplicate
  normalized routes in an untrusted static edge manifest instead of replacing an earlier entry.
- Return the rendered response from Starlight route middleware after its marker handling.

### Markdown companions

Convert figures, definition lists and simple tables to Markdown instead of copying them as raw HTML.
Real sites were getting whole `<figure>`, `<dl>` and `<table>` blocks, complete with utility classes and
`data-*` attributes, in their `.md` companions. Figures now become `![alt](src)` with the caption as an
emphasized line, definition lists become a bold term followed by its description, and tables whose cells
are single-span inline content become GFM pipe tables. `time`, `address` and `cite` convert to their text.

Tables with `colspan`, `rowspan` or block content in a cell, and `audio` and `video` (which Markdown cannot
express), stay HTML, reduced to meaningful attributes (`href`, `src`, `alt`, `scope`, `colspan`, `poster`
and similar) with attribute-less `div` and `span` wrappers unwrapped. `keepSelectors` now uses
the same minimization, including when the selected element is the extraction root.

Interface chrome is dropped before conversion: buttons (disclosure toggles with `aria-expanded` or
`aria-controls` stay), `svg`, `template`, `[hidden]` and `[aria-hidden="true"]` elements, unless they wrap
an image with alt text. Extraction diagnostics gain `keptHtmlBlocks`, and the `markdown-html-residue`
audit rule now also flags figures, definition lists and any tag still carrying `class`, `style` or
`data-*` attributes. A separate `markdown-raw-html` warning catches companions with at least
three HTML-containing blocks and either 30 tags or more than 25% tag markup outside code.

### Audit correctness

- Audit directory-format pages using their generated Markdown companion paths instead of looking
  for `index.md` inside each page directory. Companion reads remain confined and symlink-free.
- Resolve same-origin absolute links and hreflang offline using explicit site information or
  generated corpus/domain-profile metadata, without treating external links as local files.
- Preserve live audit reports when response bodies time out or are interrupted, and report failed
  advertised Markdown companions instead of silently skipping them.
- Report missing HTML language attributes during live audits as well as offline audits, while
  preserving noindex exemptions and build-model behavior.

Corrected audits may now report failures that previous versions missed. The `validate` command,
public configuration, and audit report format are unchanged.

### Audit

Add the 1.4 finding contracts. `Finding`, `SourceLocation`, `AuditCategory`, `AuditScores` and
`AuditReportV1` are exported from `astro-aeo`, and the report wire format ships as
`astro-aeo/audit-report.schema.json`. Every existing build diagnostic, validator, sitemap and schema
graph `code` is registered unchanged as a `ruleId` with a category, a usual severity and a help link
into the new `docs/rules.md`. The advisory `astro-aeo-readiness-v1` score weighs an error at 15 and a
warning at 5, caps one rule at 30 points per category, and never affects an exit status. The
`validate` command and its JSON output are unchanged.

Add `astro-aeo audit [distDir|URL]`. It runs every `validate` check and adds site-wide rules for
broken internal links and anchors, duplicate titles, descriptions and canonicals, Markdown companion
quality, JSON-LD validity and hreflang targets, and it reads the build's private diagnostics and
ownership manifests when they are present. Reports render as `terminal`, `json`, `sarif`, `html`,
`markdown`, `github` or `junit` from one deterministic `AuditReportV1`, with `--output`, `--fail-on`,
and `--no-score`. A URL target is crawled anonymously within an origin allowlist, bounded by
`--max-pages`, `--timeout`, `--concurrency`, five redirects and a 5 MiB body cap. Exit codes are `0`
pass, `1` findings at or above the gate, and `2` for a bad invocation or an unreachable target.

`validation.onBuild: 'recommended'` now also gates on the audit rules a build can answer from its page
model. With the default `failOn: 'error'` the one new blocking rule is `markdown-empty`, a Markdown
companion with no text. `'artifacts'` and `'off'` are unchanged, and so is `validate`.

### Deployment: doctor, fix and the GitHub Action

Add `astro-aeo doctor [projectDir]`, which reports how a project is set up to deploy as `configured`,
`missing`, `conflicting` or `unverified`. Local files never earn `configured`: `--url <page>` probes the
deployment anonymously with the same Accept contract the middleware and edge handlers are tested
against, and what the deployment does replaces what the files suggest.

Add `astro-aeo fix [projectDir]`, which makes a static host serve `.md` companions as
`text/markdown; charset=utf-8` by editing `public/_headers` (Cloudflare Pages, Netlify), `vercel.json`
or `render.yaml`, keeping everything else in the file. It is a dry run unless `--write`, backs the
original up under `.astro/aeo-backups/`, is a no-op the second time, and refuses ambiguous providers,
malformed documents, competing rules, symbolic links and paths outside the project. nginx, Apache, Node,
Workers and Deno get a printed snippet. `yaml` becomes a runtime dependency for the `render.yaml` edit
alone and is loaded on demand.

Add a composite GitHub Action at the repository root that audits a build or a URL, uploads SARIF to code
scanning, and reports the exit status after the upload.

Fix a build failure on multilingual sites: the inferred site-wide `WebSite` entity took `inLanguage`
from each page, so two Astro i18n locales conflicted in the merged site graph
(`schema.scalar-conflict`). The shared entity now carries no language on a multilingual site; every
`WebPage` keeps its own, and single-language output is unchanged.

### Static edge negotiation

Add opt-in static edge negotiation for sites without an adapter. `cloudflareEdge()`, `netlifyEdge()` and
`vercelEdge()` (from `astro-aeo/edge/cloudflare`, `/netlify` and `/vercel`) make the build emit
`/.well-known/astro-aeo-edge-v1.json`, listing only the companions it really emitted, and
`createCloudflareHandler()`, `createNetlifyHandler()` and `createVercelHandler()` negotiate from it in
the host's edge layer with the same rules as the Astro middleware: `GET` and `HEAD`, exact routes,
Markdown only when it strictly outranks HTML, `303` in redirect mode, `Vary: Accept` on every listed
route, and the unmodified HTML response whenever the manifest or a companion is missing, malformed or
stale. `astro-aeo/edge` exports the manifest type and the shared decision function. The plugin is
rejected when the project has an adapter, renders a page on demand, or sets `markdown.negotiation` to
`'off'`. The Cloudflare handler is tested in workerd; no handler has been verified on a deployed provider.

Every build now also writes the private `.astro/aeo-cache/deployment-v1.json` (mode `0o600`) with the
output mode, adapter name, base, build format, trailing slash, negotiation mode, edge provider and an
ownership digest. It contains no path and no secret. This private deployment record does not itself
change public artifacts.

### Starlight

Add `astro-aeo/starlight`, a Starlight plugin (`@astrojs/starlight` 0.32 or newer, an optional peer).
`starlightAeo()` registers the integration itself, publishes each docs page's authored Markdown with
asides, tabs and cards as labeled sections, appends previous and next links, and can add a minimal
`TechArticle` entity. MDX it would have to evaluate falls back to the rendered `.sl-markdown-content`
region with the new `authored-source-fallback` diagnostic. An explicit `<AeoPage>` always wins, and the
inferred source is emitted only during collection and removed before anything is written or served.

Fix request-time ownership for catch-all pages. The dots of a rest parameter were read as a file
extension, so a project or integration page at `/[...slug]` rendered on demand owned every `.md`
companion and text artifact path, and those requests answered a bodyless `404`. A rest-parameter page
is now treated like any other generic dynamic page; `/[...slug].json` and dynamic endpoints still own
their paths.

Stop reporting `metadata-conflict` for repeated `<meta name="generator">` tags, which Astro and a
framework built on it each add.

### Content, CMS and versions

Add `astro-aeo/content` with `contentPage`, `contentDescriptor`, `defineContentCatalog` and
`defineCmsAdapter`. They build `<AeoPage>` props and page catalogs from content-collection entries and
headless CMS records, stay loadable by Node, and load through the existing catalog failure isolation.
CMS pages always carry `source.kind: 'cms'` and the source path `cms:<name>:<id>`.

Add `createTechArticle()` to `astro-aeo/schema`.

Add an optional `version` label to `PageDescriptor`, `defineAeoPage`, `AeoPageRecord`, plugin page
records and corpus manifest page entries. It is metadata only; a site without versions produces the same
bytes as before, and an invalid label is ignored with `catalog-invalid-version`.

`defineAeoPage()` is now typed consistently: its JSDoc return type matches the declared `AeoPageProps`.

### Internal

- Run the complete release gate, including performance ceilings, in a read-only, manual W1-Test job
  before tagging. Publication remains exclusive to the strict tag workflow.

- Avoid serializing and reparsing the cleaned content subtree during Markdown conversion. A normalized
  DOM clone preserves selected-root semantics, source labels, and existing Markdown output.

- Documented the plugin `cache: { pure, version }` declaration. It is a build/runtime parity check,
  not a cache: a runtime module whose hooks or declarations differ from the build fails to load and
  its stages isolate, and every hook still runs on every build. Wiring declarations into the
  processing cache remains deferred until a benchmark shows plugin hooks dominating a warm build.
- Covered the dispatcher's cache-declaration validation and its runtime manifest projection, which
  had no tests.

### Package size

Benchmark regression explanation: against the committed 1.3 baseline the published package grows from
272,377 to about 355,650 packed bytes (about 31 percent) and from 1,106,331 to about 1,375,031 unpacked
bytes (about 24 percent; about 18 percent over 1.3.1). 1.4 ships the audit engine with seven report
formats, the doctor and fix commands, the content and Starlight helpers, and three static edge handlers
as new source files. All of it is opt-in and none of it is imported by the integration entry or the
runtime middleware: the Node and Cloudflare bundle comparisons in the same report show no regression,
and startup, memory and request overhead stay under their unchanged ceilings. The accepted tradeoff is
install size for features that need no additional package.

## 1.3.2

### Patch Changes

- c8fa815: Serve development artifacts on projects that redirect their own `/404`. Astro resolves a redirect
  route in its routing layer, before middleware dispatch, so a configuration such as
  `redirects: { '/404/': '/error/' }` answered `llms.txt`, `llms-full.txt`, `robots.txt`,
  `/.well-known/domain-profile.json`, `/llms/manifest.json`, and every `.md` companion with a 301
  instead of reaching Astro-AEO at all. `astro dev` now injects the same fallback routes an adapter
  build already receives for those projects, so the artifact paths have a concrete match. Any other
  `/404`, including none, dispatches middleware on its own and nothing is injected, so development
  servers that already worked are untouched.

  Two behaviors follow for the affected development servers: an unclaimed `.md` path returns a
  bodyless 404 rather than reaching the 404 route, and a companion whose page is prerendered is
  rendered through a loopback request, because Astro forbids an on-demand route from rewriting to a
  prerendered page. A rewrite the loopback rescued is no longer reported as a rewrite failure, for a
  companion and for a corpus page alike, since nothing was dropped. A loopback that never loaded at all
  still names its cause in the terminal rather than leaving every companion of a prerendered page to
  404 silently. Development servers with an adapter gain the same companion fix, where the forbidden
  rewrite previously produced a 404.

  Build output, adapter builds, and server-output promotion are unchanged: a build without an adapter
  still injects nothing, and projects that saw a 301 on `llms.txt` or a `.md` companion in development
  were never affected in production.

  One combination is not covered on Astro 6 and older: a project that also sets
  `trailingSlash: 'always'`. Those versions derive a dynamic route's trailing-slash pattern from the
  project configuration alone, so the injected `.md` catch-all matches `/about.md/` and not
  `/about.md`, and the redirect keeps answering the slashless spelling. The exact artifact paths are
  fixed on every supported Astro, and Astro 7 exempts dynamic endpoint patterns with a file
  extension, so companions work there as well.

- d269d3f: Stand down from injecting a runtime fallback route for an exact artifact path the project already
  routes itself. Astro exposes `injectRoute` only before any route is resolved and has no
  `removeRoute`, so a project page at `src/pages/llms.txt.ts` previously ended up competing with an
  injected route for the same path: Astro warned that a static route was defined twice, and the
  injected route could win the match and answer its bodyless 404 in place of the project's response.
  Injection now checks the project's page files for that one path and skips it, covering every
  supported page and endpoint extension in both the `llms.txt.ts` and `llms.txt/index.ts` spellings.

## 1.3.1

A correctness release that clears the full review backlog raised against 1.3.0. There are no new
features and no configuration changes. Every fix below lands with a test that fails without it.

### Behavior changes worth reading before upgrading

- On multilingual sites, `corpus.index.sections` path rules are now evaluated against the
  locale-relative pathname. A page served at `/de/blog/post` under locale `de` matches as
  `/blog/post`, so one rule applies inside every locale. If you wrote locale-prefixed rules
  against 1.3.0, drop the prefix. Single-locale sites are unaffected, and predicates still
  receive the page with its full `pathname`.
- Static gzip corpus siblings now pin the OS byte alongside MTIME, XFL and the flag byte, so a
  rebuild produces different bytes than 1.3.0 for the same content. The artifacts are
  deterministic across platforms for the first time; `astro-aeo validate` enforces the exact
  header.
- A URL map whose `outputFilepath` lands inside `public/` warns again before overwriting the
  committed file. The warning was lost in 1.2 when the deferred writer became the production
  path, and the overwrite happened silently.
- IndexNow submission never ran in 1.3.0 on Node 20 or newer, which is every supported
  environment. The DNS-pinning transport answered Node's lookup with the legacy single-address
  signature, and the happy-eyeballs connect path (`autoSelectFamily`, on by default since Node 20)
  rejected it, so every HTTPS call in the IndexNow path failed. Under the default non-strict
  policy `astro-aeo indexnow submit` warned and exited 0 without submitting, so the command looked
  like it succeeded. If you enabled IndexNow on 1.3.0, assume no submission ever landed: after
  upgrading, run prepare and submit again to notify the engines about everything published since.
  Any `NODE_OPTIONS=--no-network-family-autoselection` workaround can be removed.

### Correctness

- Answer both lookup contracts from the IndexNow DNS-pinning transport. Node's happy-eyeballs
  path asks with `all` set and expects an array of `{ address, family }`; the legacy path expects
  `(address, family)`. The transport now replies in whichever form was requested. Which address is
  resolved, vetted, and pinned is unchanged, so the SSRF protection is untouched, and the transport
  is now covered end to end through Node's real connect path instead of only through fakes.
- Reserve singleton and generated section slugs globally, so a crafted section title can no
  longer produce two chunks at one pathname.
- Keep IndexNow state advancing when the processing cache is merely disabled. `cache.enabled:
false` previously reported the cache as read-only and silently stopped IndexNow entirely.
- Reject an unresolved locale group that shares `auto` mode with concrete locales instead of
  publishing a `/null/` path. The guard now reads the same complete locale set that selects the
  corpus topology, so a multi-origin `auto` build can no longer publish a `/null/` directory.
  The shared global artifact is claimed using the complete active-locale count, and per-locale
  companion token counts are keyed by locale.
- Select each locale's own homepage under `corpus.full.mode: 'index'`.
- Resolve rendered `hreflang` against the served URL rather than the canonical URL, canonicalize
  decoded and percent-encoded catalog pathnames into one page identity so overlays apply, and
  fail runtime corpus plans on hreflang validation errors as the build already did.
- Treat prerendered companion lookups as header-unavailable end to end, guard a non-array
  catalog `alternates` value, pass the configured site into development `getStaticPaths()`
  evaluation, freeze plugin alternates handles, and compare runtime cache versions trimmed.

### Development server

Two dynamic route patterns that overlap, such as a `src/pages/[category]/` route with no entries
alongside `src/pages/[...slug].astro`, broke every in-process rewrite to the shadowed route in
`astro dev`. Astro's `findRouteToRewrite` commits to the first route whose pattern matches, and its
only way to reject a route that matches without producing the path reads `route.distURL`, which is
populated only while a build writes files. Ordinary requests and the build were unaffected, but
every page behind the shadowed route silently vanished from `llms.txt`, `llms-full.txt`, and the
schema corpus, and its `.md` companion returned an empty 404 with nothing written to the terminal.

- Failed internal rewrites are recorded instead of discarded. Development warns once per server,
  naming the first affected path, how many others followed, and the cause, and answers an affected
  `.md` request with that reason rather than an empty 404. Production still fails closed, and its
  responses are unchanged.
- Development recovers the page by re-requesting it from the address Astro reported at startup, so
  the corpus and companions stay complete. This is reached only after an in-process rewrite has
  already failed, only for renders that were already anonymous, and it is never present in a
  production or adapter bundle.
- The two development discovery warnings no longer suppress each other. A project with both an
  on-demand dynamic page and `pages.devDynamicDiscovery: false` previously heard about only the
  first of the two.

### Security and validation

- Confine every IndexNow private-state read and write canonically inside the project root, before
  any directory is created, so a symlinked `.astro` or `aeo-cache` can neither redirect queue,
  acknowledgment, or progress data nor materialize directories outside the project. Symlinked
  state files are rejected outright.
- Apply the `keyLocation` prefix check to the decoded, canonicalized pathname and reject encoded
  path separators outright.
- Drop current, acknowledgment, and pending state for origins no longer present in the prepare
  input, with a warning, instead of re-preparing them under the input-wide key and mode.
- Reject localhost, loopback, link-local, and private-address IndexNow origins at configuration
  time, including the fully qualified trailing-dot spellings such as `https://localhost.`, and
  reject whitespace-only or NUL-containing key paths in the published JSON schema.
- Compare the `keyLocation` prefix against the decoded, canonicalized directory, so a key location
  containing a legal escape such as `%20` no longer rejects valid URLs beneath it.
- Carry the complete eligible-origin set into the IndexNow prepare input. Scoping retained cache
  state against the per-origin overrides alone discarded every URL for an Astro i18n domain that
  had no explicit override. `astro-aeo indexnow prepare --source config` recomputes that set from
  the configuration it just loaded, so an origin retired since the build, including an i18n domain
  that never carried an override, is dropped with a warning rather than inheriting the
  input-wide key and submission mode.
- Recognize percent-encoded locale prefixes when computing the locale-relative pathname, so
  section rules and homepage selection work for locales with non-ASCII characters.
- Pass request-header availability through every runtime response path, including plugin artifacts
  and error responses, so prerendered routes never read Astro's blanked request headers.
- Treat robots `Sitemap:` and `# llms.txt:` references as external whenever the local origin
  cannot be proven, rather than failing on an absent local path.
- Percent-encode discovered corpus path segments so encoded robots references match non-ASCII
  locale artifacts.
- Accept `@astrojs/sitemap` `customPages` URLs, so a valid sitemap is still aliased and
  advertised.
- Reject XML comment content ending in a hyphen in strict sitemap parsing.

### Internal

- One canonicalizer and one BCP 47 normalizer for the whole package. IndexNow digests now use the
  validating `canonicalJson`, and the sitemap parser and corpus validator share the build's
  `canonicalLanguage` instead of their own weaker copies.
- A malformed renderer export throws a distinct error, so the build diagnostic names the contract
  violation. An arbitrary import failure stays suppressed because its message can embed paths.
- Removed the unused plugin `cacheIdentities()` API. Plugin cache declarations still gate
  build/runtime consistency; wiring them into the processing cache is planned separately.
- Closed six tests that could not fail, covering the renderer cache guard, five strict sitemap
  findings, IndexNow network-error retries, sitemap alias preservation, adapter build log capture,
  and adapter response-stream errors.

## 1.3.0

Astro-AEO 1.3 adds deterministic multilingual discovery and incremental processing while keeping
ordinary single-locale 1.2 output bytes unchanged.

This release also consumes the stabilized 1.2 patch contracts: canonical URL bases, semantic
graph reconciliation, aligned artifact ownership, exact-path validation, and corrected public
schema IDs.

Benchmark regression explanation: The package and integration bundles grow because 1.3 ships a
dependency-free multilingual planner, strict XML and corpus validators, processing cache, frozen
crawler registry, and failure-safe IndexNow CLI on top of runtime-safe semantic reconciliation.
The measured package remains below the updated 1.3 safety ceiling, and all absolute bundle,
startup, memory, and request ceilings remain enforced.

### Highlights

- Added automatic enumeration of prerendered `getStaticPaths()` routes in development corpora.
  Stable `startup` discovery uses Astro's public route hooks, while opt-in experimental `hot`
  discovery also tracks dynamic route-file additions and deletions through Astro's private route
  module.
- Added one shared build/runtime corpus planner with `auto`, `global`, `locale`, and `both`
  multilingual topologies, normalized BCP 47 languages and alternates, small token-budgeted
  corpora, section chunks, versioned manifests, custom tokenizer fallback, and deterministic
  static gzip siblings.
- Added content-addressed processing reuse under `.astro/aeo-cache`, restrictive private-state
  permissions, process-safe locking, clean-output restoration, and atomic ownership/state commits.
- Added strict sitemap index and shard validation plus manifest-first `astro-aeo validate` checks
  for locale families, hashes, token counts, aliases, and gzip bytes.
- Added frozen crawler classifications, four RFC 9309 policy presets, explicit Content Signals,
  and two-phase IndexNow prepare/submit commands with public, private, and stateless ledgers.
- Extended page, catalog, renderer, plugin, tokenizer, manifest, and runtime declarations without
  changing the frozen `ResolvedAeoConfig` compatibility type.

### Correctness and safety (review backlog)

- Aligned the JSON schema for `discovery.indexnow[].origin` with runtime validation by
  rejecting non-443 ports, and covered remaining renderer cache-declaration rejection cases.
- Kept a leading thematic break separate from a following setext heading in Markdown block
  planning, preserving both blocks in generated corpora.
- Scoped corpus manifest chunk links by locale, so two pages sharing a pathname across locales
  are no longer credited with each other's chunks.
- Stopped writing a `.md` companion for a catalog page published on another origin. Companions
  are written into this build's own namespace, so two catalog origins sharing a pathname claimed
  the same file under one owner and the later write silently replaced the earlier one. The new
  `catalog-foreign-origin-companion` diagnostic reports each skip.
- Kept the corpus with request-time middleware whenever more than one origin is configured. A
  single emitted corpus is planned against the configured site only, so it cannot be correct for
  every host a multi-domain deployment answers on.
- Corpus ownership ([#8](https://github.com/ZAAI-com/Astro-AEO/issues/8)): `llms.txt` and
  `llms-full.txt` are handed to request-time middleware only when one of the project's own page
  routes renders on demand. Astro-AEO injects `prerender: false` fallback routes for every adapter,
  which promotes the build to server output, and the previous rule read that promotion back as
  proof that a server was required. A fully prerendered site with an adapter silently emitted no
  corpus at all. The `dynamic-routes-unindexed` diagnostic follows the same ownership decision, so
  it no longer asks a prerendered project for a `pages.catalogs` module it does not need. Once the
  build owns those paths the runtime declines them, along with the schema graph and map, so a
  deployment that reaches the application before its static files cannot answer with a shorter
  corpus than the one on disk. Verified against real workerd through a new static Cloudflare
  adapter fixture.
- Request-state diagnostics: the request-time corpus `503` reports an unrecognized Astro request
  state instead of naming a version range the middleware cannot observe, and the anonymous corpus
  session derives its runtime mode from the build command rather than from a pipeline field Astro 7
  removed.
- Manifest truthfulness: companion-less pages publish nullable `markdownUrl` / `tokenCount` /
  `hash`; companion hashes and token counts match the bytes from `renderMarkdownDocument`.
- Corpus topology: dependent claims (aliases, gzip, manifest) follow ownership decisions; the
  corpus manifest drops artifacts that lost arbitration (and their entries from every page's
  chunk list) or is skipped with a `corpus-manifest-skipped` warning when a locale canonical
  artifact was lost; runtime fallback routes cover small, manifest, locale, alias, and chunk
  paths on manifest-based adapters.
- IndexNow safety: `keyLocation` directory scope is enforced at submit; response limits and queue
  writes stay compatible with generated state; `IndexNowInvocationError` exits 2.
- IndexNow removals are withheld whenever a build could not see every page, which now covers
  rejected catalog descriptors, failed plugin hooks, and pages whose built HTML could not be read,
  not only a catalog that failed to load. Previously such a page was still live but read as a
  removal, which submitted it and deleted the URL from the acknowledgment ledger. Additions and
  changes are queued as usual in that build rather than being suppressed alongside the removals,
  and a build that cannot write its private state no longer publishes a state manifest whose digest
  the pending queue does not match. An unreadable page now reports `page-html-unreadable` instead
  of only logging.
- Locks: stale processing-cache and IndexNow lock reclamation runs under a dedicated
  `${path}.reclaim` mutex, so the validate, unlink, and re-claim sequence is exclusive and two
  contenders can never both unlink the other's replacement; ownership checks on release remain.
- Sitemap: legal non-declaration processing instructions (for example `xml-stylesheet`) validate
  and their targets are name-checked, so `<?1bad?>` or `<?a:b:c?>` are rejected; query strings
  remain part of sitemap URL identity; XML-only whitespace (space, tab, CR, LF) is the mixed-
  content standard, so an NBSP inside `<url>` is reported instead of trimmed away.
- Robots: `Content-Signal` is emitted inside each user-agent group; locale-only indexes do not
  advertise a root `/llms.txt`.
- Runtime edges: page lifecycle failures become corpus-plan errors; catalog locale metadata reaches
  plugin handles; Astro 7.2 one-argument FetchState is supported; loopback origin trust stays
  development-only (Astro 5 and 6 projects on `@astrojs/node` need
  `security.allowedDomains` so the deployed request keeps its real `Host`); encoded locale
  pathnames resolve consistently.
- Prerendered pages no longer read request headers, which Astro warns about. HTML enrichment and
  marker redaction still emit fresh ETags, while Accept negotiation and conditional requests remain
  available for on-demand routes.
- The development on-demand dynamic-route warning is emitted exactly once. With
  `pages.devDynamicDiscovery: 'hot'` the generated loader owns the message, because only it sees
  routes added after the last route resolution, and its guard lives on the development process so a
  re-executed loader stays quiet.
- Multi-domain corpus topology: the build filtered its pages by the site origin before handing them
  to the shared planner, which already applies that filter internally and separately needs the
  complete set to choose a topology. The build therefore saw one locale under `i18n.domains` and
  reserved a legacy root `/llms.txt` instead of the locale families and root language directory that
  middleware serves. Request-time output was never affected; ownership arbitration, stale-output
  removal, and the recorded claim set were.
- Catalog origins reach the build: a descriptor naming another configured host kept that host at
  request time but silently inherited the primary site origin during a build. Descriptor origins now
  survive collection, and an origin the project is not configured for is excluded with a
  `catalog-unconfigured-origin` diagnostic, matching the runtime loader.
- Reachable hreflang canonical conflicts: `hreflang-canonical-conflict` compared a page found by its
  canonical URL against that same URL, so it could never fire, and an alternate naming a local
  page's non-canonical URL was reported nowhere. Local pages are now indexed by their served URL as
  well, and pages that declare no canonical URL are checked through their served URL instead of
  being skipped. A target that declares no canonical URL is still never called non-canonical.
  Reciprocity is a map lookup rather than a scan over every page, which removes a quadratic cost
  from both builds and request-time corpus renders.
- Development corpora carry the dev-preview banner in every non-single-locale topology. The note
  previously reached only the legacy root `llms.txt` and `llms-full.txt`; grouped, locale, and
  small corpora now match those bytes, chunk files stay note-free because they open with a page
  heading, and the note is budgeted against `corpus.small.maxTokens`.
- Multi-line Setext headings stay indivisible. A paragraph run whose last line is an `===` or
  `---` underline is classified as one heading instead of being split at the line the old
  one-line lookahead stopped scanning.
- Sitemap namespace maps are copied only on declaration, so a per-element `xmlns:xhtml`
  declaration no longer leaks into a sibling `<url>` entry.

### Upgrade notes

- Adapter projects whose page routes are all prerendered now receive build-time `llms.txt` and
  `llms-full.txt` containing every `getStaticPaths()` result, where 1.2 emitted nothing and left
  the paths to middleware. Projects with at least one on-demand page route are unchanged. If you
  relied on the request-time corpus for a fully prerendered adapter build, the emitted file is
  served first by every supported adapter and is strictly more complete. A deployment that mounts
  the Astro handler ahead of its own static handler, such as `@astrojs/node` in middleware mode,
  now receives `404` on those paths rather than a silently shorter corpus. Serve static output
  first.
- `hreflang-canonical-conflict` is reachable for the first time and is an `error`, so with the
  default `validation.onBuild: 'artifacts'` and `validation.failOn: 'error'` it can fail a build
  that previously passed. It fires when a page's `hreflang` alternate names a local page by a URL
  that is not that page's canonical. Point the alternate at the canonical URL, or lower
  `validation.failOn`.
- `pages.devDynamicDiscovery` defaults to `'startup'`; select experimental `'hot'` for route-file
  HMR or `false` to retain catalog-only development enumeration. Catalogs remain necessary for
  on-demand and external inventories and can overlay automatic paths with authored metadata.
- Article documentation now recommends Google-preferred ISO 8601 datetimes with timezone
  information while clarifying that bare Schema.org dates remain valid and authored values pass
  through unchanged.
- New corpus files, gzip, crawler presets, Content Signals, and IndexNow are opt-in. One implicit
  locale keeps the legacy root corpus bytes. Multilingual `auto` moves canonical locale families
  under `/<locale>/`; use `global`, `locale`, or `both` for another published topology.
- Enabled project-root URL maps once again replace their configured output on every successful
  build, restoring the behavior from before 1.2.0. The replacement remains part of the atomic
  artifact transaction.
- `.astro/aeo-cache` may contain derived page content and must remain uncommitted and protected as
  sensitive build state. CI deployments using IndexNow must transfer the pending and
  acknowledgment directory between prepare and submit jobs.
- Runtime serves logical corpus artifacts but does not precompress gzip. Hosting transport remains
  responsible for runtime compression.
- Crawler presets and Content Signals express preferences only. They are not access control and do
  not guarantee crawler compliance.
- Astro 7.3 needs no code change. Two consumer-facing notes were added to the README: a hand-written
  `astro/fetch` Cloudflare entrypoint must call `finalize(state, response)` so cookies merged during
  a direct `.md` rewrite still reach the client, and Astro's `memoryCache()` now skips responses
  carrying `Vary: Cookie` or `Vary: *`, which negotiated responses do not.

## 1.2.0

Astro-AEO 1.2 completes the universal representation work and adds deterministic semantic
publishing through one shared build/runtime pipeline.

### Highlights

- Added edge-safe `astro-aeo/schema`, including pure graph creation, merge, deduplication,
  reference validation, deterministic XSS-safe serialization, `schema-dts` vocabulary types, and
  dedicated builders for the 17 initial Schema.org types.
- Added `AeoHead` for complete metadata and one managed JSON-LD graph. Global graph injection is
  enabled by default, while explicit `AeoHead` output remains available when global injection is
  disabled. Authored JSON-LD is inspected but never rewritten.
- Expanded `AeoPageRecord` into the serializable page, source, representation, entity, directive,
  and diagnostic model shared by builds, runtime, plugins, and manifests. The smaller `AeoPage`
  predicate type and the existing flat record mirrors remain compatible through 1.x.
- Added importable Markdown renderers and the explicit `astro-aeo/mdx` and
  `astro-aeo/defuddle` optional adapters. MDX is parsed without evaluation, and Defuddle is forced
  into synchronous, local-only extraction with no network fallback.
- Published plugin API v1 with all eight lifecycle stages, immutable inputs, isolated failures,
  strict JSON runtime options, exact artifact claims, and safe lazy page access. The semantic
  graph implementation uses the same dispatcher.
- Added opt-in, experimental `/schema/graph.jsonld` and `/schema/schema-map.xml` corpus outputs as
  an atomically owned pair. These files are Astro-AEO-specific discovery aids, not standardized
  Schema.org or Google discovery formats.

### Upgrade notes

- `schema.autoInject` now defaults to `true`, so upgrading adds managed JSON-LD to eligible pages
  with stable canonical URLs. Set `schema: { autoInject: false }` to restore 1.1 HTML behavior;
  this does not disable an explicitly rendered `AeoHead`.
- The richer required `AeoPageRecord` is an accepted TypeScript compatibility exception. Existing
  flat runtime and type mirrors remain available and deprecated through 1.x.
- Artifact ownership now defaults to project routes and `public/` files. Core output may replace
  one only when its exact normalized served pathname is listed in `artifacts.replace`; plugin
  artifacts use per-claim `replace: true`. Duplicate generated claims emit neither claimant.
- Configuring an Astro adapter authorizes injected on-demand fallback routes for `.md` and enabled
  runtime artifacts. This can turn an otherwise static adapter build into server or hybrid output.
- `schema-dts` is a direct dependency. `@mdx-js/mdx` and `defuddle` are optional peers and have no
  effect unless their adapters are explicitly registered.

### Reliability and security

- Build output now passes through staged graph, artifact, ownership, and threshold validation
  before atomic commit. Ownership manifests permit stale cleanup only for unmodified files proven
  to have been written by Astro-AEO.
- Semantic graph validation now preserves each page's canonical base and the configured Astro
  base path, reconciles plugin graph replacements with the managed JSON-LD script, and rejects
  malformed nested JSON-LD fields before serialization.
- Build and runtime ownership now agree for Markdown companions, runtime-only artifacts, catalog
  pages, homepage plugin handles, replacement claims, and sitemap cleanup. Recommended validation
  includes page-local findings before the artifact transaction commits.
- Managed HTML edits use targeted ranges, preserve unrelated authored bytes, and strip internal
  page/head markers even when validation aborts. Diagnostics omit content, entity values, plugin
  payloads, marker data, secrets, and thrown values.
- Runtime artifacts reuse the core `GET`/`HEAD`, ETag, conditional request, cache, path-safety, and
  ownership behavior. Vercel and Netlify fallback routing now reaches Astro-AEO before provider
  404 handling.
- MDX adapters discard active authored elements before component mappings, plugin runtime options
  are cloned into the resolved configuration, and schema diagnostics distinguish unsafe URLs from
  relative URLs that require `documentCanonical`.
- Canonical attributes decode HTML entities, source kinds use one shared inference policy, runtime
  plugin option omission remains distinct from `null`, and exact artifact path validation is
  aligned between startup and the published configuration schema.
- Secure live corpora continue to require Astro 6.3 or newer. Astro 5 and Astro 6.0 through 6.2
  return `503` with `Cache-Control: no-store`; direct Markdown, negotiation, static corpora, and
  non-corpus behavior remain supported.
- Benchmark regression explanation: The Node integration bundle grows by about 17 percent raw and
  15 percent gzip because runtime-safe semantic graph reconciliation and fail-closed plugin
  pathname validation now ship in the consumer server bundle. This is the accepted cost of
  preserving authored JSON-LD and matching build/runtime ownership behavior; all absolute bundle,
  startup, memory, and request ceilings remain enforced.

## 1.1.0

Astro-AEO 1.1 makes configuration clearer, improves Markdown quality, and brings consistent,
secure request-time behavior to development and adapter deployments.

### Highlights

- Configuration is now organized by output under `site`, `pages`, `markdown`, `corpus`, and
  `discovery`. The [migration guide](README.md#migrating-from-10) maps every 1.0 key, and running
  `AEO_PRINT_MIGRATION=1 astro build` prints a paste-ready config from the options a project uses.
- [Markdown extraction](README.md#extraction) now uses a real DOM, supports ordered content roots,
  removable chrome, and HTML-preserving selectors, and retains structures and accessible names
  that the previous conversion could lose.
- Pages built from Markdown can preserve their authored source with
  [`AeoPage` and `defineAeoPage`](README.md#giving-a-page-its-own-source). Standalone Markdown
  routes also carry their original source into server bundles.
- [Page catalogs](README.md#dynamic-routes-and-catalogs) can add data-generated routes that Astro's
  route list cannot discover, so eligible routes receive companions and appear in corpora.
- [Content negotiation](README.md#content-negotiation) can return Markdown at a page URL or redirect
  to its `.md` companion when Markdown is explicitly preferred on an on-demand route.
- Live `llms.txt` and `llms-full.txt` generation renders known pages serially and limits work
  with `corpus.runtime.maxPages`, which defaults to 50 and returns `503` instead of partial output
  when exceeded.
- [Sitemap handling](README.md#sitemap) now has `auto`, `external`, and `disabled` modes, with its
  alias and `robots.txt` advertising tied to sitemap output that actually exists.
- New serializable page, catalog, source, extraction, and diagnostic types support integrations and
  tooling. The release also exports `astro-aeo/extract`, `ResolvedAstroAeoConfig`, and the
  committed [configuration schema](schema/astro-aeo.schema.json).

### Upgrade notes

- Every 1.0 configuration key remains supported until 2.0 and produces the same output as its
  canonical replacement. If both spellings set the same option to different values, the build now
  stops and names the conflict instead of choosing silently.
- Relative links and image sources in generated Markdown now resolve against the page's canonical
  URL. The improved extraction also deliberately changes Markdown where older output lost
  structure or accessible names; other renderer formats remain stable.
- `ResolvedAeoConfig` is deprecated and frozen at the 1.0 shape. Type consumers should move to
  `ResolvedAstroAeoConfig`; this is a type-only change.
- Live request-time corpora require Astro 6.3 or newer so each rendered page can use disposable
  request state. Astro 5 and Astro 6.0 through 6.2 fail closed with `503`; build artifacts and
  direct authenticated `.md` requests remain supported.

### Reliability

- One Astro middleware now serves direct companions, text artifacts, and negotiated Markdown in
  development and adapter deployments. Direct `.md` rewrites pass through application middleware
  so authentication applies, while statuses, redirects, cache policy, `HEAD`, conditional
  requests, and non-HTML responses are preserved.
- A shared artifact writer now diagnoses collisions between Astro-AEO outputs, project routes,
  `public/` files, and existing destinations while preserving each output's established overwrite
  policy.
- Live corpora use serialized, anonymous in-process rewrites rather than Host-derived network
  requests. Caller credentials and shared caches are isolated, traversal is rejected, and internal
  source markers are removed before content is written or served.
- Benchmark regression explanation: The extraction, corpus, catalog, request-isolation, and
  response-hardening work adds about 17 percent packed and 18 percent unpacked to the portable
  package. The Node integration bundle grows by about 46 percent raw and 44 percent gzip because
  the request-isolation and response-hardening code ships in the consumer's server bundle. Every
  absolute package, bundle, startup, memory, and timing ceiling remains enforced.

## 1.0.0

### Changed

- First stable release. The configuration surface and generated outputs are considered stable under Semantic Versioning; no functional changes since `0.8.0`.

## 0.8.0

### Added

- `sitemap` support (default on): Astro-AEO now auto-wires the official `@astrojs/sitemap` integration when the feature is enabled, Astro `site` is set, and no sitemap is already registered. A late finalizer verifies the configured sitemap file before adding the `robots.txt` `Sitemap:` line, so filters, serializers, invalid options, or an empty site cannot leave a dead URL behind. The line defaults to `/sitemap-index.xml` and tracks `sitemap.options.filenameBase`. For a separately registered sitemap, repeat a custom `filenameBase` in Astro-AEO as the shared output-name hint; the other options remain owned by the user integration.
- `sitemapAlias` support (default on when a sitemap source exists): Astro-AEO byte-copies the generated sitemap index to a conventional `/sitemap.xml`, so SEO and uptime tools that probe that path resolve it instead of getting a 404. The alias never overwrites an existing build output, including files from `public/`, prerendered Astro endpoints, and other integrations. Configure via `sitemapAlias.outputFilename` (default `sitemap.xml`) and `sitemapAlias.sourceFilename` (default derived from `filenameBase`); opt out with `sitemapAlias.enabled: false`.

### Changed

- `@astrojs/sitemap` is now a runtime dependency. Astro-AEO deliberately keeps dependencies minimal, but sitemap generation is core to SEO/AEO and the official integration handles the hard parts (index splitting past 50k URLs, i18n alternates, `lastmod`); reusing it is the strong reason to add the dependency rather than re-implement the spec.
- `robotsTxt.includeSitemap` now has three states without adding a new option: omitted automatically verifies static output, explicit `true` forces the line for runtime-only sitemaps, and `false` suppresses it. User-registered sitemaps remain eligible when `sitemap.enabled` is false because that flag controls auto-registration only.
- Minimum Node is now 20.19.5 (raised from 20.3), pulled in by `@astrojs/sitemap`'s `sitemap` dependency.

## 0.7.0

### Added

- `robotsTxt.universalAllow` (default `true`): emit a leading `User-agent: *` / `Allow: /` group regardless of named allow/disallow groups, so a fully-open site that also names answer-engine bots keeps its catch-all. Suppressed automatically when `*` is already listed.
- Validator warning `robots-no-wildcard`: flags a `robots.txt` that names specific user-agents but has no `User-agent: *` group.
- Nested config-key validation: unknown keys inside `site`, `dotmd`, `llmsTxt`, `llmsFullTxt`, `urlMap`, `robotsTxt`, and `domainProfile` now warn (e.g. `robotsTxt.sitemaPath`), not just unknown top-level keys.
- `domainProfile.email`: routed into the schema.org profile by value shape (`http(s)` URL -> `contactPoint`, contains `@` -> `email`, otherwise `telephone`).
- README "Serving .md companions" section with `Content-Type: text/markdown; charset=utf-8` header config for Render, Netlify/Cloudflare Pages, Vercel, and nginx.
- Validator checks for page title length, missing image `alt` attributes, robots meta tags, Open Graph title and description length, absolute `og:image` URLs, and `twitter:card=summary_large_image`.
- Error-level validator finding `img-missing-alt`: `astro-aeo validate` now exits `1` when an indexable page has one or more `<img>` tags without an `alt` attribute. Use `alt=""` for decorative images.
- Advisory validator warning `robots-meta-missing`: absence of `<meta name="robots">` is still crawler-safe by default, but the validator now reports it for audit compatibility.

### Changed

- `robots.txt` no longer drops the universal `User-agent: *` group when `allow`/`disallow` name specific bots; the catch-all is controlled by `robotsTxt.universalAllow`.

### Deprecated

- `domainProfile.contact` is renamed to `domainProfile.email`. The old key still works but emits a deprecation warning.

## 0.6.0

Initial public release. Feature parity with Jekyll-AEO, plus Astro-only extras.

### Added

- `.md` companion pages generated from rendered HTML via Turndown.
- `<link rel="alternate" type="text/markdown">` injection with `auto`, `always`, and `never` modes.
- `llms.txt` and `llms-full.txt` following the llmstxt.org spec, with a configurable section engine (glob, RegExp, or predicate matchers) and a default-section fallback.
- `robots.txt` with allow/disallow bot policies, configurable sitemap path, `llms.txt` hint, and extra lines.
- `/.well-known/domain-profile.json` with `sameAs` support and site-URL fallback.
- URL map output (`docs/Url-Map.md` by default).
- JSON-LD components: `FaqJsonLd`, `HowToJsonLd`, `BreadcrumbJsonLd` (auto-derived), `OrganizationJsonLd`, `SpeakableJsonLd`, `ArticleJsonLd`.
- `astro-aeo validate` CLI with `--strict`, `--json`, `--quiet`, and `--base`.
- Dev-server preview: `robots.txt`, `domain-profile.json`, and `.md` companions served in `astro dev`, plus a static-route `llms.txt`.
- Git-based last-modified dates, with `article:modified_time` taking precedence.
- Per-page control via `<meta name="aeo" content="...">` and `respectNoindex`.
- Configurable title-suffix stripping and include/exclude path globs.
