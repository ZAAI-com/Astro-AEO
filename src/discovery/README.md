# Discovery: robots.txt, domain profile and crawler identity

## The universal robots.txt group

`discovery.robots.universalAllow` (default `true`) makes `robots.txt` lead with a `User-agent: *` / `Allow: /` group, so unlisted crawlers see an explicit open policy even when you also name specific bots in `allow`/`disallow`. It is suppressed automatically if you already declare a `User-agent: *` group yourself (via `allow`, `disallow`, or `extraLines`), so there is no duplicate group. Set it to `false` for a named-bots-only policy.

The `custom` policy preserves this renderer. Presets use a frozen, first-party-documented crawler
registry: `open`, `search-open-training-closed`, `retrieval-only`, and `closed`. The registry
covers OpenAI, Anthropic, Perplexity, Google, Microsoft, Apple (`Applebot-Extended`), Meta
(`Meta-ExternalAgent`), Amazon (`Amazonbot`) and Common Crawl (`CCBot`) tokens. Per-token
`allow`/`disallow` overrides are case-insensitive and cannot overlap. Content Signals are emitted
only when all three booleans are supplied, and each `Content-Signal` line is placed inside every
applicable `User-agent` group (Cloudflare treats it as a group directive). When
`i18n.indexes` is `locale`, robots does not advertise a root `# llms.txt:` hint because no root
`/llms.txt` is emitted or served. Robots policies and experimental Content Signals state
preferences, not access control or guaranteed crawler compliance.

## Profile email

`site.profile.origins` maps normalized HTTP(S) origins to overrides of `name`, `description`,
`website`, `email`, `logo`, `sameAs`, and `entityType`. Other fields inherit the shared profile;
`enabled` remains shared. For example, `{ 'https://fr.example.com': { name: 'Exemple' } }`
changes the French host's profile without changing another host. Credentials, paths, queries,
fragments, duplicate normalized origins, and unknown override keys are rejected. Build and runtime
use the same renderer, and an authored `website` still takes precedence over the active origin.

`site.profile.email` is routed into the schema.org profile by value shape: an `http(s)` URL becomes a `contactPoint` (`{ '@type': 'ContactPoint', url }`), a value containing `@` becomes `email`, and anything else becomes `telephone`.

## Crawler identity snapshot

Crawler registry version 2 separates observable User-Agent claims from robots control tokens.
Default robots policy keeps its existing tokens and ordering. The observable registry adds
[Applebot](https://support.apple.com/en-us/119829) and Amazon's
[Amzn-SearchBot and Amzn-User](https://developer.amazon.com/amazonbot), checked against first-party
operator documentation on 2026-10-03. Google-Extended and Applebot-Extended are policy controls,
not observable crawler identities. A User-Agent token is a claim, not operator authentication.
Meta's existing entry retains its prior verification date because its first-party page could not
be retrieved during this review; no new Meta identity is inferred from third-party descriptions.
