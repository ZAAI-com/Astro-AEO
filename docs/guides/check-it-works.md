# Check that it works

Three checks, from quickest to most thorough. At the end you know that the build wrote its files for AI search, that they pass the audit, and that your host serves them as Markdown.

You need a site that builds with Astro-AEO (see [Your first build](first-build.md)). The first two checks take a minute, and the third needs the site deployed.

## 1. Look at the build folder

Build, then list the Markdown copies and the `llms` files in the build folder (the folder `astro build` writes, `dist`):

```bash
npm run build
find dist -name '*.md' -o -name 'llms*.txt' | sort
```

For the two pages of the [blog example](../../examples/blog/README.md):

```text
dist/blog/first-post.md
dist/index.md
dist/llms-full.txt
dist/llms.txt
```

Each page has one `.md` file, its Markdown copy (the feature pages call it the page's [companion](glossary.md#companion)), and `llms.txt` and `llms-full.txt` sit at the top of the folder. Open `dist/llms.txt`: every page you expect has a line.

- **A page is missing.** It is marked `noindex`, left out by an option, or it opted out: see [Which pages get a companion?](../../astro-aeo/src/content/markdown/README.md#which-pages-get-a-companion)
- **There are no such files at all.** A page that renders on demand (an [on-demand page](glossary.md#on-demand-page)) has no file: the server answers for it. Go to check 3.

## 2. Audit the build

```bash
npx astro-aeo audit
```

The audit reads the folder your last build wrote and checks it against the audit's rules: broken internal links, duplicate titles, thin Markdown copies, invalid structured data and more. For the same build:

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

- **Findings come first**, grouped by category. `x` marks an error, `!` a warning and `i` a note. The name in brackets is the rule ID, and the [rule reference](../rules.md) lists every rule with its usual severity, [`og-description-length`](../rules.md#og-description-length) among them.
- **Errors versus warnings.** An error fails the check, so the command exits with status `1`; a warning is advice and leaves the status at `0`, unless you run the audit with `--fail-on warning`.
- **Scores are advice.** They never change the exit status. A category shown as `unknown` or `not-applicable` could not be observed or does not apply, and stays out of the overall score.
- **The last line** has the totals and names the folder that was audited.

This build has no errors. Its two warnings say that the `og:description` of each page is shorter than 50 characters.

`npx astro-aeo validate` is the short check: fewer checks than the audit, with output that does not change between releases, for scripts that depend on it (see [When do I use validate, and when audit?](../../astro-aeo/src/commands/cli/README.md#when-do-i-use-validate-and-when-audit)).

The report formats, the scores and every flag are in [Audit](../../astro-aeo/src/commands/audit/README.md).

## 3. Ask the deployed site

The build folder shows what you ship. Only the deployed site shows how your host serves it, and many static hosts send a `.md` file as plain text or as a download. After you deploy, probe one page from your project folder:

```bash
npx astro-aeo doctor --url https://www.example.com/
```

`doctor` asks the site for the Markdown copy of that page and reports the content type it gets. It also asks for Markdown at the page's own address, which is the `negotiation` check (see "Sites with an adapter" below). Give it the final address of the page, because the probe follows no redirect. A site that serves Markdown answers with these two lines (shortened to the two checks that ask the site; from the [ssr example](../../examples/ssr/README.md), built and started on a local machine):

```text
  ok markdown-mime  configured   /index.md is served as text/markdown; charset=utf-8
  ok negotiation    configured   the deployment matches all 26 Accept cases for negotiation "response"
```

`ok` and `configured` mean that the deployment was asked and passed. On a site that has this turned off, the second line ends with `"off"`, and that is fine: the site answers every such request with HTML, as it should. The lines marked `??` and `unverified` are about your local files, which prove nothing about the deployment: see [What the statuses mean](../../astro-aeo/src/commands/doctor/README.md#what-the-statuses-mean).

When the host sends plain text, the first check reads (shortened to that check; from the blog build behind a local server that sends `.md` as `text/plain`):

```text
  !! markdown-mime  conflicting  /index.md answered HTTP 200 as "text/plain; charset=utf-8"
                                 run `astro-aeo fix --write` and redeploy
```

To make the same check by hand, ask for the headers of a `.md` address:

```bash
curl -I https://www.example.com/index.md
```

The answer should hold this line (shortened to it; the ssr example again):

```text
content-type: text/markdown; charset=utf-8
```

For a full report on the deployed site, give the audit its address: `npx astro-aeo audit https://www.example.com/` crawls the site and reports on the pages it serves (see [How do I audit a deployed site?](../../astro-aeo/src/commands/audit/README.md#how-do-i-audit-a-deployed-site)).

### When it says text/plain

When the content type is `text/plain`, or the file downloads, run `npx astro-aeo fix`. It shows the change to one file that makes Cloudflare Pages, Netlify, Vercel or Render send `.md` files as Markdown, and it writes that change only when you add `--write`. Then deploy again and repeat the check. For other hosts, such as nginx, it prints a snippet: see [How do I make my host serve `.md` as Markdown?](../../astro-aeo/src/commands/doctor/README.md#how-do-i-make-my-host-serve-md-as-markdown)

### Sites with an adapter

With an [adapter](glossary.md#adapter), the server answers `.md` requests and sets the content type itself, so there is nothing to fix. With the option `markdown.negotiation` turned on, a page that renders on demand also answers with Markdown at its own address when a request asks for `text/markdown`. That is [content negotiation](glossary.md#content-negotiation):

```bash
curl -i -H 'Accept: text/markdown' https://www.example.com/
```

For the home page of the ssr example (shortened to the status, two headers and the first line of the Markdown):

```text
HTTP/1.1 200 OK
content-type: text/markdown; charset=utf-8
vary: Accept

# Ledger: Live Inventory for Small Warehouses
```

A browser, or `curl` without that header, still gets HTML. A page that is built ahead of time does not negotiate: [Why does a prerendered page not negotiate?](../../astro-aeo/src/request/serving/README.md#why-does-a-prerendered-page-not-negotiate) says what a static site can do instead. The option and the `Accept` rules are in [How do I serve Markdown at a page's own URL?](../../astro-aeo/src/request/serving/README.md#content-negotiation)

## Keep it checked

Run the audit on every pull request, so a broken link or invalid structured data is found before it ships.

- **On GitHub**, the Astro-AEO action audits the folder your build wrote, uploads the findings to GitHub code scanning, adds a summary to the job and only then fails the job. The workflow lines are in [GitHub Action](../../README.md#github-action) on the front page, and the inputs and outputs in [GitHub Action](../../astro-aeo/src/commands/audit/README.md#github-action) on the audit page.
- **In any other pipeline**, run `npx astro-aeo audit` after the build step. It exits with status `1` when a finding is an error.

<!-- generated:numbers -->

## Numbers and proof

- **Rules:** 271 rules in 8 categories: 143 errors, 107 warnings and 21 notes. Each is in the [rule reference](../rules.md).
- **Where a rule is raised:** 159 by the audit of a build folder and 71 by the audit of a deployed site. A rule can be raised in both.
- **Report formats:** 7 (`terminal`, `json`, `sarif`, `html`, `markdown`, `github` and `junit`).

<!-- /generated:numbers -->

## Next

- [Deploy on your host](deploy.md): what each host needs to serve Markdown.
- [Troubleshooting](troubleshooting.md): what to do when a check on this page fails.
