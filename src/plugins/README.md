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
