# How It Works

Astro-AEO hooks into Astro's standard integration lifecycle. Build and runtime processing share the
same staged discovery, extraction, normalization, metadata, graph, validation, and artifact logic.
On `astro build`, generated files and targeted HTML enrichments are buffered until validation and
ownership checks finish, then committed atomically. No separate package build step, external
service, or network self-fetch is required. Redirect stubs and non-HTML outputs are skipped.

In `astro dev`, a middleware serves `robots.txt`, `domain-profile.json`, and `.md` companions live, and renders the aggregate corpora on request. `pages.devDynamicDiscovery` defaults to `'startup'`, so prerendered dynamic routes are enumerated in development as well; see [Dynamic routes and catalogs](../page/README.md#dynamic-routes-and-catalogs) for what each mode does, when a restart is needed, and how overlapping dynamic route patterns are handled. On-demand, CMS-only, and other externally inventoried paths still need a `pages.catalogs` module, and the build output remains the source of truth. If your project redirects its own `/404`, those paths are matched by development-only injected routes so the redirect cannot intercept them; see [Serving .md companions](../serving/README.md#serving-md-companions).

Last-modified dates come from `<meta property="article:modified_time">` when present, otherwise from the git commit history of a static route's source file. Emit `article:modified_time` for precise dates on content-collection pages.
