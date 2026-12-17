# robots.txt and the domain profile

Astro-AEO can write your site's `robots.txt`, with a policy that tells search and AI crawlers what they may read, and a domain profile: an identity file at `/.well-known/domain-profile.json` that says who runs the site. Both are off until you turn them on.

Read this page to choose a crawler policy, to allow or block single crawlers, to publish your profile, or to keep a table of every page in your repository. The sitemap and IndexNow have their own pages: [Sitemap](sitemap/README.md) and [IndexNow](indexnow/README.md).

## Example

### robots.txt

Turn it on and pick a policy. `search-open-training-closed` lets search and retrieval bots read the site and asks training crawlers to stay out:

```js
// astro.config.mjs
aeo({
  discovery: { robots: { enabled: true, policy: 'search-open-training-closed' } },
});
```

With that configuration, the [marketing example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/marketing) builds this `robots.txt`:

```text
User-agent: *
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /

User-agent: Google-Extended
Disallow: /

User-agent: Applebot-Extended
Disallow: /

User-agent: Meta-ExternalAgent
Disallow: /

User-agent: Amazonbot
Disallow: /

User-agent: CCBot
Disallow: /

Sitemap: https://www.example.com/sitemap-index.xml
# llms.txt: https://www.example.com/llms.txt
```

The first group allows every crawler. Each group after it names one crawler token (the name a crawler goes by in `robots.txt`) that its operator uses for model training, and disallows it. Search and retrieval bots such as `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `Googlebot` and `bingbot` get no group of their own, so the first group applies to them. The last two lines point to the [sitemap](sitemap/README.md) and to [`llms.txt`](../content/corpus/README.md).

### Domain profile

Turn the profile on and say who you are:

```js
// astro.config.mjs
aeo({
  site: {
    profile: {
      enabled: true,
      name: 'Harbor Street Bakery',
      description: 'A neighborhood bakery.',
      email: 'hello@www.example.com',
    },
  },
});
```

The [local-business example](https://github.com/ZAAI-com/Astro-AEO/tree/main/examples/local-business) builds this `/.well-known/domain-profile.json` from it:

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Harbor Street Bakery",
  "description": "A neighborhood bakery.",
  "url": "https://www.example.com",
  "email": "hello@www.example.com"
}
```

The file is one Schema.org entity. Its `url` is Astro's `site`, unless you set `website`.

## Check it works

```bash
astro build
cat dist/robots.txt
cat dist/.well-known/domain-profile.json
```

You see the two files above, and the build log has a line for each (`astro-aeo: emitted /robots.txt`). In `astro dev` both are answered on request, at `/robots.txt` and `/.well-known/domain-profile.json`.

## Options

The [configuration reference](../engine/config/README.md) shows all of these in one block. The options for `robots.txt` sit under `discovery.robots`:

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `false` | Writes `robots.txt` |
| `policy` | `'custom'` | `'custom'` builds the file from your `allow` and `disallow` lists. `'open'`, `'search-open-training-closed'`, `'retrieval-only'` and `'closed'` are presets |
| `universalAllow` | `true` | With `custom`: starts the file with a group that allows every crawler. Not accepted with a preset |
| `allow` | `[]` | Crawler tokens to allow, such as `['OAI-SearchBot']` |
| `disallow` | `[]` | Crawler tokens to disallow, such as `['GPTBot']` |
| `includeSitemap` | not set | The `Sitemap:` line. Not set: written when the sitemap exists in the build. `true`: always. `false`: never. See [Sitemap](sitemap/README.md) |
| `sitemapPath` | `'/sitemap-index.xml'` | The path the `Sitemap:` line names |
| `includeLlmsTxt` | `true` | Adds the `# llms.txt:` comment line |
| `extraLines` | `[]` | Lines added to the end of the file exactly as you write them |
| `contentSignals` | not set | `{ search, aiInput, aiTrain }`: adds an experimental `Content-Signal` line to every group |

The options for the domain profile sit under `site.profile`:

| Option | Default | What it changes |
|---|---|---|
| `enabled` | `false` | Writes `/.well-known/domain-profile.json` |
| `name` | `''` | The `name` of the entity |
| `description` | `''` | Its `description`; left out when empty |
| `website` | Astro's `site` | Its `url` |
| `email` | `''` | One contact: an email address, a URL or a telephone number (see [below](#profile-email)) |
| `logo` | `''` | Its `logo`; left out when empty |
| `sameAs` | `[]` | Its `sameAs`: links to other profiles of the same entity; left out when empty |
| `entityType` | `'Organization'` | Its `@type`: `Organization`, `Person`, `Blog`, `NGO`, `Community`, `Project`, `CreativeWork`, `SoftwareApplication` or `Thing` |
| `origins` | `{}` | Other values for single domains (see [below](#how-do-i-publish-a-different-profile-on-each-domain)) |

## How do I choose a crawler policy?

Set `policy` to a preset. Every preset writes a `User-agent: *` group first, then one group for each crawler it treats differently:

| Policy | Crawlers without a group | Groups it adds |
|---|---|---|
| `open` | allowed | none |
| `search-open-training-closed` | allowed | `Disallow: /` for the training tokens: `GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `Meta-ExternalAgent`, `Amazonbot`, `CCBot` |
| `retrieval-only` | disallowed | `Allow: /` for the search and retrieval bots: `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Googlebot`, `bingbot` |
| `closed` | disallowed | none |

The default, `custom`, is no preset: you list the crawlers yourself, as the next section shows.

## How do I allow or block one crawler?

Add its token to `allow` or `disallow`.

With a preset, the lists are overrides. A token the preset knows keeps its place and changes its rule; any other token gets a group of its own after them:

```js
robots: {
  enabled: true,
  policy: 'search-open-training-closed',
  allow: ['ccbot'],
  disallow: ['ExampleBot'],
}
```

```text
User-agent: Amazonbot
Disallow: /

User-agent: CCBot
Allow: /

User-agent: ExampleBot
Disallow: /
```

(Shortened: the groups before `Amazonbot` and the last two lines are as in the example above.)

- Overrides ignore letter case: `ccbot` matches `CCBot`.
- A token may not be in both lists. That is a configuration error: `discovery.robots.allow and discovery.robots.disallow overlap at "gptbot"`.

With `custom`, each token gets one group, `allow` first, then `disallow`, in the order you list them:

```js
robots: {
  enabled: true,
  allow: ['OAI-SearchBot', 'Claude-SearchBot'],
  disallow: ['GPTBot', 'ClaudeBot'],
}
```

```text
User-agent: *
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: Claude-SearchBot
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /

Sitemap: https://www.example.com/sitemap-index.xml
# llms.txt: https://www.example.com/llms.txt
```

<a id="the-universal-robotstxt-group"></a>

## How do I write a policy for named bots only?

With the `custom` policy, `discovery.robots.universalAllow` (default `true`) makes `robots.txt` lead with a `User-agent: *` / `Allow: /` group, so unlisted crawlers see an explicit open policy even when you also name specific bots in `allow` and `disallow`. Set it to `false` for a policy that names bots only:

```js
robots: {
  enabled: true,
  universalAllow: false,
  allow: ['OAI-SearchBot'],
  disallow: ['GPTBot'],
}
```

```text
User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Disallow: /

Sitemap: https://www.example.com/sitemap-index.xml
# llms.txt: https://www.example.com/llms.txt
```

- The leading group is left out automatically when you declare a `User-agent: *` group yourself (through `allow`, `disallow` or `extraLines`), so there is never a second one.
- A preset always writes its own `User-agent: *` group. Setting `universalAllow` together with a preset is a configuration error: `discovery.robots.universalAllow cannot be configured with a crawler policy preset.`

## How do I add Content Signals?

Content Signals are an experimental way to say what crawlers may do with your content: use it for search, as input to an AI answer, or to train a model. Give all three booleans:

```js
robots: {
  enabled: true,
  policy: 'open',
  contentSignals: { search: true, aiInput: true, aiTrain: false },
}
```

```text
User-agent: *
Allow: /
# Experimental Content Signals, not part of RFC 9309
Content-Signal: search=yes, ai-input=yes, ai-train=no

Sitemap: https://www.example.com/sitemap-index.xml
# llms.txt: https://www.example.com/llms.txt
```

- The `Content-Signal` line is placed inside every `User-agent` group the file has, because Cloudflare treats it as a directive of a group.
- A file that has no group at all gets a `User-agent: *` group to hold the line.
- An object that leaves one of the three out is a configuration error, such as `discovery.robots.contentSignals.aiTrain must be explicitly set to a boolean.`

<a id="profile-email"></a>

## How do I give the profile a contact?

Set `site.profile.email`. Despite its name it takes one contact of any kind, and the value's shape decides how it is written:

| Value | Written as |
|---|---|
| an `http(s)` URL | `contactPoint` (`{ '@type': 'ContactPoint', url }`) |
| a value containing `@` | `email` |
| anything else | `telephone` |

The URL test comes first, so a contact URL that contains `@` is not taken for an email address. A profile with a contact page, a logo and a social profile looks like this:

```js
profile: {
  enabled: true,
  name: 'Harbor Street Bakery',
  description: 'A neighborhood bakery.',
  email: 'https://www.example.com/contact/',
  logo: 'https://www.example.com/logo.png',
  sameAs: ['https://www.instagram.com/yoursite'],
}
```

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Harbor Street Bakery",
  "description": "A neighborhood bakery.",
  "url": "https://www.example.com",
  "contactPoint": {
    "@type": "ContactPoint",
    "url": "https://www.example.com/contact/"
  },
  "logo": "https://www.example.com/logo.png",
  "sameAs": [
    "https://www.instagram.com/yoursite"
  ]
}
```

## How do I publish a different profile on each domain?

Use `site.profile.origins` when one project serves several domains. It maps an origin (scheme and host, such as `https://fr.example.com`) to other values for `name`, `description`, `website`, `email`, `logo`, `sameAs` and `entityType`:

```js
profile: {
  enabled: true,
  name: 'Example',
  origins: { 'https://fr.example.com': { name: 'Exemple' } },
}
```

This changes the profile of the French host and of no other host.

- A field an origin leaves out comes from the shared profile. `enabled` is always shared.
- Origins are normalized before they are compared. An origin with credentials, a path, a query or a fragment is rejected, and so are two keys that normalize to the same origin and an override key that is not in the list above. Each is a configuration error that names the entry, such as `site.profile.origins["https://fr.example.com"].nme is not a supported profile override.`
- A `website` you wrote still takes precedence over the active origin.
- The build and the server render the profile the same way.

<a id="crawler-identity-snapshot"></a>

## Which crawlers do the presets know?

The presets work from a fixed list that ships with the package. It holds only tokens that the operator of the crawler documents itself, and nothing is looked up while you build:

| Operator | Search | Retrieval for a user | Training |
|---|---|---|---|
| OpenAI | `OAI-SearchBot` | `ChatGPT-User` | `GPTBot` |
| Anthropic | `Claude-SearchBot` | `Claude-User` | `ClaudeBot` |
| Perplexity | `PerplexityBot` | `Perplexity-User` | |
| Google | `Googlebot` | `Google-Extended` | `Google-Extended` |
| Microsoft | `bingbot` | | |
| Apple | | | `Applebot-Extended` |
| Meta | | | `Meta-ExternalAgent` |
| Amazon | | | `Amazonbot` |
| Common Crawl | | | `CCBot` |

- `Google-Extended` and `Applebot-Extended` are policy controls, not observable crawler identities: they exist to be named in `robots.txt`, and no crawler sends them as its User-Agent.
- `Google-Extended` covers retrieval and training together, so `retrieval-only` does not allow it.
- A User-Agent token is a claim, not operator authentication. Anyone can send one.
- Traffic analytics recognizes three more crawlers by their User-Agent: `Applebot`, `Amzn-SearchBot` and `Amzn-User`. They are not in this list, so they change no preset and no token order.

## How do I keep a table of every page in my repository?

Turn on `corpus.urlMap`. Each build then writes a Markdown table of your pages to `docs/Url-Map.md` in the project, a file to commit and review like any other:

```js
aeo({ corpus: { urlMap: { enabled: true } } });
```

```markdown
# Url Map
Generated by astro-aeo on 2026-12-16 at 09:52:57

## Pages

| URL | Markdown | Title | Last modified |
| --- | --- | --- | --- |
| /pricing | /pricing.md | Acme Analytics Pricing and Plans Page | 2026-12-16 |
| / | /index.md | Acme Analytics: Product Overview Page | 2026-12-16 |
```

`corpus.urlMap.outputFilepath` names another file. It must stay inside the project folder, and the file is replaced on every successful build.

## Good to know

- **A policy is a request.** Robots policies and experimental Content Signals state preferences, not access control or guaranteed crawler compliance. To keep a crawler out, block it at your host or firewall.
- **A file of your own wins.** When `public/` already holds `robots.txt` or `.well-known/domain-profile.json`, the build keeps your file, writes none of its own and warns: `/robots.txt is owned by public/. The existing output was retained`. Remove your file, or add the path to `artifacts.replace` (`artifacts: { replace: ['/robots.txt'] }`), to get the generated one.
- **The `Sitemap:` line is decided last.** It is written only when the sitemap it names really exists in the build. [Sitemap](sitemap/README.md) explains the rules and how to force or drop the line.
- **The `# llms.txt:` line is a comment.** It is a hint, not a robots directive, and it is written only when the site has an `llms.txt` at its root. When `i18n.indexes` is `locale`, robots does not advertise a root `# llms.txt:` hint, because no root `/llms.txt` is emitted or served.
- **Both lines need Astro's `site`.** They hold full addresses, so a project without `site` gets neither. With an Astro `base`, both addresses include it.
- **On a server and in `astro dev`.** Both files are answered on request from the same configuration, so a built file and a response on request say the same thing.

<!-- generated:numbers -->

## Numbers and proof

- **Options:** 12 under `discovery.robots` and 9 under `site.profile`, none required. They are listed in the [configuration reference](../engine/config/README.md).
- **Rules:** 13 rule IDs start with `robots-` or `dp-`: what the build and the audit report about this feature. Each is in the [rule reference](https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md).
- **Crawlers:** the robots policy knows 15 crawler names from 9 operators, 7 of them used for AI training, each taken from its operator's own documentation.
- **Follows:** [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) for `robots.txt`: crawler exclusion syntax, not authentication or proof of who a crawler is. The domain profile is an Astro-AEO contract, not a standard.
- **Tests:** beside this code, listed under [Tests](#tests).

<!-- /generated:numbers -->

## Working on this code

This section covers the files directly in `src/discovery/` and its `build/` folder. The two
sub-areas have their own: [sitemap](sitemap/README.md#working-on-this-code) and
[IndexNow](indexnow/README.md#working-on-this-code).

### File map

| File | Role |
| --- | --- |
| `render-robots-txt.js` | `buildRobotsTxt` and `rootLlmsAvailable`: the `robots.txt` body from configuration, site URL, base and two availability flags (sitemap, root `llms.txt`). Pure and edge-safe, used at build and request time. |
| `render-domain-profile.js` | `buildDomainProfile`: the `/.well-known/domain-profile.json` object from configuration and the active origin (with `site.profile.origins` overrides). Pure and edge-safe, used at build and request time. |
| `crawler-registry.js` | Frozen crawler data: `CRAWLER_REGISTRY` (robots control tokens), `ANALYTICS_CRAWLER_REGISTRY` (observable User-Agent tokens), `CRAWLER_REGISTRY_VERSION` and `crawlerRegistryEntry`. Edge-safe. |
| `build/emit-robots-txt.js` | `emitRobotsTxt`: writes `robots.txt` through the artifact writer (owner `robotsTxt`, policy `warn-overwrite`). Called only by the sitemap finalizer. Build time. |
| `build/emit-domain-profile.js` | `emitDomainProfile`: writes the domain profile through the artifact writer (owner `domainProfile`, policy `overwrite`). Build time. |
| `build/url-map.js` | `emitUrlMap`: the optional Markdown table of pages (`corpus.urlMap`, default `docs/Url-Map.md`) under the project root (owner `urlMap`, policy `overwrite`), and `resolveWithinRoot`. Build time. |

### Allowed imports

`discovery` (this folder and both sub-areas) may import `cache`, `output` and `shared`. It is
imported by `serving`, `analytics`, `audit`, `config`, `integration` and the bin entry
(`src/commands/cli/astro-aeo.js`). The folder is mixed. Its root files are edge-safe: they are built
into the user's server or edge function (through `src/request/serving/serve/standalone.js` and
`src/request/analytics/observe.js`), so they may not import `node:` modules or any Node-zone file.
Every `build/` folder (here and in the sub-areas) and `indexnow/cli/` are in the Node zone: they run
in Astro's build or in the CLI and may use the filesystem. Enforced by
`testing/checks/architecture.test.js` (rules and allow table in
[`architecture.config.js`](../../testing/checks/architecture.config.js)).

### Invariants

- `robots.txt` and the domain profile are pure functions of configuration (plus site URL, base and
  the availability flags). The build (`build/emit-*.js`) and the middleware
  (`src/request/serving/serve/standalone.js`) call the same renderer, so a static file and a live
  response never diverge, and the middleware never declines them the way it declines build-owned
  corpus files.
- `crawler-registry.js` is data, not a live lookup: robots generation must be reproducible and must
  never depend on network access. Only tokens their operator documents first-party belong there.
  The observable registry is a separate list so the default robots policy and its token order do
  not change when it grows. Analytics events record `CRAWLER_REGISTRY_VERSION` as
  `registryVersion`.
- Crawler registry version 2 separates observable User-Agent claims from robots control tokens. Default robots policy keeps its existing tokens and ordering. The observable registry adds [Applebot](https://support.apple.com/en-us/119829) and Amazon's [Amzn-SearchBot and Amzn-User](https://developer.amazon.com/amazonbot), checked against first-party operator documentation on 2026-10-03. Google-Extended and Applebot-Extended are policy controls, not observable crawler identities. Meta's existing entry retains its prior verification date because its first-party page could not be retrieved during this review; no new Meta identity is inferred from third-party descriptions.
- The `custom` policy keeps the renderer of 1.2 as a path of its own (`buildCustomRobotsTxt` in `render-robots-txt.js`): without Content Signals, every newline and ordering decision stays byte for byte. The presets render through `buildPresetRobotsTxt` from `CRAWLER_REGISTRY`, and `injectContentSignals` adds the `Content-Signal` lines to the output of either.
- `robots.txt` is written last, by `src/discovery/sitemap/build/sitemap-finalize.js` (run from
  `src/engine/integration/sitemap-finalizer.js` in `astro:build:done`), because its `Sitemap:` and
  `# llms.txt:` lines depend on what the build actually emitted.
- Build output goes through the shared artifact writer (`src/base/output/build/artifacts.js`) with
  an owner name and a conflict policy, never with a direct file write. The owner names are listed in
  `OWNER_ORDER` and diffed against the previous release by
  `release/compatibility-report.mjs`, so renaming one is a breaking change.
- `resolveWithinRoot` confines the URL map to the project root with a path-separator boundary,
  so a sibling folder that shares the root's name prefix is refused.

### Tests

| Test | Project | Covers |
| --- | --- | --- |
| `build/emit-robots-txt.test.js` | `unit` | `buildRobotsTxt`: policies, presets, overrides, Content Signals, sitemap and `llms.txt` lines. |
| `build/emit-domain-profile.test.js` | `unit` | `buildDomainProfile`, including origin overrides and contact routing. |
| `build/url-map.test.js` | `unit` | `resolveWithinRoot` and `emitUrlMap`. |
| `crawler-registry.test.js` | `unit` | The registry is frozen and dated, lookups are case-insensitive, observable identities are versioned apart from robots tokens. |
| `src/request/serving/serve.test.js` | `unit` | Request-time rendering of the standalone `robots.txt`. |
| `src/engine/integration/demo-site.e2e.test.js` | `unit` | A real build of `fixtures/sites/demo`, including `robots.txt` and the domain profile. |
| `src/engine/integration/golden-output.e2e.test.js`, `src/engine/integration/config-compat.e2e.test.js` | `unit` | Byte identity of the whole artifact set, `robots.txt` and the domain profile included. |

The golden suites compare against `fixtures/golden/golden-1.0/expected.json` (output of the
1.0 release) and `fixtures/golden/config-compat/expected-1.6.json` (output of the 1.6.1
release). Both are frozen: never regenerate them from the current implementation.

```bash
pnpm test src/discovery/build src/discovery/crawler-registry.test.js src/request/serving/serve.test.js
pnpm test src/engine/integration/demo-site.e2e.test.js src/engine/integration/golden-output.e2e.test.js src/engine/integration/config-compat.e2e.test.js
```
