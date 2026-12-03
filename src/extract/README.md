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
