# Markdown renderers and optional adapters

A renderer is a module that makes the Markdown of a page, in place of extraction from the rendered HTML. You need one when the rendered HTML is the wrong place to start:

- **Your pages are written in MDX**, and the source says more than its HTML does: a callout is a component in the source and an anonymous box in the HTML. The `astro-aeo/mdx` adapter converts the source.
- **The HTML carries clutter that no selector removes**, such as related links or boilerplate inside the content element. The `astro-aeo/defuddle` adapter cleans the HTML first.
- **You can convert a kind of page better yourself**, from its HTML or from a source of its own. Write a renderer.

Most sites need none: a page that hands over its own Markdown uses that, and every other page is extracted (see [Extraction](../extract/README.md)). Read this page to turn on one of the two adapters or to write a renderer.

## Example

This page, `src/pages/guide.mdx`, uses three components:

```mdx
---
title: Deploy guide
description: How to deploy the site to a static host.
---
import Callout from '../components/Callout.astro';
import Wrapper from '../components/Wrapper.astro';
import InteractiveDemo from '../components/InteractiveDemo.astro';

# Deploy guide

Build the site, then upload the `dist` folder.

<Callout>
Run `astro build` before every upload.
</Callout>

<Wrapper>
The upload replaces every file of the last one.
</Wrapper>

<InteractiveDemo />

## Hosts

| Host    | Command          |
| :------ | :--------------- |
| Netlify | `netlify deploy` |
```

Register the MDX adapter and say what each component becomes:

```js
// astro.config.mjs
aeo({
  markdown: {
    renderers: [
      {
        module: 'astro-aeo/mdx',
        options: {
          components: {
            Callout: { action: 'element', name: 'aside' },
            Wrapper: { action: 'unwrap' },
            InteractiveDemo: { action: 'omit' },
          },
        },
      },
    ],
  },
});
```

The build then writes this companion (the Markdown copy of the page, at the page's URL with `.md`), `dist/guide.md`:

```markdown
# Deploy guide

Build the site, then upload the `dist` folder.

<aside>
Run `astro build` before every upload.
</aside>

The upload replaces every file of the last one.

## Hosts

| Host    | Command          |
| :------ | :--------------- |
| Netlify | `netlify deploy` |

_Last modified: 2026-12-16_
```

(Shortened: the file also holds the blank lines left where the imports and the omitted component stood.) The callout is an `<aside>`, the wrapper is gone but its text stays, the demo is left out, and the table is as you wrote it. Without the renderer, the same page is extracted from its HTML: the callout is an ordinary paragraph and the table comes out as `| Host | Command |` over `| --- | --- |`.

## Check it works

```bash
astro build
cat dist/guide.md
npx astro-aeo audit
```

The companion shows your mapped elements. When a renderer cannot load, or cannot handle a page, the build still succeeds: it warns, the page is extracted from its HTML, and the audit lists the reason, for example:

```text
! [mdx-rendered-html-fallback] MDX component <Callout> has no JSON component mapping; the already-rendered HTML was used without evaluating MDX. (astro-aeo/mdx)
```

## Options

| Option | Default | What it changes |
|---|---|---|
| `markdown.renderers` | `[]` | The renderers to try for each page, in order. An entry is `{ module, options? }`, or a function in a fully prerendered build |

An entry's fields:

| Field | What it holds |
|---|---|
| `module` | A package name (`'astro-aeo/mdx'`), a path from the project root (`'./src/aeo/release-notes.mjs'`), an absolute path or a `file:` URL. A remote URL is a configuration error |
| `options` | Plain JSON handed to the renderer as `input.options`. Functions, class instances and other values that are not JSON are a configuration error |

The option is listed with the other `markdown` options in the [configuration reference](../../engine/config/README.md).

## How do I convert MDX pages from their source?

Install the optional peer and register the adapter. Installing an optional peer alone changes nothing: a renderer runs only when `markdown.renderers` names it.

```bash
npm install @mdx-js/mdx
```

```js
markdown: {
  renderers: [{ module: 'astro-aeo/mdx', options: { components: { Callout: { action: 'element', name: 'aside' } } } }],
}
```

The adapter handles a page whose source is MDX: an `.mdx` page route, a content entry handed over with `defineAeoPage({ source: entry })`, or a catalog descriptor that carries the MDX as `source.body` (see [Pages](../page/README.md#giving-a-page-its-own-source)). For every other page it declines, which means it passes the page on, untouched and without a message, to the next renderer or to extraction.

- **It parses MDX but never evaluates it.** `import` and `export` statements are removed, not run.
- **Component mappings are JSON only.** `{ action: 'element', name: 'aside' }` replaces the component with that HTML element (a lower-case element name; `script`, `style`, `iframe`, `object` and `embed` are refused), `{ action: 'unwrap' }` removes the component and keeps what is inside it, and `{ action: 'omit' }` removes it with its content.
- **Expressions or unsupported semantic JSX fall back to the already-rendered HTML.** That covers a JavaScript expression such as `{version}`, a component with an expression attribute, and a component with no mapping. The adapter then asks for `fallback-to-html`: no further renderer is tried and the page is extracted from its rendered HTML, with the warning `mdx-rendered-html-fallback`.
- **Other failures pass the page on** to the next renderer or to extraction, with a warning: MDX that cannot be parsed (`mdx-parse-failed`) and invalid mappings (`mdx-invalid-component-mapping`).
- **It always runs first**, wherever it stands in the list, and may be registered only once.

## How do I clean noisy HTML before it becomes Markdown?

Install the optional peer and register the adapter:

```bash
npm install defuddle
```

```js
markdown: {
  renderers: [{ module: 'astro-aeo/defuddle' }],
}
```

[Defuddle](https://github.com/kepano/defuddle) finds the main content of a page and removes the clutter around it. The adapter processes only local rendered HTML, forces synchronous mode, blocks fetching, and returns cleaned HTML to Astro-AEO's core Turndown converter, so the Markdown rules are those of [Extraction](../extract/README.md). If Defuddle finds no content or fails, the page goes on to the next renderer or to extraction, with the warning `defuddle-no-content` or `defuddle-failed`; invalid `options` give `defuddle-invalid-options`.

Compare a few companions before and after you turn it on: Defuddle decides for itself what the main content is.

## How do I write my own renderer?

Write a module that default-exports `{ name, apiVersion: 1, render }`, and register its path:

```js
// src/aeo/release-notes.mjs
export default {
  name: 'release-notes',
  apiVersion: 1,
  render({ pathname, html, options }) {
    if (!pathname.startsWith('/releases/')) return { status: 'decline' };
    const changes = [...html.matchAll(/<li data-kind="(\w+)">([^<]+)<\/li>/g)];
    if (changes.length === 0) return { status: 'fallback-to-html' };
    const lines = changes.map(([, kind, text]) => `- **${kind}**: ${text}`);
    return { status: 'rendered', markdown: `# ${options.heading}\n\n${lines.join('\n')}\n` };
  },
};
```

```js
// astro.config.mjs
aeo({
  markdown: {
    renderers: [{ module: './src/aeo/release-notes.mjs', options: { heading: 'Changes' } }],
  },
});
```

For a page `/releases/2-0/` whose HTML holds `<li data-kind="added">Dark mode</li>` and `<li data-kind="fixed">Login on slow networks</li>`, the build writes this companion. Every other page is declined and extracted as before:

```markdown
# Changes

- **added**: Dark mode
- **fixed**: Login on slow networks

_Last modified: 2026-12-16_
```

`render(input)` receives read-only input: the page facts (`pathname`, `routePattern`, `rendering`, `canonicalUrl`), the page's `source` when it has one (`kind`, `path`, `body`, `hash`), the rendered `html` (already rendered locally; Astro-AEO never fetches it), the `extraction` options and your `options` as strict JSON. It may be `async`. It returns one of four results:

| Result | What it means |
|---|---|
| `{ status: 'rendered', markdown }` | This is the Markdown of the page. No further renderer runs |
| `{ status: 'decline' }` | "Not my page." The next renderer is tried, and if none returns Markdown the page is extracted from its rendered HTML. No message is recorded, and the result may carry no other field |
| `{ status: 'continue', diagnostics }` | "I tried and could not." Like a decline, but it must carry at least one diagnostic that says why |
| `{ status: 'fallback-to-html' }` | "Stop here." No further renderer is tried and the page is extracted from its rendered HTML at once |

A diagnostic is `{ code, message, severity? }`, with `severity` one of `'info'`, `'warning'` (the default) or `'error'`. `rendered` and `fallback-to-html` may carry `diagnostics` as well.

A module may also declare `cache: { pure: true, version: '1' }` to say that the same input always gives the same output. The build then reuses its results between builds, and a renderer without the declaration runs again on every build (see [Build cache](../../base/cache/README.md)).

## What happens when a renderer fails?

Errors diagnose and continue, so a renderer cannot break project HTML. The page keeps its HTML, and its companion comes from the next renderer or from extraction.

- **The module cannot be loaded** (a wrong path, a missing optional peer, an export of the wrong shape): the build warns and leaves the renderer out, with the finding `markdown-renderer-load-failed`. On a server, a module that fails to load on request gives `markdown-renderer-runtime-load-failed`.
- **`render()` throws**: the page gets the warning `markdown-renderer-threw` and the next renderer runs.
- **`render()` returns something else** than the four results (a decline with extra fields, a `continue` without a diagnostic, a `markdown` that is not a string): the page gets the warning `markdown-renderer-invalid-result` and the next renderer runs. Diagnostics of the wrong shape are ignored with `markdown-renderer-invalid-diagnostics`.
- **Two renderers have the same `name`**: the later one is left out, with `markdown-renderer-duplicate-name`.

A missing module reads like this in the build log:

```text
[WARN] [astro-aeo] astro-aeo: Markdown renderer "./src/aeo/missing.mjs" failed to load and was omitted; rendered HTML extraction remains available.
```

## Good to know

- **A page with its own Markdown never reaches a renderer.** Markdown from `<AeoPage>`, from a `.md` page route or from a catalog descriptor is published as it is. Renderers run for every other page.
- **Order.** Renderers run one after another in the order of the list, except that `astro-aeo/mdx` always runs first. The first one that returns Markdown wins.
- **Inline functions.** An entry may be a function instead of `{ module }`, but only in `astro build` of a site whose pages are all prerendered. In `astro dev`, with server output or with a page that renders on demand, it is a configuration error: use a module.
- **On a server**, the renderer modules are bundled into the server build and run on request for the companions the server answers with.
- **Missing optional peers warn and retain normal extraction.** `@mdx-js/mdx` and `defuddle` are optional peers of `astro-aeo`; install only the one whose adapter you register.

<!-- generated:numbers -->

## Numbers and proof

- **Rules:** 9 rule IDs start with `markdown-renderer-`, `mdx-` or `defuddle-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Optional packages:** `@mdx-js/mdx` ^3.1.1 for `astro-aeo/mdx` and `defuddle` ^0.19.2 for `astro-aeo/defuddle`. Both are optional peers: install one only when you use its adapter.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

### File map

Edge-safe: built into the user's server or edge function, so it may not import `node:`
modules. Build time: runs in Node inside the integration, never at request time.

| File | Role |
| --- | --- |
| `markdown-renderers.js` | The renderer contract: `resolveMarkdownWithRenderers` runs renderers in order and turns every failure into a diagnostic, and `validateMarkdownRendererModule` checks a module's default export. Edge-safe, used at build and request time. |
| `build/preload-renderers.js` | Build-time preflight (`preloadMarkdownRenderers`), ordering (`orderMarkdownRenderers`), specifier resolution, the inline-renderer check and the data the virtual module needs for runtime imports (`runtimeMarkdownRendererModules`). |
| `runtime/load-renderers.js` | `loadRuntimeMarkdownRenderers`: loads the literal renderer imports once per server graph at request time and checks them against the preflight. Edge-safe. |
| `src/entries/mdx.js` | Entry for `astro-aeo/mdx`: the MDX adapter. Parses an MDX body with the optional peer `@mdx-js/mdx` and never evaluates it. Edge-safe. |
| `src/entries/defuddle.js` | Entry for `astro-aeo/defuddle`: the Defuddle adapter. Cleans rendered HTML with the optional peer `defuddle`, then converts it with `src/content/extract/html-to-md.js`. Edge-safe. |

Both adapters are declared in `src/entries/adapters.d.ts`.

### Allowed imports

`renderers` may import `extract` and `shared` (`extract` only from `src/entries/defuddle.js`). It is
imported by `page` (`buildPage` calls the dispatcher), `serving` (runtime loading) and
`integration` (preflight). The folder is mixed: the root file, `runtime/` and both adapters are
edge-safe, meaning they are built into the user's server or edge function and may not import
`node:` modules or any Node-zone file; `build/` is in the Node zone. Each adapter may import its
own peer and nothing else outside the bare-import allowlist (`BARE_ALLOW_PER_FILE`). Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- A renderer failure is a representation failure, never a project-HTML failure. A throw, an
  invalid result, a decline with extra fields, a `continue` without a diagnostic or a non-string
  `markdown` is diagnosed and the next renderer runs. `fallback-to-html` stops the chain. When no
  renderer returns Markdown, rendered-HTML extraction is used.
- Renderers run serially. The MDX adapter takes the first slot wherever it appears in the
  configuration and may be registered only once; every other renderer keeps its configured order.
  Duplicate names are omitted with a diagnostic.
- A renderer receives frozen input: the page facts, the frozen source and immutable JSON
  extraction options and renderer options.
- Importable renderers are preflighted in `astro:config:done`, before Vite creates the server
  graph. A module that fails to load is omitted with a `markdown-renderer-load-failed` diagnostic,
  so it can never break the HTML build or server startup. The message includes the reason only for
  a `MarkdownRendererShapeError`, which this package authors; an arbitrary import error can carry
  paths or secrets and is never surfaced. A Windows path rooted without a drive letter (such as
  `\site\renderer.mjs`) in a build on another platform is omitted the same way, with a shape error
  that says the drive is missing; a remote URL stays a configuration error.
- Inline renderer functions cannot cross the build/runtime module boundary. They are accepted only
  for fully prerendered builds, which `assertInlineMarkdownRenderersSupported` checks after routes
  resolve.
- At request time a loaded module must keep its preflight name and cache declaration. Any runtime
  load or contract failure becomes a renderer that only reports a diagnostic, so rendered-HTML
  extraction still works.
- The preflight imports through a `Function`-constructed native `import()`, because Vite's module
  runner may already be closed. That is only allowed in `build/` (edge-safe code may not use the
  `Function` constructor or a computed `import()`).
- `astro-aeo/mdx` parses but never compiles, runs, evaluates or imports the ESM of an MDX body.
- `astro-aeo/defuddle` forces synchronous mode, disables Defuddle's own Markdown output and debug
  mode, and replaces `fetch` with one that refuses network access. The extract Turndown converter
  stays the only Markdown converter.

### Tests

| Test | Covers |
| --- | --- |
| `markdown-renderers.test.js` | Dispatch: order, diagnostics, invalid results and the fallback request. |
| `build/preload-renderers.test.js` | Preflight, MDX ordering, specifier resolution and the error-message rule. |
| `runtime/load-renderers.test.js` | Runtime loading, caching and isolation of failures. |
| `mdx.test.js` | The MDX adapter, including that ESM is never evaluated. |
| `defuddle.test.js` | The Defuddle adapter and the shared converter. |

Renderer reuse by the processing cache is covered in `src/base/cache/incremental.test.js`. All run
in the `unit` project; both optional peers are dev dependencies, so the adapter tests run
everywhere:

```bash
pnpm test src/content/renderers/
```
