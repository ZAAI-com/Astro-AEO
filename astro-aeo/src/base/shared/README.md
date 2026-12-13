# Shared helpers

This feature has no user-facing behavior of its own; this README is for maintainers.

## What it does

`shared` holds the small helpers that several features need and that belong to none of them:
pathname matching and the Astro `base`, stable ordering, hashing, JSON cloning, plain-object
access, locale facts, HTML head editing, Accept negotiation and response helpers, the
configuration error class, and a few Node-only helpers in `node/`. It sits at the bottom of the
dependency order: every feature may import it, and it imports no feature.

## Working on this code

### File map

| File | Zone | Role |
| --- | --- | --- |
| `base-path.js` | edge-safe | Astro `base` helpers: `basePrefix`, `withBase`, `normalizeBase` |
| `compare.js` | edge-safe | `compareCodeUnits`: orders strings by UTF-16 code units, without locale rules. `compareEnglish`: orders strings with a pinned English collation, never the machine's locale, and breaks the collator's ties by code unit so only equal strings compare equal |
| `diagnostics.js` | edge-safe | `uniqueDiagnostics`: drops repeated diagnostics, keeping the first of each |
| `errors.js` | edge-safe | `AeoConfigError`, thrown from `resolveConfig` for a configuration that cannot be defaulted |
| `hash.js` | edge-safe | `canonicalJson`, `sha256Hex`, `sha256Digest`, with Web Crypto only |
| `json-value.js` | edge-safe | `cloneJsonValue`, `immutableJsonValue`, `deepFreeze`: strict, acyclic JSON values safe to freeze and hand to plugins |
| `locale.js` | edge-safe | Locale snapshot from Astro's i18n config, page locale resolution, hreflang alternates |
| `match.js` | edge-safe | Pathname normalization, root-pathname inspection, glob matching, include and exclude |
| `object.js` | edge-safe | `isPlainObject`, `isRecord` |
| `object-path.js` | edge-safe | `getPath`, `setPath`, `deepMerge`; re-exports `isPlainObject` |
| `html/canonical.js` | edge-safe | Canonical URL helpers and loopback and local-development host checks |
| `html/html-document.js` | edge-safe | `parseDocument`: parses HTML with `linkedom/worker` |
| `html/html-head-ranges.js` | edge-safe | Finds, inserts, replaces and removes tags in the HTML head by offset, without reserializing the page |
| `http/accept-contract.js` | edge-safe | `ACCEPT_CONTRACT`: the table that decides whether an Accept header selects Markdown |
| `http/negotiate.js` | edge-safe | `parseAccept`, `prefersMarkdown` |
| `http/respond.js` | edge-safe | Response helpers: media types, ETags, conditional requests, text responses, representation headers |
| `node/module-specifier.js` | Node | The module specifier kernel shared by the build-time resolvers (plugins, renderers, tokenizer, catalogs); `isRootedWithoutDrive` finds a Windows path each resolver must reject off Windows |
| `node/package-version.js` | Node | `readPackageVersion`, `extractionProducer`: the package version and the producer identity the processing cache keys on |
| `node/public-ip.js` | Node | `isPublicIp`, for config-time origin checks and the IndexNow transport |

### Allowed imports

`shared` imports no feature (its row in the
[import table](../../README.md#which-feature-may-import-which) is empty), and every feature may
import it. Files inside `shared` import each other freely within their zone.

`node/` is the only Node-zone part. Everything else here is edge-safe and ends up in consumer
server and edge builds, so it may not import `node:` or a Node builtin, and its only bare import
is `linkedom/worker` (in `html/html-document.js`). Code that needs Node goes in `node/`, and
edge-safe files must not import from `node/`.

### Invariants

- `match.js`, `http/negotiate.js` and `http/respond.js` are in the import closure of all three
  static edge providers, which must stay under 12 files. Adding an import to one of them grows
  every edge build and can break that limit.
- `html/canonical.js` is the only file the `schema` feature imports from outside itself (from
  `src/graph/schema/json.js`), so the schema code could become a package of its own with one helper
  copied. Keep `canonical.js` free of new dependencies; today it imports only
  `html/html-head-ranges.js`.
- `http/accept-contract.js` is the single Accept table. The middleware, the three static edge
  handlers and the `doctor --url` probe of a deployment are all tested against it, and tests
  import it from there directly. Markdown has to be asked for explicitly and
  strictly outrank HTML: a wildcard, a tie, a missing header and a malformed one all resolve to
  HTML.
- Output order never depends on the machine's locale. Sort with `compareCodeUnits` or
  `compareEnglish`, never with `localeCompare`, whose default locale is the machine's
  (`testing/checks/sort-locale.test.js` fails on any call in `src/`).
- `object-path.js` holds the shared plain-object helpers.
- `html/html-document.js` is where pages are parsed; other modules take a `Document` instead of
  importing a parser. The one other `linkedom/worker` import is `src/content/extract/html-to-md.js`,
  which installs linkedom's `DOMParser` as a global only while Turndown loads.
- `node/package-version.js` reads `package.json` through a module-relative URL
  (`../../../package.json`). Moving the file means updating that URL; the architecture guard
  fails on a URL that names no tracked file.

### Tests

| Test | Covers |
| --- | --- |
| `compare.test.js` | `compareCodeUnits` and `compareEnglish` |
| `diagnostics.test.js` | `uniqueDiagnostics`, details compared in any key order |
| `hash.test.js` | Canonical JSON and SHA-256 |
| `json-value.test.js` | JSON cloning and freezing |
| `locale.test.js` | Locale snapshots and alternates, against `testing/contracts/hreflang-url.js` |
| `match.test.js` | Pathname normalization and matching |
| `object.test.js` | `isPlainObject` and `isRecord`, including Proxies whose inspection throws |
| `object-path.test.js` | Path access and merging |
| `html/canonical.test.js` | Canonical URL helpers |
| `http/negotiate.test.js` | Accept parsing, against `http/accept-contract.js` |
| `http/respond.test.js` | Response helpers |
| `node/module-specifier.test.js` | Portable Windows file URLs, and the rooted path without a drive they reject |

Run them with `pnpm test src/shared`. The files without a test of their own are covered through
the features that use them.
