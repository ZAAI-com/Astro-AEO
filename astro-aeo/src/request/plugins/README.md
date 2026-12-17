# Plugin API

A plugin is an object with hooks that Astro-AEO calls while it processes your pages. A hook can change a page's content, metadata, JSON-LD graph or RAG records, leave a page out, or fill a file that the plugin owns.

Read this page when the options do not cover what you need, or to write an extension for others. The API is stable at version 1 (`apiVersion: 1`), and its types (`AstroAeoPlugin` and the others named below) are exported from the package root, `astro-aeo`.

## Example

This plugin shortens every page title and adds one file of its own:

```js
// astro.config.mjs
const answerFeed = {
  name: 'answer-feed',
  apiVersion: 1,
  setup(api) {
    // Shorten every page title to the part before the colon.
    api.on('page:metadata', ({ value }) => ({
      action: 'replace',
      value: { ...value, title: value.title.split(':')[0] },
    }));

    // Own one extra file and fill it during the build.
    api.claimArtifact({ id: 'feed', pathname: '/answer-feed.txt' });
    api.on('artifact:generate', ({ value }) => {
      if (value.claim.id !== 'feed') return;
      const body = `${value.pages.map((page) => page.pathname).join('\n')}\n`;
      return {
        action: 'replace',
        value: { ...value, representation: { body, contentType: 'text/plain; charset=utf-8' } },
      };
    });
  },
};

aeo({ plugins: [answerFeed] });
```

Added to the [blog example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/blog), it turns the title "Field Notes: A Blog About Static Sites" into "Field Notes" in `llms.txt`:

```markdown
# Field Notes

## Posts

- [Why Static Sites Still Win in Practice](/blog/first-post.md): The case for shipping plain files.

## Pages

- [Field Notes](/index.md): Notes on building fast static sites.
```

And the build writes `dist/answer-feed.txt`:

```text
/blog/first-post
/
```

## Check it works

```bash
astro build
cat dist/answer-feed.txt
npx astro-aeo audit
```

The build log counts the files of a plugin under its name:

```text
[astro-aeo] astro-aeo: artifact registry wrote 5 artifact(s): dotmd=2, llmsFullTxt=1, llmsTxt=1, plugin:answer-feed=1
```

A hook that fails on a page does not show in the build log: the page is left out and the build goes on. The audit reports it, with the plugin, the hook and the page (here a `page:transform` hook that threw):

```text
build
  x [plugin-hook-failed] Plugin "answer-feed" could not complete page:transform; its affected output was isolated. (/blog/first-post)
```

## The plugin object

| Field | Required | What it is |
|---|---|---|
| `name` | yes | A name that is not empty and is used by no other plugin. Names that start with `astro-aeo:` are reserved |
| `apiVersion` | yes | `1` |
| `setup(api)` | yes | Registers the hooks and claims. It returns nothing, and a hook or claim registered after it has finished is an error |
| `runtime` | no | `{ entrypoint, options? }`: a module that registers the same hooks on a server (see [How do I run a plugin on a server?](#how-do-i-run-a-plugin-on-a-server)) |

`setup` receives `api` (`AstroAeoPluginApi`):

| Member | What it does |
|---|---|
| `api.command` | `'dev'`, `'build'` or `'preview'` |
| `api.options` | The `runtime.options` of the plugin. Present only in a runtime module |
| `api.on(stage, hook, options?)` | Registers a hook. `options` may hold `recoverable` and, on some hooks, `cache` |
| `api.claimArtifact({ id, pathname, replace? })` | Claims one file for the plugin to fill |

## Hooks

Hooks run sequentially in configured order through `page:discovered`, `page:extract`, `page:transform`, `page:metadata`, `graph:build`, `rag:record`, `artifact:generate`, `artifact:validate`, and `build:complete`. Within one hook name, the plugins run in the order of the `plugins` list, and each receives what the one before it returned.

| Hook | When it runs | `value` it receives | What it may return |
|---|---|---|---|
| `page:discovered` | Once per page, before the page's content is read | The page's descriptor (`PageDescriptor`): its `pathname`, plus the fields a catalog supplied | A descriptor with the same `pathname`. Isolating leaves the page out |
| `page:extract` | Once per page, after its content is extracted | `{ representations, extraction, source }`: the page's `html`, `markdown` and `plainText`, its extraction numbers (`ExtractionDiagnostics`, or `null`) and its source | The same three fields. Isolating leaves the page out |
| `page:transform` | Once per page, after `page:extract` | The whole page record (`AeoPageRecord`) | A valid page record with the same `id` and `pathname`. Isolating leaves the page out |
| `page:metadata` | Once per page, after `page:transform` | The page's `metadata`: `{ title, description?, image?, canonicalSource? }` | Metadata with a `title`. Isolating leaves the page out |
| `graph:build` | Once per page, after Astro-AEO has built the page's JSON-LD graph | `{ html, page, site, graph, normalizedGraph, explicit }` (a build adds a few fields of its own) | The same shape with another `graph`. `page.id`, `page.pathname` and `site` stay as they are. Isolating leaves the page without a managed graph |
| `rag:record` | Once per RAG record, when `corpus.rag` is on | One record (`RagRecordV1`) | The record with other `metadata`. `{ action: 'drop' }` removes the record. Isolating withholds the export |
| `artifact:generate` | Once per claimed file | An `ArtifactEnvelope`: `{ claim, representation: null }`, and in a build also `pages` (the `id` and `pathname` of every page) | The envelope with a `representation`: `{ body, contentType }`. Isolating leaves the file out |
| `artifact:validate` | Once per claimed file, after `artifact:generate` | `{ claim, representation }` | The same shape. Isolating leaves the file out |
| `build:complete` | Once per build, after every file is staged and before any is written | `{ pages, artifactPaths, diagnostics: { error, warning, info } }`: the page count, the claimed paths and the diagnostic counts | Nothing that is read back. Isolating adds the error `plugin-build-complete-isolated` |

Notes on the table:

- **`page:transform` must keep the record consistent.** `title` equals `metadata.title`, `description` equals `metadata.description` (or `''`), and `markdown` equals `representations.markdown` (or `''`). Change both sides together, or the replacement is refused.
- **`graph:build` replacements are reconciled.** They are reconciled with unchanged authored JSON-LD before Astro-AEO regenerates its one managed script, so build and runtime corpora use the same final graph.
- **`rag:record` may only enrich.** A replacement may enrich flat metadata. Every other field must stay as it is, and so must the `url`, `pathname`, `locale`, `language`, `contentVersion` and `versionGroup` inside `metadata`. To change text, use `page:transform`. More in [RAG records](../../content/corpus/rag/README.md).
- **`build:complete` runs in builds only.** A server never calls it. The blog example above hands it `{"pages":2,"artifactPaths":["/answer-feed.txt"],"diagnostics":{"error":0,"warning":0,"info":0}}`.

### What a hook receives

Every hook is called with one object (`AstroAeoPluginHookInput`):

| Field | What it is |
|---|---|
| `value` | The value of the table above. Inputs are immutable: change a copy and return it |
| `pathname` | The page, record or file the call is about. Absent on `build:complete` |
| `mode` | `'build'` in `astro build`, `'runtime'` on a server and in `astro dev` |
| `pages` | On a server only: handles to the pages Astro-AEO already knows (filled for the artifact hooks, empty for the others). Each has `id`, `pathname` and `read()`, which resolves to the page's sanitized record (`RuntimePluginPageRecord`) or `null` |

Runtime page access never exposes raw requests, cookies, credentials, or arbitrary rendering.

### What a hook may return

A hook keeps, replaces, or isolates its current scope (the page, record or file the call is about). It may be `async`.

| Result | Effect |
|---|---|
| nothing, or `{ action: 'keep' }` | The value stays as it is |
| `{ action: 'replace', value }` | The next hook, and Astro-AEO, use `value`. It must pass the check of its hook (the last column of the table) |
| `{ action: 'isolate' }` | The scope is left out, as the table says per hook |
| `{ action: 'drop' }` | Only `rag:record` accepts it. It drops that record without isolating the page |

Every result may also carry `diagnostics`: a list of `{ code, message, severity? }`, where `severity` is `'info'`, `'warning'` (the default) or `'error'`. Astro-AEO keeps the code and the severity, and replaces the message with a fixed sentence that names the plugin and the hook.

## How do I add a file of my own?

Claim its path in `setup`, then give it a body in `artifact:generate`, as the example does. Artifact hooks receive an `ArtifactEnvelope` (`Artifact` is its alias): `{ claim, representation }`, with a null representation before generation. `ArtifactClaim` and `ArtifactRepresentation` describe those actual boundaries.

- **A claim is one exact path.** Artifact claims are exact app-relative pathnames, such as `/answer-feed.txt`. Each claim of a plugin needs its own `id`.
- **Every `artifact:generate` hook sees every claim.** Check `value.claim.id` before you answer.
- **A file without a body is an error.** When no hook leaves a `representation` with a string `body` and a string `contentType`, the build reports `plugin-artifact-missing` and writes nothing for that claim.
- **A file your project owns wins.** A path that a project route or a `public/` file already serves stays with the project, unless the claim sets `replace: true`.
- **On a server the content type is checked too.** A claim served on request needs a content type of 1 to 200 characters with a `/` and no control characters. The build applies the same check to such a claim, so a type the server would refuse fails the build with `plugin-artifact-missing` instead of failing every request.

## How do I run a plugin on a server?

A hook registered in `astro.config.mjs` runs in `astro build` only, because a function cannot cross into the server build. To run hooks on a server and in `astro dev` as well, put the plugin in a module of its own and name that module in `runtime`:

```js
// src/aeo-runtime-plugin.js: the same object serves the build and the server.
export default {
  name: 'answer-feed',
  apiVersion: 1,
  setup(api) {
    api.claimArtifact({ id: 'feed', pathname: '/answer-feed.txt' });
    api.on('artifact:generate', ({ value, mode, pages = [] }) => {
      // On a server, `pages` lists the pages Astro-AEO knows; in a build, `value.pages` does.
      const known = mode === 'runtime' ? pages : (value.pages ?? []);
      const label = api.options?.label ?? 'Pages';
      const body = `${label}\n${known.map((page) => page.pathname).join('\n')}\n`;
      return {
        action: 'replace',
        value: { claim: value.claim, representation: { body, contentType: 'text/plain; charset=utf-8' } },
      };
    });
  },
};
```

```js
// astro.config.mjs
import answerFeed from './src/aeo-runtime-plugin.js';

aeo({
  plugins: [
    {
      ...answerFeed,
      runtime: {
        entrypoint: new URL('./src/aeo-runtime-plugin.js', import.meta.url),
        options: { label: 'Answers' },
      },
    },
  ],
});
```

Added to the [ssr example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/ssr), whose pages render on demand, the server builds the file per request:

```bash
curl -i http://localhost:4321/answer-feed.txt
```

```text
HTTP/1.1 200 OK
content-type: text/plain; charset=utf-8
etag: "176e8a15012bd9a6e2dcb9eaf80179fde2e25b1ab9a3750f7c8b0fbdb85a3d07"

Answers
/
/items/widget
```

(Shortened: the `Date` and connection headers are left out.)

The rules for a runtime module:

- **The module exports the plugin.** Its default export is an object with the same `name`, `apiVersion: 1` and a `setup` function.
- **It registers what the build registered.** The hooks, their `cache` and `recoverable` settings and the claims are recorded during the build and checked when the runtime module loads. A runtime module that registers different hooks or different declarations than the build fails to load, and its stages isolate (reported as `plugin-runtime-module-failed`).
- **The entrypoint is literal and local.** Runtime modules use literal entrypoints: a local file or a package import. Relative and absolute paths resolve against the Astro project root. A URL with any scheme other than `file:` is rejected, so loading a plugin is never a network operation.
- **Options are strict JSON.** Omitting runtime `options` leaves `api.options` undefined, while an explicit JSON `null` remains `null`.
- **Pages are read-only handles.** A runtime hook reads only pages Astro-AEO already listed, through `pages`. It cannot supply a pathname, request, headers, cookies, credentials or rewrite target of its own.
- **Two claims on one path fail.** On a server, two claims on one path, or a claim on a path Astro-AEO itself generates, answer `500` instead of choosing one.

## How do I keep one failing hook from losing a page?

Register a hook with `{ recoverable: true }` to warn and retain its last valid input when that hook throws. Later hooks continue.

```js
api.on('page:transform', hook, { recoverable: true });
```

The build then records the warning `plugin-hook-recovered` and keeps the page. Malformed results or replacements, explicit isolation, setup errors and module failures still fail closed: the affected output is left out instead of being published wrong. Build and runtime must register the same recovery setting.

Without `recoverable`, each failure isolates the scope and adds one of these errors:

| Diagnostic | Cause |
|---|---|
| `plugin-hook-failed` | The hook threw |
| `plugin-invalid-result` | The result is not one of the four results above, or a `replace` has no `value` |
| `plugin-invalid-replacement` | The replacement cannot be serialized, or does not pass the check of its hook |
| `plugin-invalid-diagnostics` | The `diagnostics` list is malformed |
| `plugin-scope-isolated` | The hook returned `{ action: 'isolate' }` without diagnostics of its own |
| `plugin-runtime-module-failed` | A runtime module did not load, or differs from the build |

A plugin that is not valid (no name, a duplicate name, a reserved name, another `apiVersion`), or whose `setup` throws, stops the build with a configuration error.

## How do I let the build reuse a hook's result?

Hooks on `page:discovered`, `page:extract`, `page:transform`, `page:metadata`, `graph:build`, and `rag:record` may declare themselves pure (the same input always gives the same output):

```js
api.on('page:metadata', hook, { cache: { pure: true, version: '2' } });
```

With the processing cache enabled (see [Build cache](../../base/cache/README.md)), a build reuses a stage's earlier result instead of running its hooks when every hook on that stage is pure and the previous run was clean (no diagnostics, isolation or drop).

- **What the cache key covers.** The stage input, each hook's plugin name, position, `version` and `recoverable` setting, and the plugin's declared `runtime.options`.
- **When to change `version`.** Bump `version` whenever the output can change for any other reason, such as options captured only in the plugin factory's closure or an upgraded dependency.
- **Servers check the declaration.** The declaration is recorded in the build's hook manifest and checked when the runtime module loads.

<!-- generated:numbers -->

## Numbers and proof

- **Stages:** 9 (`page:discovered`, `page:extract`, `page:transform`, `page:metadata`, `graph:build`, `rag:record`, `artifact:generate`, `artifact:validate` and `build:complete`).
- **Rules:** 6 rule IDs start with `plugin-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

The public plugin types (`AstroAeoPlugin`, the stage union, `CacheDeclaration` and the artifact
types) are declared in `src/entries/index.d.ts`, not in this folder.

### File map

| File | Role |
| --- | --- |
| `stages.js` | `PLUGIN_STAGES`: the lifecycle stages in the order they run. Edge-safe. |
| `safe-diagnostics.js` | Safety helpers both dispatchers share: `immutablePipelineInput` (serialize, clone and freeze a value before a hook sees it) and `sanitizeDiagnostics` (keep a hook diagnostic's code and trusted context, drop its free-form text). Edge-safe. |
| `plugin-recovery.js` | `recoveredHookDiagnostic`: the `plugin-hook-recovered` warning for a `recoverable` hook that threw. Edge-safe. |
| `plugin-validation.js` | Shape guards for values crossing a hook: `isPageDescriptor`, `isPageRecord`, `isPageMetadata`, `isExtractionEnvelope`, `isGraphEnvelope`, and `isRepresentation` (the artifact representation a runtime plugin may serve). Edge-safe, used at build and request time. |
| `build/dispatcher.js` | `createPluginDispatcher`: validates plugin definitions, runs `setup`, records hooks, cache declarations and artifact claims, runs each stage's hooks in order with isolation and recovery, and builds the `runtimeManifest`. Also `PLUGIN_PAGE_LOSS_CODES`. Build time. |
| `build/runtime-modules.js` | `runtimePluginModules` and `resolveRuntimePluginSpecifier`: turn the runtime manifest into literal module specifiers for the consumer's Vite graph. Build time. |
| `runtime/runtime-plugins.js` | Request-time half: loads and checks runtime modules against the build manifest (`loadRuntimePlugins`), finds a plugin artifact claim (`runtimePluginArtifactFor`), builds fixed page handles and serves a plugin-owned artifact. Edge-safe. |

### Allowed imports

`plugins` may import `output`, `page`, `schema` and `shared`. It is imported by `serving` and
`integration`. The folder is mixed. Its root files and `runtime/` are edge-safe: they are built into
the user's server or edge function through `src/request/serving/`, so they may not import `node:`
modules or any Node-zone file. `build/` is in the Node zone and runs only inside Astro's build or
development server. Enforced by `testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../../testing/checks/architecture.config.js)).

### Invariants

- `PLUGIN_STAGES` is the single ordered stage list; both dispatchers read it. `CACHEABLE_STAGES`
  in `build/dispatcher.js` must be edited together with the `on()` overload's stage union in
  `src/entries/index.d.ts`.
- The built-in semantic pipeline uses this same dispatcher: `src/graph/semantic/semantic-plugin.js`
  is passed as an internal plugin, and internal plugins run before user plugins on every stage.
- A hook never sees a mutable or non-serializable value: inputs pass through
  `immutablePipelineInput`, replacements are cloned and frozen.
- A thrown value never crosses into a diagnostic: `recoveredHookDiagnostic` records the sanitized
  plugin name and the stage, and an isolated hook's diagnostic carries no thrown value either.
  `sanitizeDiagnostics` keeps the code of a diagnostic a plugin returns but never persists its
  free-form text. It reads each diagnostic's `code`, `message` and `severity` once, so a getter
  cannot pass validation and then return another value.
- The runtime half is checked against the build: `loadRuntimePlugins` rejects a module whose
  registered stages, hook count, cache declarations, recovery settings or artifact claims differ
  from the `runtimeManifest`, and that plugin's stages isolate. Modules load once per server graph
  and command.
- Runtime entrypoints are local files or package imports. Relative and absolute paths resolve
  against the Astro project root; any URL scheme other than `file:` is rejected, so loading a
  plugin is never a network operation.
- A runtime plugin reads only pages Astro-AEO already enumerated, through fixed lazy handles. It
  cannot supply a pathname, request, headers, cookies, credentials or rewrite target of its own.
- A runtime artifact claim is held to one representation check, `isRepresentation` (a string
  body, a content type of 1 to 200 characters with a `/` and no control characters), at build and
  request time. The build reports `plugin-artifact-missing` when the generated or validated
  representation fails it, so a type the request handler would refuse does not build silently.
- Artifact claims are exact app-relative pathnames. At request time, two claims on one path, or a
  claim on a path Astro-AEO itself generates, fail closed. A path the project owns wins unless the
  one claimant opted into `replace` during build setup.
- A hook's cache identity leaves out the runtime entrypoint, which is usually an absolute path, so
  cache keys do not depend on the checkout location.
- `PLUGIN_PAGE_LOSS_CODES` names the isolations that lose a live page (as opposed to
  `plugin-scope-isolated`). Code that reasons about inventory completeness, such as IndexNow's
  removal check in `src/engine/integration/build-done.js`, reads this list instead of restating it.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `build/dispatcher.test.js` | `unit` | Sequential hooks with frozen values, isolation without persisting thrown values, diagnostic fields read once, page-loss codes. |
| `build/runtime-modules.test.js` | `unit` | Manifest order, project-root resolution, omitted versus `null` options, rejection of remote URLs. |
| `runtime/runtime-plugins.test.js` | `unit` | Exact claims, ownership and replacement, encoded pathnames, duplicate claims and a content type without a slash failing closed. |
| `plugin-validation.test.js` | `unit` | The shape guards for pages, descriptors, metadata, extraction envelopes and artifact representations. |
| `src/engine/integration/build-stages/plugin-artifacts.test.js` | `unit` | The build-time representation check of runtime artifact claims. |
| `plugin-version-validation.test.js` | `unit` | Version fields failing closed in hook replacements. |
| `recovery.test.js` | `unit` | `recoverable` hooks across the build dispatcher and the runtime loader, and `rag:record` drops. |
| `src/request/serving/middleware-plugin.test.js` | `unit` | Runtime plugins inside the middleware. |

```bash
pnpm test src/request/plugins src/engine/integration/build-stages src/request/serving/middleware-plugin.test.js
```
