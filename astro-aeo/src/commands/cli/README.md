# The astro-aeo command and validate

`astro-aeo` is the command the package installs. After `astro build` it checks what the build wrote, reports on it, checks how the project is set up to deploy, and tells search engines which pages changed.

Read this page for the list of commands, for `validate` (the short check of a build), and for how a command finds the build folder (the folder `astro build` writes, `dist` on a static site) when you name none. No command needs configuration: run `npx astro-aeo <command>` in a project that has `astro-aeo` installed.

## Commands

Every command of the `astro-aeo` CLI, as `astro-aeo --help` lists it:

| Command | What it does | Documentation |
|---|---|---|
| `astro-aeo validate [distDir]` | Runs the short check of a build folder (default: `./dist`). | [validate](#validator-cli), on this page |
| `astro-aeo audit [distDir\|URL]` | Audits a build folder (default: the folder the last build recorded, else `./dist`) or a deployed site, and scores it. | [Audit](../audit/README.md) |
| `astro-aeo report traffic\|changes\|inspect\|graph\|rag [input]` | Reports on observations, build evidence, or published files, without changing them. | [Reports](../reports/README.md) |
| `astro-aeo doctor [projectDir]` | Checks how this project is set up to deploy (default: `.`). | [Doctor and fix](../doctor/README.md) |
| `astro-aeo fix [projectDir]` | Makes a static host serve `.md` as `text/markdown` (dry run by default). | [Doctor and fix](../doctor/README.md) |
| `astro-aeo indexnow prepare [distDir] [--source cache\|config] [--input <file>]` | Prepares the private IndexNow queue (default: the folder the last build recorded, else `./dist`). | [IndexNow](../../discovery/indexnow/README.md) |
| `astro-aeo indexnow submit [queueFile]` | Submits pending IndexNow work after deployment. | [IndexNow](../../discovery/indexnow/README.md) |
| `astro-aeo --help` | Shows the help. | |
| `astro-aeo --version` | Shows the version. | |

<a id="validator-cli"></a>

## Example

`validate` reads a build folder and checks the files Astro-AEO wrote there. On a build of the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog):

```bash
astro build
npx astro-aeo validate            # validates ./dist
```

```text
  ! [og-description-length] og:description length should be 50-200 characters (found 34): /blog/first-post
  ! [og-description-length] og:description length should be 50-200 characters (found 36): /

astro-aeo validate: 0 error(s), 2 warning(s) across 2 page(s), 2 artifact(s), 0 sitemap document(s) - PASS
```

A line that starts with `!` is a warning and one that starts with `x` is an error. The name in brackets is the rule ID, listed in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md). The last line counts what was checked and ends with `PASS` or `FAIL`.

With `--json` the same result is one JSON object. With `--strict` a warning fails the run, so this command exits `1` on the same build:

```bash
npx astro-aeo validate dist --strict --json
```

```json
{
  "ok": true,
  "errors": [],
  "warnings": [
    {
      "level": "warn",
      "code": "og-description-length",
      "message": "og:description length should be 50-200 characters (found 34): /blog/first-post",
      "file": "/blog/first-post"
    },
    {
      "level": "warn",
      "code": "og-description-length",
      "message": "og:description length should be 50-200 characters (found 36): /",
      "file": "/"
    }
  ],
  "pagesChecked": 2,
  "artifactsChecked": 2,
  "sitemapsChecked": 0
}
```

## Check it works

```bash
npx astro-aeo --version
npx astro-aeo validate
```

The first prints the installed version, such as `2.4.0`. The second ends with a line that says `PASS`.

## Flags of validate

| Flag | Default | What it changes |
|---|---|---|
| `[distDir]` | `./dist` | The build folder to check. |
| `--strict` | off | Treats warnings as errors: any warning makes the run exit `1`, and the last line says `FAIL`. |
| `--json` | off | Prints a machine-readable JSON report instead of text. |
| `--quiet` | off | Leaves the warnings out of the text output. They are still counted. |
| `--base <path>` | none | The site's base path, if the build was made with one. |

Exit codes: `0` pass, `1` validation errors (or warnings with `--strict`), `2` a bad command line, such as an unknown flag. A build folder that does not exist is the validation error `no-dist`, so it exits `1`.

## When do I use validate, and when audit?

Use [`audit`](../audit/README.md) for everyday checks and in CI. It runs everything `validate` checks, adds rules that look at the whole site (broken links, duplicate titles, invalid structured data, and thin companions, the Markdown copies of your pages), scores the result, writes it in the report format you choose and can also check a deployed URL.

Use `validate` when a script of yours depends on its exact output. `validate` is the short check the package has had since 1.0. Its checks and its output, the JSON included, are frozen: they do not change between releases. New checks are added to `audit`.

## What does validate check?

- **The corpus** (the `llms.txt` family of files). `validate` learns which files belong to it from `llms/manifest.json`, or from the files in the folder when there is no manifest. It then verifies the files of each locale, which file is the main one, the hashes of pages, chunks and files, the token counts, the aliases and the `.gz` copies.
- **Sitemaps.** Sitemap indexes are read strictly, together with the sitemap files they list, which must stay inside the build folder.
- **Pages and the rest.** Markdown links, alternate metadata, the references in `robots.txt`, page metadata and domain profiles (the identity file at `/.well-known/domain-profile.json`).

`validate` never imports code from your project. A tokenizer module of your own (`corpus.tokenizer`) is not loaded.

## The build folder

The build folder is the folder `astro build` writes: `dist` on a static site. Most commands read it. You can always name it yourself. When you do not, a command looks up where the last build wrote.

| Command | You name the folder with | With none, it reads |
|---|---|---|
| `validate [distDir]` | the argument | `./dist`, always |
| `audit [distDir\|URL]` | the argument | the folder the last build recorded, else `dist` |
| `doctor [projectDir]` | `--dist <dir>`, a path from the project folder | the folder the last build recorded, else `dist` |
| `report inspect [project]`, `report rag [project]` | `--dist <dir>`, a path from the folder you run the command in | the folder the last build recorded, else `dist` |
| `report graph [file]` | the argument, which is the graph file itself | `schema/graph.jsonld` in the folder the last build recorded, else in `dist` |
| `indexnow prepare [distDir]` | the argument | the folder the last build recorded, else `dist` |

A folder you name always wins. `validate` is the one command that never looks the folder up: it reads `./dist` unless you name another. `fix`, `report traffic` and `report changes` read no build folder.

### How a command finds the last build's folder

Every build writes an ownership ledger: the private file `.astro/aeo-cache/ownership-v1.json`, which lists the files the build wrote and holds a hash of the path of the folder it wrote them to. A command reads the ledger of one project:

- `audit`, `report graph` and `indexnow prepare` read the ledger of the folder you run them in.
- `doctor`, `report inspect` and `report rag` read the ledger of the project you name (`.` when you name none).

The ledger holds a hash, not a path, so the command tries the folders a build writes to and takes the one that matches:

- `dist`: a static build.
- `dist/client`: the static half of a server build.
- `.cloudflare/output/v1/workers/default/assets`: an `@astrojs/cloudflare` 15 build, which writes no `dist/`.

Each of the three is also tried with the base path of the build appended, because a Cloudflare 15 build with a `base` hands Astro-AEO that subfolder of its assets. The base path is read decoded (`/caf%C3%A9` is the folder `café`). A base with a malformed escape, or with a part that is empty, is `.` or `..`, or holds a slash (`%2F`), a backslash or a NUL, is not appended.

The command reads `dist` instead when:

- there is no ledger, or it cannot be read safely: the project folder is itself a link, or the ledger is not a regular file, is larger than 16 MiB or is reached through a link inside the project;
- none of the folders matches, as with an `outDir` of your own (name that folder yourself);
- the matching folder is missing (deleted since the build);
- the matching folder is a link, or lies below a link inside the project.

So a ledger cannot lead a command outside the project.

The ledger only names the folder. Each command still checks what it reads there, and three of them do more with it: [`audit`](../audit/README.md#which-build-folder-does-the-audit-read) also takes the build's base path and its diagnostics, [`doctor`](../doctor/README.md#build-output-and-ownership) compares the folder with the ledger, and [the reports](../reports/README.md#inspect) warn on a mismatch. [`indexnow prepare`](../../discovery/indexnow/README.md) looks for the built public state file in it.

## Good to know

- **Exit codes follow one pattern.** `0` means pass, `1` means findings or failed checks, and `2` means a bad command line or an input that cannot be used. An unexpected `audit` failure exits `2`, never `1`, because it is not a finding. `validate` differs in one case: a missing build folder is its finding `no-dist`, so it exits `1`.
- **Machine-readable output is alone on standard output.** With `validate --json`, `doctor --json`, `audit --format json` or `indexnow submit --json`, nothing else is printed there. A bad command line (exit `2`) prints its message to standard error and nothing to standard output.
- **No command, or an unknown one.** `astro-aeo` with no command prints the help and exits `1`. An unknown command prints an error and the help to standard error and exits `2`.

<!-- generated:numbers -->

## Numbers and proof

- **Commands:** 6 (`validate`, `audit`, `report`, `doctor`, `fix` and `indexnow`), 11 with their subcommands.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Paths are relative to this folder.

| File | Role |
|---|---|
| `astro-aeo.js` | The `astro-aeo` bin (`package.json` `bin`). Holds the help text, dispatches each command to its feature, and parses the `validate` and `indexnow` flags itself. A dependency unit of its own, `bin`. |
| `csp.js` | `cspMeta`: a Content-Security-Policy `<meta>` tag that allows only the exact hashed inline style and scripts. Used by the audit HTML format and the report HTML. |
| `formatting.js` | Report text helpers: `failsGate` (the `--fail-on` rule), `place`, `printable` and `escapeXml`. |
| `io.js` | Bounded, symlink-safe file input and output for the commands: `safeFile`, `readText`, `readJson`, `optionalJson`, `readStream`, `readBaseline`, `writeOutput`, `sameFile`, the `MAX_BYTES` and `MAX_ROWS` limits, and `ReportInvocationError`. |

### Allowed imports

The folder is two dependency units (`ENTRY_OWNERS` and `ALLOW` in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)). The helpers `csp.js`,
`formatting.js` and `io.js` form the `cli` unit: it imports no other feature, and `audit` and
`reports` import it. The bin entry `astro-aeo.js` is the `bin` unit: it may import `audit`,
`discovery`, `doctor`, `reports` and `shared`, and nothing imports it. One unit would be a cycle,
because the bin imports `audit` and `audit` uses the helpers. The whole folder is in the Node zone.
By rule R11, a feature's `cli/` folder (`src/commands/audit/cli/`, `src/discovery/indexnow/cli/`) is
imported only by `astro-aeo.js` and by files inside that same folder. Enforced by
`testing/checks/architecture.test.js`.

### Invariants

- `astro-aeo.js` stays executable, keeps its `#!/usr/bin/env node` line, and its help text keeps a
  `Usage:` block (rule R13). `testing/paths.js` reads `CLI_BIN` from `package.json` `bin`.
- The folder a command reads when it is given none ([The build folder](#the-build-folder)) has one
  implementation: `readRecordedBuild` and `readRecordedOutputFolder` in
  `src/base/output/build/ownership.js`, called by `audit`, `doctor`, `report` and
  `indexnow prepare`. `validate` is frozen and resolves `./dist` itself in `astro-aeo.js`.
- The command lines in the `Usage:` block are a published surface:
  `release/compatibility-report.mjs` reads them and fails on a removed command that its
  `EXPECTED_REMOVALS` does not list.
- Exit status: `0` pass, `1` findings or failed checks, `2` usage, input or unexpected errors. An
  unexpected `audit` failure exits `2`, never `1`, because it is not a finding.
- Machine-readable output (`validate --json`, `doctor --json`, `audit --format json`,
  `indexnow submit --json`) is the only thing on stdout. An invocation error (exit `2`) prints its
  message to stderr and nothing to stdout. `--summary-output` (`audit`, `indexnow submit`) writes
  Markdown through a temporary file renamed into place. The `indexnow submit` flags are parsed here;
  their output is formatted by `src/discovery/indexnow/cli/indexnow-output.js`, because the bin
  may not import the `cli` unit (`io.js`).
- `failsGate` is the only definition of `--fail-on`. The audit exit status and the JUnit report
  both use it, so they cannot disagree.
- Report text bound for a terminal, a log or markup goes through `printable` (`escapeXml` calls it
  first). It replaces control characters, including the escape character, C1 controls, U+2028 and
  U+2029, so audited content cannot repaint a screen or forge a log line. `escapeXml` also replaces
  every character outside the XML 1.0 `Char` production (U+FFFE, U+FFFF, a lone surrogate) with
  `?`, so a JUnit report stays parseable.
- `io.js` reads at most `MAX_BYTES` (16 MiB) per input. It refuses a symbolic link in any path
  component from the trusted root down and anything that is not a regular file, opens files with
  `O_NOFOLLOW`, and rejects invalid UTF-8 instead of changing bytes before hashing.
- `writeOutput` writes only an explicit target, through a sibling temporary file renamed into
  place, with mode `0600`, and refuses a linked parent.
- `readBaseline` accepts a URL only with `http:` or `https:` and without credentials or a fragment.
  It follows no redirect and aborts after two seconds.
- `cspMeta` starts from `default-src 'none'` and allows only the SHA-256 hashes of the exact inline
  style and scripts; with no script, `script-src` is `'none'`.

### Tests

There are no tests in this folder; the commands are tested where they are implemented. All run in
the `unit` project.

| Test | Covers |
|---|---|
| `testing/checks/architecture.test.js` | Rules R11 and R13 for the bin entry and the `cli/` folders. |
| `testing/checks/roots.test.js` | `CLI_BIN` is an existing executable file. |
| `src/commands/reports/cli.test.js` | `--help` and `report` through the bin. |
| `src/commands/audit/cli/audit-cli.test.js` | `audit` and `validate` through the bin. |
| `src/commands/doctor/doctor.test.js` | `doctor` and `fix` through the bin. |
| `src/discovery/indexnow/cli/indexnow-cli.test.js` | `indexnow` through the bin: an empty `submit`, `submit --json` and `--summary-output`, and invalid invocations. |
| `src/commands/reports/reports.test.js` | `io.js` limits, symlink refusals, atomic `0600` exports and URL baselines; `csp.js` on report and audit HTML. |
| `src/commands/audit/cli/formats/audit-formats.test.js` | `formatting.js` through every audit format. |
| `release/compatibility-report.test.js` | Reading the commands from the `Usage:` block. |
| `src/engine/integration/demo-site.e2e.test.js` | `validate` on the demo build. |

```bash
pnpm test src/commands/reports/cli.test.js src/commands/audit/cli src/commands/doctor src/discovery/indexnow/cli testing/checks
```
