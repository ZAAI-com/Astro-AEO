# Markdown renderers and optional adapters

`markdown.renderers` extends source-aware Markdown generation. Importable modules default-export
`{ name, apiVersion: 1, render }` and receive immutable page, source, and rendered-HTML input plus
strict JSON options. A renderer can return Markdown, decline, continue with diagnostics, or request
immediate rendered-HTML fallback. Errors diagnose and continue, so a renderer cannot break project
HTML. Inline renderer functions are accepted only for fully prerendered builds.

Astro-AEO also ships two opt-in adapters. Installing an optional peer alone changes nothing:

```js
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
      { module: 'astro-aeo/defuddle' },
    ],
  },
});
```

`astro-aeo/mdx` requires optional peer `@mdx-js/mdx`. It parses but never evaluates MDX, removes
ESM, and accepts JSON-only component mappings. Expressions or unsupported semantic JSX fall back
to the already-rendered HTML. `astro-aeo/defuddle` requires optional peer `defuddle`; it processes
only local rendered HTML, forces synchronous mode, blocks fetching, and returns cleaned HTML to
Astro-AEO's core Turndown converter. Missing optional peers warn and retain normal extraction.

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
