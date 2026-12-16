# Doctor and fix: deployment checks

`astro-aeo doctor` reports what your project is set up to deploy and, with `--url`, what the deployment really does. `astro-aeo fix` makes a static host serve companions (the Markdown copy of each page, at the page's URL with `.md`) as Markdown, by editing one file.

Read this page before a first deploy, or when a `.md` address downloads as a file or shows as plain text. Both commands work with no configuration, and `fix` changes nothing unless you pass `--write`.

## Example

Static hosts often serve `.md` files as `text/plain` or as a download. Take a project that deploys to Netlify (it has a `netlify.toml`). After `astro build`:

```bash
npx astro-aeo doctor                       # what this project is set up to deploy
```

```text
  ?? build-facts    unverified   last local build: static output, no adapter, negotiation off
  -- markdown-mime  missing      public/_headers does not set the Markdown content type
                                 run `astro-aeo fix --write`
  ?? negotiation    unverified   the local build disables markdown.negotiation
                                 pass --url to verify that the deployment also leaves HTML requests unchanged
  ?? build-evidence unverified   local deployment and ownership evidence agree; deployed bytes remain unverified
  ?? artifact-ownership unverified   the build writer recorded no conflicting claims and preserved 0 externally owned artifact(s)
  ?? emitted-artifacts unverified   4 emitted artifact(s) checked locally: 0 missing or unsafe, 0 changed

astro-aeo doctor: 5 check(s) rest on local files only. Pass --url <page> to verify the deployment.
```

Each check is one line: a mark, the name of the check, its status, and what was found. An indented line below it is the hint. One check is `missing` here: nothing tells Netlify to serve `.md` as Markdown. `fix` shows the change it would make:

```bash
npx astro-aeo fix                          # dry run: shows the change
```

```text
astro-aeo fix: would create public/_headers (dry run, nothing written):

+ # astro-aeo:start markdown-mime
+ /*.md
+   Content-Type: text/markdown; charset=utf-8
+ # astro-aeo:end markdown-mime

Run again with --write to apply. The current file is backed up first.
```

To apply it:

```bash
npx astro-aeo fix --write                  # applies it, after a backup
```

It answers `astro-aeo fix: created public/_headers`. From then on `fix` answers `astro-aeo fix: public/_headers already serves .md as text/markdown. Nothing to do.`, and the line of `doctor` reads:

```text
  ?? markdown-mime  unverified   public/_headers serves .md as text/markdown
                                 local configuration only; pass --url to verify the deployment
```

## Check it works

After you deploy, probe one page of the site:

```bash
npx astro-aeo doctor --url https://www.example.com/   # and what the deployment really does
```

A check the deployment passes is marked `ok` and `configured`. Without `--url` no check reaches that status, because local files prove nothing about what is deployed.

## What the statuses mean

| Mark | Status | Meaning |
|---|---|---|
| `ok` | `configured` | verified against the deployment (only `--url` can say this) |
| `??` | `unverified` | the local files look right, which proves nothing about what is deployed |
| `--` | `missing` | nothing provides it; the hint says what to run |
| `!!` | `conflicting` | something contradicts it, locally or in the deployment |

`doctor` exits `0` when nothing is missing or conflicting and `1` otherwise. It exits `2` for a bad invocation, and for a `--url` probe that cannot reach the deployment or receives a page response that is not 2xx. `fix` exits `0` after a dry run, after a write and when there is nothing to do, and `2` when it refuses.

## Flags

Flags of `doctor`:

| Flag | Default | What it changes |
|---|---|---|
| `[projectDir]` | `.` | The project folder to check. |
| `--url <page>` | none | Also probes one deployed page. See [How do I check the deployed site?](#how-do-i-check-the-deployed-site) |
| `--dist <dir>` | the folder the last build recorded, else `dist` | The build folder (the folder `astro build` writes). See [The build folder and its ownership ledger](#build-output-and-ownership). |
| `--public-dir <dir>` | `public` | The public folder, where a `_headers` file lives. |
| `--provider <name>` | detected from the project's files | Checks the file of this host instead of detecting one. It takes the names `fix` accepts. |
| `--print` | off | Adds manual advice, without running or writing anything. See [Manual advice](#manual-advice). |
| `--json` | off | Prints the checks as a machine-readable report. |

Flags of `fix`:

| Flag | Default | What it changes |
|---|---|---|
| `[projectDir]` | `.` | The project folder to change. |
| `--write` | off | Applies the change. The current file is backed up under `.astro/aeo-backups/` first. |
| `--provider <name>` | detected from the project's files | `cloudflare`, `netlify`, `vercel` or `render`. With `nginx`, `apache`, `node`, `workers` or `deno`, `fix` prints a snippet. |
| `--service <name>` | none | Render only: the static site service to edit. |
| `--public-dir <dir>` | `public` | The public folder, where a `_headers` file lives. |

## How do I make my host serve `.md` as Markdown?

Run `astro-aeo fix`, read the change, then run it again with `--write`. `fix` makes the host serve companions as `text/markdown; charset=utf-8` by editing exactly one file:

| Provider | File | Edit |
|---|---|---|
| Cloudflare Pages, Netlify | `public/_headers` | one block between `# astro-aeo:start markdown-mime` and `# astro-aeo:end markdown-mime`; every byte outside it, and CRLF line endings, are kept |
| Vercel | `vercel.json` | one `headers` rule; unknown fields, key order and indentation are kept |
| Render | `render.yaml` | root (`/*.md`) and nested (`/**/*.md`) headers on one static site service; comments, anchors and key order are kept |

- **How the provider is found.** From the files in the project folder. For Cloudflare that is `cloudflare.config.ts` (the configuration of `@astrojs/cloudflare` 15 and later), a Wrangler file (`wrangler.toml`, `wrangler.json`, `wrangler.jsonc`) or a `functions/` folder. For Netlify it is `netlify.toml` or `netlify/`, for Vercel `vercel.json` or `.vercel/`, and for Render `render.yaml`.
- **A dry run by default.** Nothing is written unless you pass `--write`.
- **A backup first.** Before writing, the original is copied with its file mode to `.astro/aeo-backups/<UTC timestamp>/`. A second `--write` finds nothing to do and makes no backup.
- **Other hosts.** For nginx, Apache, Node, Cloudflare Workers and Deno, `fix` prints a snippet and edits nothing: `astro-aeo fix --provider nginx`. The headers each kind of host needs are explained in [Serving .md companions](../../request/serving/README.md#serving-md-companions).

### When fix refuses

`fix` refuses, without writing anything, when it finds:

- no provider file at all (name the host with `--provider`);
- several providers (choose one with `--provider`);
- several Render static services (choose one with `--service`);
- a malformed document or malformed markers;
- a competing rule for `.md` paths;
- a symbolic link, including one in the path of the project folder;
- a path outside the project.

A refusal prints its reason. For a competing rule:

```text
astro-aeo: _headers already sets headers for .md paths outside an astro-aeo block; merge them by hand
```

### A `_headers` rule you wrote yourself

A hand-written `_headers` rule needs no block when it already does the job: a rule for exactly `/*.md` sets `Content-Type: text/markdown; charset=utf-8` (header name and value compared without regard to case or surrounding spaces), and no rule for a `.md` path sets another type. `fix` then reports nothing to do and leaves the file alone, and `doctor` reports it as serving Markdown.

Any other hand-written rule for `.md` paths is a competing rule: another type, the type on a narrower path such as `/docs/*.md` only, or a `/*.md` rule without a type when no other `/*.md` rule sets it. `fix` refuses, and `doctor` reports `conflicting`.

<a id="render-markdown-mime-repair"></a>

### Render needs two rules

Render distinguishes root files from nested paths, so both `/*.md` and `/**/*.md` must set `Content-Type: text/markdown; charset=utf-8`. See the [Render header matching documentation](https://render.com/docs/static-site-headers).

- A rule for the root only is incomplete. `doctor` and `fix` read `render.yaml` by the same rules, so they agree on that.
- `fix` repairs or adds both rules in one transaction, with one backup of the original file.
- Comments, anchors, the selection of the service and line endings are preserved.
- A duplicate `Content-Type` rule for either path refuses the entire change.
- A second run with both rules correct preserves the original bytes and creates no backup.

## What doctor checks

`doctor` reads the facts the last build recorded and the same provider files as `fix`. It never runs your Astro configuration.

| Check | What it reads |
|---|---|
| `build-facts` | What the last build recorded: static or server output, the adapter, and how content negotiation is set. It is `missing` until a build has run. |
| `markdown-mime` | The file `fix` would edit. |
| `negotiation` | Whether something is in place to answer [content negotiation](../../request/serving/README.md#content-negotiation) (a request that asks for `text/markdown` at the page's own URL): the middleware behind an adapter, or an edge handler and its manifest on a static site. |
| `provider-node`, `provider-deno`, `provider-nginx`, `provider-apache` | Local server files, as evidence of intent. |
| `build-evidence`, `artifact-ownership`, `emitted-artifacts` | The build folder against the build's ownership ledger. See [The build folder and its ownership ledger](#build-output-and-ownership). |
| `package-overlap:<package>` | A package in the project that may produce the same files. |
| `removed-config:<key>` | A 1.0 configuration key in the Astro configuration file. |

The `markdown-mime` check finds its file as `fix` does:

- **The provider.** From the provider files in the project folder, or from `--provider <name>` (the names `fix` accepts), which wins over detection.
- **The public folder.** Both commands resolve a relative `--public-dir` against the project folder and take an absolute one as given, which must still lie inside the project. A `--public-dir` other than `public` is repeated in the `fix` command the hint suggests.
- **A `_headers` file without a provider file.** When no provider file is found but the public folder holds a `_headers` file (because the Cloudflare configuration is kept outside the project, say), `doctor` reads that file with the same rule check as for Cloudflare Pages and Netlify, which share its format, and lists it as `evidence`. `fix` keeps its own detection and edits a bare `_headers` file only with `--provider cloudflare` or `--provider netlify`, because a `_headers` file alone does not say which host deploys it.
- **Hosts that get a snippet.** With `--provider nginx` and the other snippet hosts, the check stays `unverified`.

## How do I check the deployed site?

```bash
npx astro-aeo doctor --url https://www.example.com/
```

`--url <page>` probes one deployed page anonymously, with a fixed number of requests. It checks:

- the content type of the page's companion;
- every case of the `Accept` rules that the middleware and the edge handlers are tested against;
- `Vary: Accept`, `HEAD`, and `If-None-Match`.

What the deployment does replaces what the local files suggest.

The address must be `http:` or `https:` and carry no credentials. The probe follows no redirect and gives each request 10 seconds.

<a id="deployment-evidence-and-manual-advice"></a>

## What local files can and cannot prove

Without `--url`, `doctor` inspects what the project intends to deploy. Local build facts, a disabled negotiation, matching file bytes, server files and package declarations all stay `unverified`. Local Node, Deno, nginx and Apache files are evidence of intent, not of how the server answers.

### Manual advice

```sh
astro-aeo doctor . --print
astro-aeo doctor . --print --json
```

`--print` adds manual configuration advice and examples to the report. It never writes a migration, imports an Astro configuration, installs a package, or runs a server. With `--json`, the advice appears as an `advice` array alongside `checks`. On a server build with the Node adapter the text ends with:

```text
Manual configuration advice (nothing executed or written):

markdown-mime: pass --url to check the deployment or --provider to name your host, or see `astro-aeo fix --provider nginx|apache|node|workers|deno`

negotiation: prerendered routes cannot negotiate; pass --url to verify the deployment

provider-node: Review this example against the actual server configuration. It is not an automatic migration.
```

(Shortened: a snippet for a Node server follows the last line.)

### Evidence and confidence

A check may carry evidence: a `source` relative to the project, a `confidence` of `low`, `medium` or `high`, and a short `detail`. With `--json` it is the `evidence` array of the check. In the text report it is a line below the check:

```text
  ?? provider-node  unverified   node has local deployment evidence only
     evidence (high): .astro/aeo-cache/deployment-v1.json: the last build names @astrojs/node
                                 use --url to probe serving behavior, or --print for a manual node MIME example
```

- Direct dependencies in `package.json` are low-confidence evidence of possible overlapping responsibility, not proof that an integration is active.
- Quoted package references in standard Astro config filenames are medium-confidence textual evidence. Comments and inactive code can match. Configuration is never evaluated. Lockfile-only transitive dependencies are not reported as overlap.
- Node and Deno entrypoints, nginx config, and Apache config can provide medium-confidence local evidence. A Markdown MIME string does not prove a rule's scope, effective precedence, or deployment.
- A recorded Node or Deno adapter is high-confidence evidence about the last local build, not the deployed service.

**Overlapping packages.** The overlap registry covers `@astrojs/sitemap`, `@astrojs/starlight`, `astro-robots-txt`, and `astro-llms-txt`. The sitemap integration can coexist: Astro-AEO already detects explicit registration. The advice asks you to choose which package owns a file only where appropriate; installing a package alone never causes a `conflicting` result. Other packages are not inferred from their names.

**Removed configuration keys.** A `removed-config:<key>` check is a low-confidence hint that a standard Astro config file mentions a 1.0 key that 2.0 removed (`dotmd`, `llmsTxt`, `llmsFullTxt`, `sitemapAlias`, `robotsTxt`, `domainProfile`, or the 1.0-only `dotmdMetadata`, `linkTag`, `showLastmod` and `includeNoDotmd`). It is textual and always `unverified`; the build itself names every removed key it actually receives. Keys that the current configuration also uses, such as `exclude` or `sitemap`, are not reported.

<a id="build-output-and-ownership"></a>

### The build folder and its ownership ledger

Without `--dist`, `doctor` reads the build folder the last build recorded, else `dist`. [The build folder](../cli/README.md#the-build-folder) explains how that folder is found. Pass `--dist` for any other output folder: it always wins, and a relative path is read from the project folder.

The record is the build's ownership ledger: the private file `.astro/aeo-cache/ownership-v1.json`, in which the build lists every file it wrote or left to another owner, with a hash of the path of the folder it wrote to. Ownership is the question of which feature or project file may write a path. When a ledger is there, `doctor` uses it for three checks:

- **`build-evidence`.** `doctor` compares the folder the ledger was written for with the build folder in use, and the ledger's ownership digest with the deployment facts. Mismatched evidence is `conflicting`, and no conclusion about the files is drawn until the correct folder is selected or the project is rebuilt.
- **`artifact-ownership`.** The decisions the build writer already made determine ownership conflicts, including skipped groups of files. A file kept for an external owner is not itself a collision. `doctor` never creates a competing output and never changes the outcome of the build's ownership arbitration (its check of who may write a path).
- **`emitted-artifacts`.** The files the build wrote are checked against the etags the ledger recorded. Missing or unsafe files are `missing`, and altered bytes are `conflicting`. Matching bytes remain `unverified`, because no local inspection proves those bytes were deployed.

## Good to know

- **`doctor` runs none of your code.** It never executes your configuration and does not scan arbitrary application files.
- **Reads are bounded.** Evidence files are read up to 1 MiB each (16 MiB for the ledger), and never through a symbolic link to a file or a folder.
- **Symbolic links.** `doctor` resolves a project path that passes through a symlinked parent folder (a symlinked home directory, or macOS `/tmp`) to its real location first, and refuses a project folder that is itself a symbolic link. `fix` refuses both: when the path to your project passes through a link, run `fix` from inside the project folder.
- **Local evidence is not the deployment.** These checks and examples are local evidence. They are not a verification of what the hosting provider serves.

<!-- generated:numbers -->

## Numbers and proof

- **Hosts `fix` edits a file for:** 4 (`cloudflare`, `netlify`, `vercel` and `render`).
- **Hosts it prints a snippet for:** 5 (`nginx`, `apache`, `node`, `workers` and `deno`).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Paths are relative to this folder.

| File | Role |
|---|---|
| `doctor.js` | `runDoctor`: the `astro-aeo doctor` command. Reads the facts of the last build and the provider files, runs the local checks, probes one deployed page with `--url`, prints manual advice with `--print`, and renders text or JSON. |
| `fix/fix.js` | `runFix`: the `astro-aeo fix` command. Detects the provider from project files (`detectProviders`), picks the one file to edit, runs its editor, and with `--write` writes it after a backup. |
| `fix/fix-shared.js` | `MARKDOWN_MIME`, `FixRefusal` and the `FixResult` type shared by the editors. |
| `fix/headers.js` | Editor for a `_headers` file (Cloudflare Pages, Netlify): maintains one marked block, or leaves alone a hand-written `/*.md` rule that already sets the Markdown type. |
| `fix/vercel-json.js` | Editor for `vercel.json`: adds or corrects one `headers` rule. |
| `fix/render-yaml.js` | Editor for `render.yaml`: adds the root and nested `.md` header rules to one static service through the `yaml` document API. |
| `fix/snippets.js` | Snippets printed for hosts that are never edited: nginx, Apache, Node, Cloudflare Workers and Deno. |

### Allowed imports

`doctor` may import `audit`, `cache`, `edge`, `output` and `shared` (`ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)). Only the bin entry
`src/commands/cli/astro-aeo.js` imports it. The whole folder is in the Node zone; `fix` is a
declared sub-area. It uses `extractPageFacts` from `audit`, the deployment facts path from `cache`,
the edge manifest reader from `src/request/edge/runtime/handler.js`, the ownership helpers and
`commitFileTransaction` from `output`, and `ACCEPT_CONTRACT` from `shared`. Enforced by
`testing/checks/architecture.test.js`.

### Invariants

- Only the `--url` probe produces `configured`. Local checks report `unverified`, `missing` or
  `conflicting`, and a probe result replaces the local result with the same `id`.
- Doctor never evaluates the project's Astro configuration. Its hints for removed 1.0 keys are
  text matches on names no canonical option reuses.
- The Markdown MIME check calls the same editors as `fix` (`fixHeadersFile`, `fixVercelJson`,
  `fixRenderYaml`), so the two commands cannot disagree. It shares `detectProviders`, `targetFor`
  and `PROVIDER_NAMES` with `fix`; only doctor falls back to a bare `<public-dir>/_headers`, and
  its hint then names the `--provider` that `fix` needs.
- The probe is anonymous and bounded: an `http:` or `https:` URL without credentials, a fixed set of
  requests to that origin, `credentials: 'omit'`, no redirect followed, and a timeout per request.
  Its negotiation check uses `ACCEPT_CONTRACT` (`src/base/shared/http/accept-contract.js`), the
  table the middleware and the edge handlers are tested against.
- Doctor refuses a project directory that is a symbolic link, and uses the build facts in
  `.astro/aeo-cache/deployment-v1.json` only after checking their shape.
- `fix` is a dry run unless `--write` is given, edits exactly one file, and refuses anything
  ambiguous, malformed, symlinked or outside the project. It backs the original up, with its file
  mode, under `.astro/aeo-backups/<UTC timestamp>/`, and writes the backup and the target in one
  `commitFileTransaction` (`src/base/output/build/transaction.js`).
- Each editor is a text-to-text function that returns `{ status, text }` or throws `FixRefusal`.
  An `unchanged` result writes nothing and makes no backup.
- `fix/render-yaml.js` is the only file that imports `yaml`, and only through a dynamic
  `import()`, so the package never reaches runtime build output. Rule R3 enforces both.
- Snippet hosts are printed, never written.

### Tests

| Test | Project | Covers |
|---|---|---|
| `doctor.test.js` | `unit` | Every check and status, the `--url` probe with an injected `fetch`, symbolic link refusals, JSON and `--print` output, and `doctor` and `fix` through the bin (`CLI_BIN`). |
| `fix/fix.test.js` | `unit` | Each editor, dry run and `--write`, backups and file modes, and every refusal. |

Both build temporary projects; there is no shared fixture.

```bash
pnpm test src/commands/doctor
```
