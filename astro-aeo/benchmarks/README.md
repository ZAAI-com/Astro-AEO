# Astro-AEO release benchmarks

The benchmark harness records extraction time, retained heap, package size, runtime corpus fan-out,
optional request latency, and optional adapter build output sizes as JSON. Run the commands on
this page in the package folder, `astro-aeo/`; `.context/` is the repository root's scratch
folder.

```bash
node --expose-gc benchmarks/run.mjs
node --expose-gc benchmarks/run.mjs --enforce
```

Results are written to `.astro/aeo-benchmarks/1.6.json`. That path is ignored by git. Use the same
Node version and runner class when comparing results; absolute timing from unrelated machines is
not meaningful.

Extraction uses 50 samples for 10 KB, 100 for 100 KB, and 20 for 1 MB after warming each size.
These minimums keep nearest-rank p95 measurements from being decided by one incidental pause.

`node benchmarks/run-release-benchmark.mjs` boots the built Node adapter fixture and the Cloudflare
fixture through the workerd-backed `astro preview` command. It also runs
`cf workers check --prebuilt` (Cloudflare's `cf` CLI) against the built Worker in
`.cloudflare/output/v1/` and records the profile's active module-initialization CPU time. The full
release check uses this path so request latency, conditional responses, local Worker startup, and a
successful workerd-backed request are all measured rather than skipped. Local CPU profiles are
reproducible on equivalent runners, but production Cloudflare hardware can differ.

To include request latency against a running fixture:

```bash
node --expose-gc benchmarks/run.mjs \
  --request-origin http://127.0.0.1:4321 \
  --html-path /about \
  --markdown-path /about.md
```

To inspect built adapter artifacts, pass `--node-bundle` or `--cloudflare-bundle`. Each accepts a
file or directory. Source maps are excluded. Add `--node-baseline-bundle` or
`--cloudflare-baseline-bundle` for the equivalent build without Astro-AEO; the report then records
raw and gzip deltas. A custom runner may pass locally profiled active startup time as
`--cloudflare-startup-ms`. `--require-complete` fails when the package sizes, the request p95
overhead, either build output with its sizes and deltas (so both baseline bundles), or that Worker
startup measurement is absent.

The release check builds minimal Node and Cloudflare fixtures without Astro-AEO, then compares them
with the equivalent adapter fixtures. This keeps the reported delta separate from Astro and adapter
framework code that both builds share.

`--enforce` applies the 1.4 safety ceilings embedded in the report:

- Packed package at most 1,000,000 bytes and unpacked package at most 3,000,000 bytes.
  2.0.1 first measured 500,753 packed and 1,905,028 unpacked bytes, past the former 500,000 /
  1,900,000 ceilings, and the release owner approved the raise on 2026-12-03. The released 2.0.1
  package measures 502,381 packed and 1,910,505 unpacked bytes across 235 files.
  The measured 1.6.0 envelope (489,712 packed / 1,876,024 unpacked) was explicitly
  approved on 2026-10-04; prior ceilings were 450,000 / 1,530,000 bytes. The 1.5.3
  review-fix snapshot measured 400,193 packed and 1,523,619 unpacked bytes across 185 files.
  Bounded schema processing, offline URL bases, Markdown filtering and component guards account
  for the growth; packed and runtime build output ceilings stay unchanged. The measured
  1.5.2 package is 383,686 packed and 1,460,846 unpacked bytes across 174 files; 1.5.0 was 377,711
  packed and 1,443,195 unpacked across 173 files. 1.4.0 was 355,650 packed and 1,375,031 unpacked
  (1.3.1 was 290,286 and 1,163,361; 1.3 was 272,377 and 1,106,331). Since 2.0.1 both package
  ceilings are deliberately loose: they exist to catch a dependency-scale mistake, such as shipped
  fixtures or a vendored dependency, not to gate ordinary correctness work. The absolute build
  output, startup, memory, and request ceilings below stay close to their measurements and remain
  binding.
- 100 KB parse p95 below 50 ms and conversion p95 below 150 ms.
- A denser 100 KB document built from the 1.5 extraction cases (hidden separators and tree glyphs,
  a definition term with an icon, a two-image figure, a Shiki code block) converts with a p95 below
  300 ms. It is reported as `extraction['100000-rich']` and is not part of the baseline comparison.
- Retained heap after 100 conversions at most 10 MB.
- Paired Markdown-minus-HTML p95 request overhead at most 10 ms. Direct and negotiated modes each
  use 200 interleaved pairs after 20 warm-up cycles, with alternating request order. Raw latency
  and overhead samples remain in the JSON report.
- Runtime corpus fan-out at most one render at a time, with 51 pages refused before rewriting.
- Cloudflare output at most 51.2 MB raw and 2.4 MB gzip, with locally profiled Worker startup
  active time below 800 ms.
- Planning the generated 3 MB corpus with `corpus.chunks` on at most 20,000 ms (median of three
  plans after one warm-up). See below.

### Corpus planning on a 3 MB corpus

`corpus-fixture.mjs` generates a fixed documentation corpus: 360 pages and about 3 MB of Markdown
with headings, paragraphs, lists, GFM tables and code fences in six sections, from a fixed seed.
`corpus-planning.mjs` plans it with the small corpus, chunks at their default 100,000-token budget,
the manifest and published RAG, with the built-in counter and no cache, and reports the median
and maximum time with three deterministic numbers: the count calls, the characters handed to the
counter, and the chunk files. `run.mjs` records it as `corpusPlanning`; it also runs alone, which
binds no port and needs no build:

```bash
node benchmarks/corpus-planning.mjs --enforce
```

2.2.0 counted every growing chunk candidate from scratch and planned this corpus in 52 to 78 s
on a loaded M-series laptop; 2.3.0 plans it in about 2.2 to 2.8 s there (1.6 GB handed to the
counter in about 39,700 calls either way, about 50 MB of it actually scanned since 2.3.0). The
20,000 ms ceiling leaves about seven times the 2.3.0 measurement for slower or busier runners and
still fails the 2.2.0 algorithm. The median is also an environment-sensitive comparison metric:
the size-only `baseline-2.3.0.json` omits it like every timing, so the comparison skips it until a
complete baseline from a controlled runner records it (the updater writes it into one).
`--samples` takes a positive integer; anything else fails before planning.

The committed 1.4 baseline records package and Node/Cloudflare build output byte counts plus a
complete reference measurement on the declared M2 Pro runner. The portable measurements always
receive the 10 percent comparison in tag CI. The initial 1.2 reference deliberately omits timing and
memory samples because it was recorded on a shared, non-idle machine; the absolute timing, memory,
request, and Worker-startup ceilings remain enforced by every complete release run. A later complete
reference may add those comparisons only after it is measured on a controlled runner. Timing and
retained-heap comparisons run only when the exact Node version, platform, architecture, CI mode, and
explicitly declared runner class match. Set `ASTRO_AEO_BENCHMARK_RUNNER` to a stable runner-class
name when repeating measurements on controlled hardware.

A portable package or build output change over 10 percent always requires an explanation. Timing,
memory, corpus, request, and startup changes over 10 percent require one when the runner matches
the committed reference environment. Incomparable runners still enforce every absolute ceiling
but do not claim a relative regression. Explanations use at least 20 characters after this marker:

```text
Benchmark regression explanation: <what grew slower or larger, why, and the accepted tradeoff>
```

The marker may appear in a pending changeset. After `changeset version` consumes that file, the
same text remains valid in the exact current-version `CHANGELOG.md` section. Tag release metadata
continues to reject any unconsumed changeset. A generic mention of performance or benchmarks is not
an explanation. Safety ceilings always fail release checks.

To refresh the committed reference after an intentional benchmark-method change, first record a
complete passing report on the declared reference runner, then update the baseline:

```bash
ASTRO_AEO_BENCHMARK_RUNNER=astro-aeo-m2-pro-reference \
  node benchmarks/run-release-benchmark.mjs \
  --baseline none \
  --output .astro/aeo-benchmarks/2.3.0-reference.json
pnpm run benchmark:baseline .astro/aeo-benchmarks/2.3.0-reference.json \
  --output benchmarks/baselines/baseline-2.3.0.json
```

The updater refuses reports without a runner class, with a failed safety ceiling, or without a
measurement a baseline needs: the package sizes, the request p95 overhead, both bundles with their
sizes and integration deltas, the Cloudflare Worker startup time, and the 3 MB corpus planning
median (with `--sizes-only`, the package sizes and both bundles with their deltas). Each must be a
finite number. It names what is missing. These are
the measurements `run.mjs --require-complete` requires (`missingBenchmarkMeasurements` in
`comparison.mjs`), because the comparison silently skips any metric the baseline lacks, so a
baseline from a run without a request origin or adapter bundles would stop later runs comparing
them. Raw request samples remain in the private report and are intentionally omitted from the
committed summary.

A manual W1-Test dispatch also runs the complete release gate on a fresh GitHub-hosted runner,
without publishing or using a release tag. Use that job to check the candidate when unrelated
local workloads prevent a repeatable timing result. It enforces the same absolute ceilings, does
not claim a reference-runner timing comparison, and does not replace final semantic sign-off.

A shared machine can measure the deterministic sizes but not the timings. Pass `--sizes-only` to
record just the package and build output byte counts. These are the commands that recorded
`baseline-2.3.0.json`, from a clean checkout whose package bytes equal the published tarball
(`build-benchmark-baselines.mjs` builds the integration-free fixtures the deltas need):

```bash
node benchmarks/build-benchmark-baselines.mjs
ASTRO_AEO_BENCHMARK_RUNNER=astro-aeo-local-sizes \
  node benchmarks/run-release-benchmark.mjs \
  --baseline none \
  --output .astro/aeo-benchmarks/2.3.0-reference.json
node benchmarks/update-benchmark-baseline.mjs .astro/aeo-benchmarks/2.3.0-reference.json \
  --output benchmarks/baselines/baseline-2.3.0.json --sizes-only
```

The updater has no default report or destination: it writes only the file `--output <path>` names,
as it did for `baseline-2.3.0.json`, so it cannot overwrite a historical baseline by accident.
The complete run still has to pass every absolute ceiling, so a size-only
reference is a full measurement with the environment-sensitive samples withheld rather than a
partial one. Keep the machine idle: unrelated builds or test runs inflate the conversion p95
enough to fail the run.

Conditional requests currently avoid response bytes but still calculate the Markdown
representation. The request report records this explicitly and must not describe a `304` as a
conversion-cache hit.

## 1.6 project and incremental evidence

The project benchmark compares against the published `1.6.0` release. The default
microbenchmark comparison uses `baseline-2.3.0.json`, a size-only reference measured on 2026-12-14
on Node 24.23.0 from a clean checkout of the `2.3.0` tag whose package bytes equal the published
tarball (659,125 packed and 2,405,240 unpacked bytes, 338 files); a portable size more than 10
percent above it needs an explanation. That checkout builds the adapter fixtures with
`@astrojs/cloudflare` 14, as 2.3.0 was tested; later trees build them with version 15, whose Worker
bundle the benchmark reads from `.cloudflare/output/v1/workers/default/bundle` instead of
`dist/server`. 2.3.0 was compared with `baseline-2.2.0.json`, measured the same way from the `2.2.0`
tarball on 2026-12-07, and releases 1.6.0 to 2.2.0 with `baseline-1.6.0.json`, measured from the
`1.6.0` tarball; both stay as historical records. The
Cloudflare build output embeds the absolute path it was built in, so a run from a folder whose path
has another length differs from the baseline by a few hundred bytes. 1.6.0 itself was compared
against `baseline-postfix-29729bb.json`, a reconstructed post-fix snapshot rather than a published
1.5.4 release, which stays as a historical record. That package already exceeded the prior
1,530,000-byte unpacked ceiling by 283 bytes. Do not label a diagnostic overage run a passing release gate.

```bash
node benchmarks/projects.mjs --baseline-root ../../.context/baseline-1.6.0 \
  --samples 3 --counts 10,1000,10000 --output ../../.context/batch12-projects.json --enforce
```

The baseline must be a clean detached checkout of the `1.6.0` tag with dependencies installed. The
harness generates real deterministic Astro projects, alternates control/baseline/current
order, and measures each build in a fresh process with the same Node and Astro. Each current
project then receives an unchanged build and a single-page edit. Median and nearest-rank p95
include raw paired samples; three samples are descriptive, not a statistically robust tail estimate.
Peak RSS and end-of-build heap are separate from the existing post-GC retained-heap ceiling.
Build duration starts after the worker has loaded Astro, so it covers Astro's build (including
page rendering) but not module loading; package and public output bytes are reported separately. Private trace evidence counts normalization and graph cache work.

Warm normalization must hit every page; a one-page edit must miss exactly once. These conditions
fail on every runner, independently of `--enforce`. The focused 10,000-page regression additionally
spies on actual extraction and renderer calls, proving zero warm calls and exactly one reconversion.
Fixed-input public output ceilings are 12,856 / 1,245,586 / 12,648,586 bytes for 10 / 1,000 /
10,000 pages. The first two matched the reconstructed `29729bb` output when they were reviewed for
1.6.0; the last is a measured current contract, not historical extrapolation. Every sample's output-byte ceiling, the warm build's digest and
output byte count, and repeated cold output byte counts are blocking. These are byte-count and
digest checks, not file-by-file content comparisons. Other page counts require a reviewed byte contract. These guards do not increase
a prior output allowance. The project gate applies the explicitly approved package ceilings. Build output bytes and retained heap are still
blocking in the complete microbenchmark gate. Output growth cannot be hidden in a timing ratio.

The 5% timing-overhead target is evaluated only on the declared controlled reference runner.
Local paired ratios remain descriptive; a null runner class cannot establish that target. Existing
absolute microbenchmark safety limits remain in force. No uncontrolled result replaces the
reference baseline. Measurements should run without concurrent tests or install jobs.

Baseline real-project comparisons default to at most 1,000 pages. Profiling the earlier `29729bb`
baseline showed quadratic destination-pair validation; extrapolating that run to
10,000 pages is not a completed measurement. The 10,000-page evidence still uses three
paired control/current builds plus warm and one-edit passes, with all actual work counts.
Use `--baseline-project-max-pages 10000` only when explicitly collecting the long historical
comparison. Missing historical timings are null, never extrapolated or reported as passing.

`pnpm run benchmark:projects` prepares a detached, ignored baseline worktree when necessary,
uses the same installed comparison dependencies, and removes only a worktree it created.
The archived baseline JSON retains its original independent toolchain and measurements.

## Reviewed local 1.6.0 evidence

[Local complete measurements](results/1.6.0-local.json) and [real projects](results/1.6.0-projects.json) are
reviewed working-tree evidence, not replacement reference baselines or passing release gates.
The latter includes two source-frozen current/control pairs and separately labelled three-sample
`reconstructed` (`29729bb`) results up to 1,000 pages; later reports name that variant `baseline`. Control loads the integration module without registering
it. These archived reports failed the prior package ceilings at review. The new 500,000 /
1,900,000 ceilings are explicitly approved; subsequent gate results are recorded separately.
Reference-runner relative timing and the 5% target remain unverified. See [release preparation](../release/evidence/1.6.0-release-preparation.md).

## Example builds

The READMEs say how much smaller a Markdown copy is than its page, and they take that figure from
a measurement, not from an estimate. `examples-markdown.mjs` builds every static example (an
example with no adapter and no EmDash: a site that renders on demand writes no page files) and
records in `results/examples-markdown.json`, per example: the pages that got a Markdown copy, the
bytes of those pages as HTML and as Markdown, the same in tokens counted with the package's own
approximate counter (`astro-aeo-approx@1`), the site files it wrote (`llms.txt`, `llms-full.txt`,
`sitemap.xml`, `robots.txt`) and the audit's errors and warnings. The file keeps the date and
version of the measurement, and a run that finds the same figures leaves both alone.

```bash
pnpm run measure:examples   # then pnpm run readme:numbers
```

`examples/examples.test.js`, which builds every example in the full release gate, compares each
fresh build with its entry: the counts and the file list must be equal and every size within 2
percent (`SIZE_TOLERANCE`). A stale entry fails the gate, so a README never quotes a build that no
longer exists. The example pages are small, so the figures describe these sites and nothing more:
a page with more markup around the same content saves more, one with little markup saves less.

## Scripts

More scripts live in this folder with the harness. Each takes its
roots from [`ops/lib/paths.mjs`](../ops/README.md#finding-the-roots). "release:check" means a step of
[`release/release-check.mjs`](../release/release-check.mjs); the gate is described in the
[release guide](../release/README.md#the-release-check).

| Script | What it does | Called by |
| --- | --- | --- |
| `build-benchmark-baselines.mjs` | Builds the `node-baseline` and `cloudflare-baseline` fixtures, the adapter apps without Astro-AEO | release:check full |
| `run-release-benchmark.mjs` | Rebuilds the Node and Cloudflare adapter fixtures, serves them, and runs the microbenchmark with requests, build output sizes and Worker startup, enforced and complete | release:check full, unless `--skip-performance` |
| `update-benchmark-baseline.mjs` | Writes a committed baseline from a passing, complete benchmark report; needs the report and `--output`, never defaults | `pnpm run benchmark:baseline` |
| `corpus-planning.mjs` | Times corpus planning on the corpus `corpus-fixture.mjs` generates; runs alone or from `run.mjs` | `run.mjs` |
| `examples-markdown.mjs` | Builds every static example and records what its build holds in `results/examples-markdown.json` (see [Example builds](#example-builds)); exports `measureBuild` and `staleReason` | `pnpm run measure:examples`; `examples/examples.test.js` imports it (release:check full) |

The commands that run the harness, from the repository root or inside `astro-aeo/`:

| Command | Does |
| --- | --- |
| `pnpm run benchmark` / `benchmark:check` | The microbenchmark, without or with its ceilings |
| `pnpm run benchmark:audit` | The offline audit of 10,000 pages, with ceilings |
| `pnpm run benchmark:projects` | Real-project and warm-cache evidence against `1.6.0` |
| `pnpm run measure:examples` | Builds the static examples and rewrites `results/examples-markdown.json` when a figure changed |

## Data folders

| Folder | Holds |
| --- | --- |
| `baselines/` | Committed reference measurements that a run compares against. `run.mjs` uses `baseline-2.3.0.json` unless `--baseline` names another file or `none`. `baseline-2.2.0.json`, `baseline-1.6.0.json`, `baseline-1.4.json` and `baseline-postfix-29729bb.json` are the historical references described above. Only `pnpm run benchmark:baseline` writes here, and only to the file `--output` names. |
| `results/` | Reports recorded for earlier releases and kept as evidence: `1.6.0-local.json`, `1.6.0-projects.json` and `2.0.0-projects.json`. Release records written while this folder was `kit/benchmarks/` or `ops/benchmarks/` still name these files at those old paths. Also `examples-markdown.json`, the measured example builds the READMEs quote, which only `pnpm run measure:examples` writes. No other run writes here by default. |
