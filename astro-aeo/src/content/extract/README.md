# Extraction

`markdown.extraction.selectors` decides which part of a rendered page becomes
Markdown. Selectors are tried in order and the first one with any match wins, so the
default prefers a semantic `<article>` and falls back to `<main>`. If a page has
several top-level matches they are all converted, in document order; a match nested
inside another match is skipped so its content is not emitted twice. With no match,
extraction falls back to `<body>`.

Matches that repeat as items of one list are a listing, not the page: a grid of
`<article>` cards, or a `<ul>` whose `<li>` items each hold one. They are set aside, so a
blog index or a pricing page converts from `<main>` with its heading and intro, and a
post keeps only its own `<article>` when related-post cards follow it. A card still
counts as an item inside a wrapper that holds nothing else, such as its own grid cell.
If only list items match every selector, extraction falls back to `<body>`.

`script`, `style`, `noscript`, `iframe`, and `head` are always dropped, in addition to
`removeSelectors`. `keepSelectors` emits matching elements as minimized raw HTML instead of
converting them, for a widget whose markup carries meaning. It removes presentation
attributes and bare `div`/`span` wrappers, including on a selected root. Removal wins over
keeping, and the always-dropped tags can never be reintroduced this way.

Buttons (except disclosure toggles with `aria-expanded` or `aria-controls`), `svg`,
`template`, `[hidden]`, and `[aria-hidden="true"]` elements are dropped as interface
chrome, unless they wrap an image with alt text. One exception keeps meaningful glyphs: an inline
`aria-hidden="true"` element with no child elements, outside links, buttons, `summary`, `label`,
`pre`, and `code`, is unwrapped to its text when that text is either a separator of at most four
characters (arrows, middle dots and bullets, bars and slashes, dashes, guillemets and angle
quotes, colons) with text on both sides in the same inline run, or a box-drawing tree prefix
(such as `├──`) with text after it. A separator is padded with spaces; a tree prefix is kept
verbatim; an arrow directly after a link stays dropped. Emoji, stars, and check marks are never
kept, since they usually repeat visually hidden text.

A heading's permalink is dropped: a link whose fragment names the heading it sits in or beside,
such as the `#` or `¶` after a heading's text, or Starlight's anchor link after each heading,
whose hidden label ("Section titled …") would otherwise follow every heading as a link. That is
an `<a href="#id">` inside the heading with that `id` (unless the link is the heading's whole
text, which stays a link), or the heading's next or previous element. Links to other fragments,
including a link back to the heading from a paragraph, stay.

Inactive `role="tabpanel"` content survives `hidden` and `aria-hidden="true"`, including
nested panels and their images. Only the panel's own hiding is ignored: unrelated hidden
chrome and hidden descendants still follow the cleanup rules, and explicit removals win.

Figures keep their shown images followed by the caption in emphasis. Alternate states of one
subject (images hidden from assistive technology, `[hidden]`, Starlight's `light:sl-hidden`, or a
`hidden` image shown only in dark mode) are dropped while a shown image remains, so both images of
a before/after comparison survive and adjacent labels are separated by a space. Code blocks become
fences whose language comes from a `language-*` or `lang-*` class, a `data-language` attribute on
the `pre` or `code`, or a filename at the start of a figure caption holding one code block; emit
`data-language` if your highlighter puts the language anywhere else. Image-free charts retain readable text or their accessible label.
Definition lists become a
bold term followed by its description, and tables whose cells are single-span inline
content become GFM pipe tables. `time`, `address`, and `cite` convert to their text.
Tables with `colspan`, `rowspan`, or block content in a cell, and `audio` and `video`,
stay HTML because Markdown cannot express them; that HTML keeps only meaningful
attributes (`href`, `src`, `alt`, `title`, `scope`, `colspan`, `rowspan`, `headers`,
`datetime`, `lang`, `aria-label`, `poster`, `type`) and drops bare `div` and `span`
wrappers. Empty links and images inherit accessible names from `alt`, `aria-label`,
`aria-labelledby`, then `title`.

`astro-aeo audit` reports `markdown-html-residue` for layout markup or presentation
attributes. It separately reports `markdown-raw-html` when at least three non-code
Markdown blocks contain HTML and either the companion contains 30 or more HTML tags,
or tag markup exceeds 25% of the non-code Markdown. A single necessary complex table
does not trigger the volume warning.

Selector options must be arrays. A non-array value, invalid selector, or empty
selector string is a configuration error, not a silent no-op; an empty array is valid.

```js
markdown: {
  extraction: {
    selectors: ['[data-content]', 'article', 'main'],
    removeSelectors: ['nav', 'footer', '.sidebar', '.cookie-banner'],
    keepSelectors: ['.pricing-table'],
  },
}
```

Relative links and image sources in the extracted content are rewritten against the
page's own canonical URL, because a `.md` companion is usually read away from the site
that served it. Fragment links and non-navigational schemes (`mailto:`, `tel:`) are
left exactly as authored.

Rendered ARIA tabs become labelled Markdown sections, including inactive panels and
Starlight tabs whose source conversion falls back to HTML. Panels retain their document
order. Unrelated hidden interface content and explicitly removed elements remain excluded.

The same extractor is available to integrations and tooling without importing
Turndown directly:

```js
import { extractHtml } from 'astro-aeo/extract';

const { markdown, diagnostics } = await extractHtml(html, {
  selectors: ['article', 'main'],
}, { baseUrl: 'https://example.com/page/' });
```

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules.

| File | Role |
| --- | --- |
| `extractor.js` | The pipeline: selector validation (`assertValidSelectors`, `assertValidExtractionOptions`), content-root selection with the `body` and `document` fallbacks, the cleanup sequence `cleanRoot`, and `extractMarkdown`, which also returns the extraction diagnostics. |
| `html-to-md.js` | Builds the shared Turndown converter (`createTurndown`) and loads `turndown` lazily, once, under a temporary `linkedom` `DOMParser`. Also `htmlToMarkdown`, `htmlToMarkdownWithDiagnostics` and `DEFAULT_EXTRACTION`. |
| `dom.js` | Helpers the passes share: `NEVER_CONTENT`, the internal `data-astro-aeo-*` marking attributes, root-inclusive matching, spacing between adjacent parts, tag replacement and accessible names. |
| `heading-links.js` | Pass: removes heading permalinks, the links whose fragment names the heading they sit in or beside. |
| `tabs.js` | Pass: ARIA tab panels become labelled sections. |
| `chrome.js` | Pass: removes interface chrome (copy buttons, icons, decorative hidden elements, templates) but keeps `aria-hidden` glyphs that read as content. |
| `sanitize.js` | Passes: removes event handlers, `style`, `srcdoc`, `srcset`, `ping` and non-HTTP(S), non-`mailto`, non-`tel` URLs; resolves relative URLs against a base; adds accessible names to links and images. |
| `code-blocks.js` | Pass: reshapes highlighter output (Shiki, Expressive Code, Prism, code-window captions) into the `pre > code.language-*` form Turndown fences. |
| `figures.js` | Passes: figures (alternate theme images, captions) and definition lists rewritten into ordinary blocks. |
| `raw-html.js` | Simple-table detection, raw-HTML marking and minimization (presentation attributes dropped), and the Turndown rules for kept HTML, tab labels, image gaps and pipe tables. |
| `src/entries/extract.js` | Entry for `astro-aeo/extract`: `extractHtml` and `DEFAULT_EXTRACTION`. Declarations in `src/entries/extract.d.ts`. |

Every file is edge-safe and runs at build time, at request time and in `extractHtml`.

### Allowed imports

`extract` may import only `shared`. It is imported by `renderers` (through
`src/entries/defuddle.js`), `page`, `serving` and `config` (which validates extraction selectors
with it). The folder is edge-safe: it is built into the user's server or edge function, so it may
not import `node:` modules or any Node-zone file, and its only bare imports are `turndown` and
`linkedom/worker`. Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- One deterministic pipeline serves the build, request-time representations and the public
  `extractHtml`. There is no second converter: the Defuddle adapter hands its cleaned HTML back to
  `htmlToMarkdownWithDiagnostics`.
- The middleware entry's import closure must reach `extractor.js` (`MIDDLEWARE_REACHES` in
  `architecture.config.js`), so the extractor has to stay edge-safe.
- `cleanRoot` runs its passes in a fixed order: never-content and `removeSelectors` removal,
  `keepSelectors` marking, heading permalinks, tab panels, unhiding of panels, chrome, sanitizing,
  code blocks, figures, definition lists, then raw-HTML marking of tables, video and audio. Later
  passes read attributes the earlier ones set, so a reorder changes output; the real-page
  snapshots show it.
- Root selection skips any candidate inside `NEVER_CONTENT` or `removeSelectors`, and the first
  selector with a usable match wins. When none matches, `body` and then the whole document are
  used, and the diagnostics carry a `fallbackReason`.
- `html-to-md.js` installs a `linkedom` `DOMParser` (and `window`) on `globalThis` only while
  `turndown` is imported, never replaces a host parser, and restores the previous globals. A failed
  import is not cached, so the next call retries.
- In `createTurndown`, the strong and emphasis rules are registered before `addKeepRule`, so kept
  elements and tables still win.
- Extraction output outside fenced code holds no `class=`, `data-`, `style=`, `<div`, `<span`,
  `<figure` or `<dl` for the real-page fixtures.

### Tests

| Test | Covers |
| --- | --- |
| `extractor.test.js` | Selector validation, root selection, `cleanRoot` and `extractMarkdown`, including the heading permalinks it drops and the fragment links it keeps. |
| `html-to-md.test.js` | The lazy Turndown loader (shared import, shim restored, retry after failure) and the conversion rules. |
| `tabs.test.js` | ARIA tab panels. |
| `extract.test.js` | The public `extractHtml` entry. |
| `real-pages.test.js` | Markup copied from live pages in `fixtures/html/extract-real`: each `.html` input (with an optional `.options.json`) is compared with its `.md` file snapshot. |

The demo build in `src/engine/integration/demo-site.e2e.test.js` also checks tab panels through
`testing/contracts/tab-panels.js`. All run in the `unit` project:

```bash
pnpm test src/content/extract/
```

The `.md` files in `extract-real` are snapshots of current output, not frozen history. After a
deliberate converter change, review the diff and update them with
`pnpm test src/content/extract/real-pages.test.js -u`.
