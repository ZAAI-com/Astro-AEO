# Extraction: which part of a page becomes Markdown

When a page does not hand over its own Markdown, Astro-AEO extracts its companion (the Markdown copy of the page, at the page's URL with `.md`) from the rendered HTML: it picks the content element, drops navigation and interface controls, and converts the rest to Markdown.

The defaults fit most sites: the content is the `<article>`, or else the `<main>`, and `nav` and `footer` are dropped. Read this page when a companion holds text that is not content (a cookie banner, a sidebar), misses part of the page, or keeps HTML you did not expect.

## Example

Three selector lists under `markdown.extraction` steer the result. Take this page, `src/pages/pricing.astro`:

```html
<body>
  <nav><a href="/">Home</a> <a href="/pricing/">Pricing</a></nav>
  <main>
    <div data-content>
      <div class="cookie-banner">We use cookies. <button>Accept</button></div>
      <h1>Pricing</h1>
      <p>Two plans, billed monthly. Read <a href="/blog/first-post/">why we ship plain files</a>.</p>
      <table>
        <thead><tr><th>Plan</th><th>Price</th></tr></thead>
        <tbody>
          <tr><td>Starter</td><td>$0</td></tr>
          <tr><td>Team</td><td>$20</td></tr>
        </tbody>
      </table>
      <pre><code class="language-bash">npm install astro-aeo</code></pre>
    </div>
    <aside class="sidebar"><h2>Popular posts</h2><a href="/blog/first-post/">First post</a></aside>
  </main>
  <footer>Example Inc.</footer>
</body>
```

With the defaults, `<main>` is the content, so the companion starts with `We use cookies.` and ends with the sidebar's `## Popular posts` section. This configuration names the content element and drops the banner:

```js
// astro.config.mjs
aeo({
  markdown: {
    extraction: {
      selectors: ['[data-content]', 'article', 'main'],
      removeSelectors: ['nav', 'footer', '.cookie-banner'],
    },
  },
});
```

The build then writes this `dist/pricing.md`:

````markdown
# Pricing

Two plans, billed monthly. Read [why we ship plain files](https://www.example.com/blog/first-post/).

| Plan | Price |
| --- | --- |
| Starter | $0 |
| Team | $20 |

```bash
npm install astro-aeo
```

_Last modified: 2026-12-16_
````

The sidebar is outside `[data-content]`, the banner is removed, the link is absolute, the table is a Markdown table and the code block keeps its language.

## Check it works

```bash
astro build
cat dist/pricing.md
npx astro-aeo audit
```

The companion starts with the page's heading and holds no menu, banner or footer text. In `astro dev` the companion is served live, so open `/pricing.md` and reload after each change. The audit reports markup that was left in a companion (`markdown-html-residue`, `markdown-raw-html`) and a companion with no text (`markdown-empty`).

## Options

All three sit under `markdown.extraction` in the integration's options, listed in the [configuration reference](../../engine/config/README.md). Each is a list of CSS selectors.

| Option | Default | What it changes |
|---|---|---|
| `selectors` | `['article', 'main']` | Which element holds the content. Tried in order; the first with a match wins |
| `removeSelectors` | `['nav', 'footer']` | Elements dropped before conversion |
| `keepSelectors` | `[]` | Elements kept as minimized HTML instead of being converted |

A list you set replaces the default, so repeat `'nav'` and `'footer'` in `removeSelectors` to keep dropping them.

Selector options must be arrays. A non-array value, invalid selector, or empty selector string is a configuration error, not a silent no-op; an empty array is valid.

## How do I choose which part of the page is converted?

`markdown.extraction.selectors` decides which part of a rendered page becomes Markdown. Put the most specific selector first:

```js
markdown: {
  extraction: {
    selectors: ['[data-content]', 'article', 'main'],
  },
}
```

- **The first selector with any match wins.** Selectors are tried in order, so the default prefers a semantic `<article>` and falls back to `<main>`.
- **Several matches are all converted**, in document order, if a page has several top-level matches. A match nested inside another match is skipped so its content is not emitted twice.
- **With no match, extraction falls back to `<body>`.**
- **A list of cards is not the page.** Matches that repeat as items of one list are a listing: a grid of `<article>` cards, or a `<ul>` whose `<li>` items each hold one. They are set aside, so a blog index or a pricing page converts from `<main>` with its heading and intro, and a post keeps only its own `<article>` when related-post cards follow it. A card still counts as an item inside a wrapper that holds nothing else, such as its own grid cell. If only list items match every selector, extraction falls back to `<body>`.

## How do I drop something from the companion?

Add its selector to `markdown.extraction.removeSelectors`:

```js
markdown: {
  extraction: {
    removeSelectors: ['nav', 'footer', '.sidebar', '.cookie-banner'],
  },
}
```

Some things are dropped without any setting:

- **Never content.** `script`, `style`, `noscript`, `iframe`, and `head` are always dropped, in addition to `removeSelectors`.
- **Interface controls.** Buttons (except disclosure toggles with `aria-expanded` or `aria-controls`), `svg`, `template`, `[hidden]`, and `[aria-hidden="true"]` elements are dropped, unless they wrap an image with alt text.
- **Heading permalinks.** A heading's permalink is dropped: a link whose fragment names the heading it sits in or beside, such as the `#` or `¶` after a heading's text, or Starlight's anchor link after each heading, whose hidden label ("Section titled …") would otherwise follow every heading as a link. That is an `<a href="#id">` inside the heading with that `id` (unless the link is the heading's whole text, which stays a link), or the heading's next or previous element. Links to other fragments, including a link back to the heading from a paragraph, stay.

For example, `<h2 id="install">Install <a href="#install">#</a></h2>` followed by `<p>Back to <a href="#install">Install</a>.</p>` becomes:

```markdown
## Install

Back to [Install](#install).
```

One exception to the rule for hidden elements keeps glyphs that carry meaning. An inline `aria-hidden="true"` element with no child elements, outside links, buttons, `summary`, `label`, `pre`, and `code`, is unwrapped to its text when that text is one of these:

- a separator of at most four characters (arrows, middle dots and bullets, bars and slashes, dashes, guillemets and angle quotes, colons) with text on both sides in the same inline run. A separator is padded with spaces, so `Home <span aria-hidden="true">→</span> Docs` becomes `Home → Docs`. An arrow directly after a link stays dropped;
- a box-drawing tree prefix (such as `├──`) with text after it. A tree prefix is kept verbatim.

Emoji, stars, and check marks are never kept, since they usually repeat visually hidden text.

## How do I keep a widget as HTML?

Add its selector to `markdown.extraction.keepSelectors`. `keepSelectors` emits matching elements as minimized raw HTML instead of converting them, for a widget whose markup carries meaning:

```js
markdown: {
  extraction: {
    keepSelectors: ['.pricing-table'],
  },
}
```

With that setting, this element:

```html
<div class="pricing-table" style="display:grid" data-plan="team">
  <div><span class="name">Team</span> <strong>$20</strong> <a href="/signup/" class="btn">Sign up</a></div>
</div>
```

is written to the companion as:

```html
Team <strong>$20</strong> <a href="https://www.example.com/signup/">Sign up</a>
```

- It removes presentation attributes and bare `div`/`span` wrappers, including on a selected root.
- Removal wins over keeping, and the always-dropped tags can never be reintroduced this way.

## What does each kind of content become?

- **Links and images.** Relative links and image sources in the extracted content are rewritten against the page's own canonical URL, because a `.md` companion is usually read away from the site that served it. Fragment links and non-navigational schemes (`mailto:`, `tel:`) are left exactly as authored. Empty links and images inherit accessible names from `alt`, `aria-label`, `aria-labelledby`, then `title`.
- **Code blocks** become fences whose language comes from a `language-*` or `lang-*` class, a `data-language` attribute on the `pre` or `code`, or a filename at the start of a figure caption holding one code block; emit `data-language` if your highlighter puts the language anywhere else.
- **Tables** whose cells are single-span inline content become GFM pipe tables. Tables with `colspan`, `rowspan`, or block content in a cell stay HTML because Markdown cannot express them.
- **Figures** keep their shown images followed by the caption in emphasis. Alternate states of one subject (images hidden from assistive technology, `[hidden]`, Starlight's `light:sl-hidden`, or a `hidden` image shown only in dark mode) are dropped while a shown image remains, so both images of a before/after comparison survive and adjacent labels are separated by a space.
- **Charts** without images retain readable text or their accessible label.
- **Definition lists** become a bold term followed by its description.
- **`time`, `address`, and `cite`** convert to their text.
- **`audio` and `video`** stay HTML because Markdown cannot express them.
- **Tabs.** Rendered ARIA tabs become labelled Markdown sections, including inactive panels and Starlight tabs whose source conversion falls back to HTML. Panels retain their document order. Inactive `role="tabpanel"` content survives `hidden` and `aria-hidden="true"`, including nested panels and their images. Only the panel's own hiding is ignored: unrelated hidden interface content and hidden descendants still follow the cleanup rules, and explicit removals win.

A tab group with the tabs "npm" and "pnpm", the second one inactive, becomes:

````markdown
**npm**

```bash
npm install astro-aeo
```

**pnpm**

```bash
pnpm add astro-aeo
```
````

## Why does a companion still hold HTML?

Because Markdown has no syntax for it, or because you asked for it with `keepSelectors`. Tables with `colspan`, `rowspan`, or block content in a cell, and `audio` and `video`, stay HTML. That HTML keeps only meaningful attributes (`href`, `src`, `alt`, `title`, `scope`, `colspan`, `rowspan`, `headers`, `datetime`, `lang`, `aria-label`, `poster`, `type`) and drops bare `div` and `span` wrappers. A table with a merged header cell is written as:

```html
<table><thead><tr><th colspan="2">Plan</th></tr></thead><tbody><tr><td>Starter</td><td>$0</td></tr></tbody></table>
```

`astro-aeo audit` tells you when a companion holds more markup than that:

- `markdown-html-residue` reports layout markup or presentation attributes.
- `markdown-raw-html` reports the volume: at least three non-code Markdown blocks contain HTML and either the companion contains 30 or more HTML tags, or tag markup exceeds 25% of the non-code Markdown. A single necessary complex table does not trigger the volume warning.

## How do I use the extractor in my own code?

The same extractor is available to integrations and tooling without importing Turndown directly:

```js
import { extractHtml } from 'astro-aeo/extract';

const { markdown, diagnostics } = await extractHtml(html, {
  selectors: ['article', 'main'],
}, { baseUrl: 'https://example.com/page/' });
```

For the HTML `<body><nav>Menu</nav><article><h1>Hello</h1><p>See the <a href="../guide/">guide</a>.</p></article></body>`, `markdown` is:

```markdown
# Hello

See the [guide](https://example.com/guide/).
```

and `diagnostics` says which selector won and how much was dropped:

```json
{"strategy":"article","selectedNodes":1,"removedNodes":0,"keptHtmlBlocks":0,"inputCharacters":145,"outputCharacters":53}
```

`strategy` is the selector that matched, or `body` (with a `fallbackReason`) when none did. Options you leave out take the defaults, which the module also exports as `DEFAULT_EXTRACTION`. `baseUrl` is the address relative links are resolved against.

## Good to know

- **A page with its own source skips extraction.** A page that hands over its Markdown (see [Giving a page its own source](../page/README.md#giving-a-page-its-own-source)), or one a [renderer](../renderers/README.md) converts, is not extracted, so these options do not change its companion.
- **A build and a server extract alike.** The companion a server answers with on request comes from the same extractor as the file a build writes.
- **A wrong selector stops the build.** An invalid or empty selector, or a value that is not an array, is a configuration error that names the option, for example `astro-aeo: markdown.extraction.selectors contains an invalid CSS selector: "main[".`

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 3 under `markdown.extraction`, none required. They are listed in the [configuration reference](../../engine/config/README.md).
- **Performance:** a release fails if converting a 100 KB page to Markdown takes more than 150 ms, or 300 ms for a page dense with figures and code (95th percentile).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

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
