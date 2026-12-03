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

It is a dry run unless you pass `--write`. Before writing, the original is copied with its file mode to
`.astro/aeo-backups/<UTC timestamp>/`. A second `--write` finds nothing to do and makes no backup. `fix`
refuses, without writing anything, when it finds several providers (choose one with `--provider`),
several Render static services (`--service`), a malformed document or markers, a competing rule for
`.md` paths, a symbolic link (including in the project directory), or a path outside the project. For nginx, Apache, Node, Cloudflare Workers
and Deno it prints a snippet and edits nothing: `astro-aeo fix --provider nginx`.

`doctor` reads the facts the last build recorded and the same provider files, and reports each check as:

| Status | Meaning |
|---|---|
| `configured` | verified against the deployment (only `--url` can say this) |
| `unverified` | the local files look right, which proves nothing about what is deployed |
| `missing` | nothing provides it; the hint says what to run |
| `conflicting` | something contradicts it, locally or in the deployment |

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
astro-aeo doctor . --dist dist/client --url https://example.com/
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
