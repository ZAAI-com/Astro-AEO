# Plugin API

Plugins use the stable API version 1 object at the package root:

```js
const plugin = {
  name: 'example-metadata',
  apiVersion: 1,
  setup(api) {
    api.on('page:metadata', ({ value }) => ({ action: 'keep' }));
    api.claimArtifact({ id: 'feed', pathname: '/answer-feed.txt' });
  },
  runtime: {
    entrypoint: new URL('./src/aeo-runtime-plugin.js', import.meta.url),
    options: { label: 'Answers' },
  },
};

aeo({ plugins: [plugin] });
```

Hooks run sequentially in configured order through `page:discovered`, `page:extract`,
`page:transform`, `page:metadata`, `graph:build`, `rag:record`, `artifact:generate`, `artifact:validate`, and
`build:complete`. Inputs are immutable; a hook keeps, replaces, or isolates its current scope.
Runtime modules use literal entrypoints and strict JSON options. Omitting runtime `options` leaves
`api.options` undefined, while an explicit JSON `null` remains `null`. Graph replacements are
reconciled with unchanged authored JSON-LD before Astro-AEO regenerates its one managed script, so
build and runtime corpora use the same final graph. Artifact claims are exact
app-relative pathnames, and runtime page access never exposes raw requests, cookies, credentials,
or arbitrary rendering. The built-in semantic pipeline uses this same dispatcher.

Register a hook with `{ recoverable: true }` to warn and retain its last valid input when
that hook throws. Later hooks continue. Malformed results or replacements, explicit
isolation, setup errors and module failures still fail closed. Build and runtime must
register the same recovery setting. Only `rag:record` accepts `{ action: 'drop' }`, which
drops that record without isolating the page. Artifact hooks receive an `ArtifactEnvelope`
(`Artifact` is its alias): `{ claim, representation }`, with a null representation before
generation. `ArtifactClaim` and `ArtifactRepresentation` describe those actual boundaries.

Hooks on `page:discovered`, `page:extract`, `page:transform`, `page:metadata`, `graph:build`,
and `rag:record` may declare themselves pure:

```js
api.on('page:metadata', hook, { cache: { pure: true, version: '2' } });
```

The declaration is recorded in the build's hook manifest and checked when the runtime module
loads. A runtime module that registers different hooks or different declarations than the build
fails to load, and its stages isolate.

With the processing cache enabled, a build reuses a stage's earlier result instead of running
its hooks when every hook on that stage is pure and the previous run was clean (no
diagnostics, isolation or drop). The cache key covers the stage input, each hook's plugin
name, position, `version` and `recoverable` setting, and the plugin's declared
`runtime.options`. Bump `version` whenever the output can change for any other reason, such
as options captured only in the plugin factory's closure or an upgraded dependency.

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
