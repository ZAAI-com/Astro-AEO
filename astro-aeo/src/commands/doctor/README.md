# Doctor and fix: deployment checks

```bash
npx astro-aeo doctor                       # what this project is set up to deploy
npx astro-aeo doctor --url https://example.com/   # and what the deployment really does
npx astro-aeo doctor --print               # read-only evidence-based manual advice
npx astro-aeo fix                          # dry run: shows the change
npx astro-aeo fix --write                  # applies it, after a backup
```

Static hosts often serve `.md` files as `text/plain` or as a download. `fix` makes the host serve them as
`text/markdown; charset=utf-8` by editing exactly one file:

| Provider | File | Edit |
|---|---|---|
| Cloudflare Pages, Netlify | `public/_headers` | one block between `# astro-aeo:start markdown-mime` and `# astro-aeo:end markdown-mime`; every byte outside it, and CRLF line endings, are kept |
| Vercel | `vercel.json` | one `headers` rule; unknown fields, key order and indentation are kept |
| Render | `render.yaml` | root (`/*.md`) and nested (`/**/*.md`) headers on one static site service; comments, anchors and key order are kept |

The provider comes from the files in the project folder. For Cloudflare that is `cloudflare.config.ts`
(the configuration of `@astrojs/cloudflare` 15 and later), a Wrangler file (`wrangler.toml`,
`wrangler.json`, `wrangler.jsonc`) or a `functions/` folder. For Netlify it is `netlify.toml` or
`netlify/`, for Vercel `vercel.json` or `.vercel/`, and for Render `render.yaml`.

It is a dry run unless you pass `--write`. Before writing, the original is copied with its file mode to
`.astro/aeo-backups/<UTC timestamp>/`. A second `--write` finds nothing to do and makes no backup. `fix`
refuses, without writing anything, when it finds several providers (choose one with `--provider`),
several Render static services (`--service`), a malformed document or markers, a competing rule for
`.md` paths, a symbolic link (including in the project directory), or a path outside the project. For nginx, Apache, Node, Cloudflare Workers
and Deno it prints a snippet and edits nothing: `astro-aeo fix --provider nginx`.

A hand-written `_headers` rule needs no block when it already does the job: a rule for exactly
`/*.md` sets `Content-Type: text/markdown; charset=utf-8` (header name and value compared without
regard to case or surrounding spaces), and no rule for a `.md` path sets another type. `fix` then
reports nothing to do and leaves the file alone, and doctor reports it as serving Markdown. Any
other hand-written rule for `.md` paths (another type, the type on a narrower path such as
`/docs/*.md` only, or a `/*.md` rule without a type when no other `/*.md` rule sets it) is a
competing rule: `fix` refuses and doctor reports `conflicting`.

`doctor` reads the facts the last build recorded and the same provider files, and reports each check as:

| Status | Meaning |
|---|---|
| `configured` | verified against the deployment (only `--url` can say this) |
| `unverified` | the local files look right, which proves nothing about what is deployed |
| `missing` | nothing provides it; the hint says what to run |
| `conflicting` | something contradicts it, locally or in the deployment |

The Markdown MIME check reads the file `fix` would edit, found the same way: from the provider files
in the project folder, or from `--provider <name>` (the names `fix` accepts), which wins over
detection. Both resolve a relative `--public-dir` against the project folder and take an absolute
one as given, which must still lie inside the project; a `--public-dir` other than `public` is
repeated in the `fix` command the hint suggests. When no provider file is found but the public
directory holds a `_headers` file (because the Cloudflare configuration is kept outside the project,
say), doctor reads that file with the same rule check as Cloudflare Pages and Netlify, which share
its format, and lists it as `evidence`. `fix` keeps its own detection and edits a bare `_headers`
file only with `--provider cloudflare` or `--provider netlify`, because a `_headers` file alone
does not say which host deploys it. With a snippet host (`--provider nginx` and the others), the
check stays `unverified`.

`--url <page>` probes one deployed page anonymously with a fixed number of requests: the companion's
content type, every case of the Accept contract the middleware and edge handlers are tested against,
`Vary: Accept`, `HEAD`, and `If-None-Match`. What the deployment does replaces what the local files
suggest. Exit codes: `0` when nothing is missing or conflicting, `1` otherwise, `2` for a bad invocation
or an unreachable URL. `--json` prints the checks.

Local Node, Deno, nginx and Apache files provide evidence of intent, not verified serving
behavior. Doctor also compares the selected output, deployment ownership digest and emitted
artifact etags. Mismatched evidence withholds artifact conclusions. Declared overlapping packages
and quoted config references are advisory, with explicit confidence; consumer configuration is
never executed. `--print` adds manual advice, or an `advice` array with `--json`, without writing
configuration. See [deployment evidence and advice](#deployment-evidence-and-manual-advice) for scope and limitations.

## Deployment evidence and manual advice

`astro-aeo doctor [projectDir]` inspects local deployment intent. Only a successful
`--url https://example.com/page` probe can mark a serving check `configured`.
Local build facts, disabled negotiation, matching artifact bytes, server files,
and package declarations remain `unverified`. `missing` and `conflicting` checks
return exit code 1. Invalid invocation returns 2, and so does a `--url` probe that cannot
reach the deployment or receives a non-2xx page response.

```sh
astro-aeo doctor . --print
astro-aeo doctor . --print --json
astro-aeo doctor . --url https://example.com/
```

`--print` adds manual configuration advice and examples. It never writes a
migration, imports an Astro configuration, installs a package, or runs a server.
With `--json`, advice appears as an `advice` array alongside `checks`.

### Evidence and confidence

Checks may include an `evidence` array with a project-relative `source`, a
`confidence` of `low`, `medium`, or `high`, and a short `detail`.

- Direct dependencies in `package.json` are low-confidence evidence of possible
  overlapping responsibility, not proof that an integration is active.
- Quoted package references in standard Astro config filenames are medium-confidence
  textual evidence. Comments and inactive code can match. Configuration is never
  evaluated. Lockfile-only transitive dependencies are not reported as overlap.
- Node and Deno entrypoints, nginx config, and Apache config can provide
  medium-confidence local evidence. A Markdown MIME string does not prove a rule's
  scope, effective precedence, or deployment.
- A recorded Node or Deno adapter is high-confidence evidence about the last local
  build, not the deployed service.

The initial overlap registry covers `@astrojs/sitemap`, `@astrojs/starlight`,
`astro-robots-txt`, and `astro-llms-txt`. The sitemap integration can coexist:
Astro-AEO already detects explicit registration. Advice asks users to choose
ownership only where appropriate; installing a package alone never causes a
`conflicting` result. Other packages are not inferred from their names.

A `removed-config:<key>` check is a low-confidence hint that a standard Astro config
file mentions a 1.0 key that 2.0 removed (`dotmd`, `llmsTxt`, `llmsFullTxt`,
`sitemapAlias`, `robotsTxt`, `domainProfile`, or the 1.0-only `dotmdMetadata`,
`linkTag`, `showLastmod` and `includeNoDotmd`). It is textual and always
`unverified`; the build itself names every removed key it actually receives. Keys
that the canonical configuration also uses, such as `exclude` or `sitemap`, are
not reported.

Evidence reads are bounded and do not follow symlinked files or directories.
A project path that passes through a symlinked parent folder (a symlinked home
directory, or macOS `/tmp`) is resolved to its real location first; a project
folder that is itself a symbolic link is refused.
The doctor does not scan arbitrary application files or execute consumer code.

### Build output and ownership

When an ownership ledger is available, doctor checks its output identity against
`--dist` and its ownership digest against deployment facts. Mismatched evidence is
`conflicting`; artifact conclusions are withheld until the correct output is
selected or rebuilt. Existing writer decisions determine ownership conflicts,
including skipped artifact groups. Preserved external ownership is not itself a
collision. Doctor never creates a new competing output or changes arbitration.

Without `--dist`, doctor reads the build folder the ownership ledger names, out of `dist` (a static
build), `dist/client` (the static half of a server build) and
`.cloudflare/output/v1/workers/default/assets` (an `@astrojs/cloudflare` 15 build, which writes no
`dist/`), each also tried with the base path appended, because a Cloudflare 15 build with a `base`
hands Astro-AEO that subfolder of its assets. The base path is read decoded; one with a malformed
escape, or with an empty, `.` or `..` part or a part holding a slash (`%2F`), a backslash or a NUL,
is not appended. A folder that is missing (deleted since the build) or has a link at or below the
project is not used, so a ledger cannot lead doctor outside the project. When none of them is used,
or there is no ledger, it reads `dist`. Pass `--dist` for any other output folder; it always wins.

Emitted artifacts are checked against recorded etags. Missing or unsafe files are
`missing`; altered bytes are `conflicting`. Matching bytes remain `unverified`
because no local inspection proves those bytes were deployed.

### Render Markdown MIME repair

Render distinguishes root files from nested paths, so both `/*.md` and `/**/*.md`
must set `Content-Type: text/markdown; charset=utf-8`. See the
[Render header matching documentation](https://render.com/docs/static-site-headers).

Doctor and `astro-aeo fix` use the same YAML editor. A root-only rule is incomplete.
Fix repairs or adds both rules in one transaction with one backup of the original
file. Comments, anchors, service selection, and line endings are preserved. A
duplicate Content-Type rule for either path refuses the entire change. A second
run with both rules correct preserves the original bytes and creates no backup.

These checks and examples are local evidence. They are not deployed-provider
verification.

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
