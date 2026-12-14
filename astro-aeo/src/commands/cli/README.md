# Validator CLI

```bash
npx astro-aeo validate            # validates ./dist
npx astro-aeo validate dist --strict --json
```

Checks: corpus topology is discovered from its manifest or the filesystem; locale families,
canonical selections, page/chunk/artifact hashes, token counts, aliases, and gzip siblings are
verified. The validator also checks strict sitemap indexes and confined shards, Markdown links,
alternate metadata, robots references, page metadata, and domain profiles. Standalone validation
does not import arbitrary project tokenizer code.

Exit codes: `0` pass, `1` validation errors (or warnings with `--strict`), `2` usage or IO error.

`validate` and its JSON output are frozen. New checks are added to `audit`.

## Commands

Every command of the `astro-aeo` CLI, as `astro-aeo --help` lists it:

| Command | What it does | Documentation |
|---|---|---|
| `astro-aeo validate [distDir]` | Validate AEO outputs in a build directory (default: `./dist`). | [Validator CLI](#validator-cli) |
| `astro-aeo audit [distDir\|URL]` | Audit a build directory (default: the folder the last build recorded, else `./dist`) or a deployed site. | [Audit](../audit/README.md) |
| `astro-aeo report traffic\|changes\|inspect\|graph\|rag [input]` | Read observations, build evidence, or published artifacts. | [Reports](../reports/README.md) |
| `astro-aeo doctor [projectDir]` | Check how this project is set up to deploy (default: `.`). | [Doctor and fix](../doctor/README.md) |
| `astro-aeo fix [projectDir]` | Make a static host serve `.md` as `text/markdown` (dry run by default). | [Doctor and fix](../doctor/README.md) |
| `astro-aeo indexnow prepare [distDir] [--source cache\|config] [--input <file>]` | Prepare the private IndexNow queue (default: the folder the last build recorded, else `./dist`). | [IndexNow](../../discovery/indexnow/README.md) |
| `astro-aeo indexnow submit [queueFile]` | Submit pending IndexNow work after deployment. | [IndexNow](../../discovery/indexnow/README.md) |
| `astro-aeo --help` | Show the help. | |
| `astro-aeo --version` | Show the version. | |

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
