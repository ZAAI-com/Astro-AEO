# Markdown companions

Every eligible page gets a `.md` companion: its authored Markdown when the page supplies it,
otherwise Markdown extracted from the rendered HTML. The `markdown` options are listed in the
[configuration reference](../../engine/config/README.md). Each part is documented where it lives:

- [Serving .md companions and content negotiation](../../request/serving/README.md)
- [Extraction](../extract/README.md): which part of a rendered page becomes Markdown
- [Markdown renderers and optional adapters](../renderers/README.md)
- [Giving a page its own source](../page/README.md#giving-a-page-its-own-source)

Unless `markdown.alternateLink` is `'never'`, each eligible page with HTML (built, or rendered on
demand through the middleware) that has a `<head>` also links to its companion with
`<link rel="alternate" type="text/markdown">`; the option (`'auto'`, `'always'` or `'never'`) is in
the [configuration reference](../../engine/config/README.md).

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `markdown-doc.js` | `renderMarkdownDocument`: the body of a `.md` companion (optional frontmatter, the Markdown, the last-modified footer), and `isoDate`. Edge-safe, used at build and request time. |
| `markdown-companion.js` | `hasMarkdownCompanion`: whether a page publishes a companion under the current config, at build time or at request time. Edge-safe. |
| `page-markdown.js` | `pageMarkdown`: a page's Markdown plus the opt-in footer of links to its known versions. Edge-safe. |
| `alternate-link.js` | Detects, inserts and replaces the `<link rel="alternate" type="text/markdown">` tag in a page's `<head>`. Edge-safe. |
| `build/dotmd.js` | `emitDotMd`: writes the companions through the artifact writer and injects the alternate link into each built page. Build time. |

### Allowed imports

`markdown` may import `page` and `shared`. It is imported by `corpus`, `serving`, `audit` and
`integration`. The folder is mixed: its root files are edge-safe, meaning they are built into
the user's server or edge function and may not import `node:` modules or any Node-zone file;
`build/` is in the Node zone and may read and write files. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `renderMarkdownDocument` is the single definition of what a `.md` file contains. The build writes
  its result and the request-time server (`src/request/serving/serve/markdown.js`) returns it, so
  the two cannot disagree.
- `hasMarkdownCompanion` mirrors `emitDotMd`: Markdown disabled, the `no-dotmd` token,
  `generateMarkdown: false` and, at build time, on-demand pages all mean no companion. A
  request-time plan ignores rendering, because the middleware serves the companion of every page
  that is not opted out. The corpus planner uses the same function.
- `pageMarkdown` adds version links only when the page opts in with `versionLinks: true`, only for
  known `version` alternates with a public HTTP(S) URL (no credentials, query or fragment), and
  never changes the authored text. Companions, full corpora and chunks therefore carry the same
  `pageMarkdown` text, version-link footer included; a companion only wraps it in its optional
  frontmatter and last-modified footer (`renderMarkdownDocument`).
- `emitDotMd` writes no companion for a catalog page published on another origin and records a
  `catalog-foreign-origin-companion` warning, matching the corpus planner, which also excludes
  foreign-origin pages.
- Alternate links: `'auto'` inserts a tag only when the page has none (so re-running is a no-op),
  `'always'` replaces an existing one, `'never'` touches nothing. The href is HTML-escaped. Tags are
  inserted only into a real `<head>`; detection also accepts a bare sequence of `<link>` elements,
  because the detector is a small public helper surface.
- With a deferred artifact writer, the alternate link is a staged HTML transform named
  `markdown-alternate`, not a direct file write.

### Tests

| Test | Covers |
| --- | --- |
| `markdown-doc.test.js` | Frontmatter, the last-modified footer and quoting. |
| `markdown-companion.test.js` | Every opt-out and the build versus request-time difference. |
| `page-markdown.test.js` | Version footers, and that companions, full corpora and chunks share their bytes. |
| `alternate-link.test.js` | Insertion and replacement, including tag-like script text. |
| `build/dotmd.test.js` | `emitDotMd` and the alternate-link detectors. |

`src/engine/integration/golden-output.e2e.test.js` also compares built companions with
`fixtures/golden/golden-1.0/expected.json`, frozen output of the 1.0 release: never refresh it
from the current implementation. All run in the `unit` project:

```bash
pnpm test src/content/markdown/
pnpm test src/engine/integration/golden-output.e2e.test.js
```
