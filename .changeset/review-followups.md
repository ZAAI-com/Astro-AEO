---
"astro-aeo": patch
---

Bug fixes:

- `site.defaultLocale: null` now resolves exactly like an omitted key: the resolved configuration holds `undefined`, as its type says, instead of `null`. Generated output was already the same either way; only code that reads the resolved configuration, such as a plugin, notices.
- A sitemap alias `outputFilename` with a space or a non-ASCII character, such as `site map.xml` or `plan-du-site-é.xml`, is now recognized in the percent-encoded spelling a URL carries (`/site%20map.xml`), as it already was in its plain spelling. A catalog page that names that path in URL spelling is now excluded at build time with the warning `catalog-owned-artifact-excluded`, as request-time corpora already excluded it, and a `discovery.robots.sitemapPath` written as `/site%20map.xml` now gets its `Sitemap:` line in `robots.txt` instead of losing it. Names without such characters, like the default `sitemap.xml`, behave as before.
