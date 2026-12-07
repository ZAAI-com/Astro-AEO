---
"astro-aeo": patch
---

Bug fixes:

- `site.defaultLocale: null` now resolves exactly like an omitted key: the resolved configuration holds `undefined`, as its type says, instead of `null`. Generated output was already the same either way; only code that reads the resolved configuration, such as a plugin, notices.
- A sitemap alias `outputFilename` with a space or a non-ASCII character, such as `site map.xml` or `plan-du-site-é.xml`, is now recognized in the percent-encoded spelling a URL carries (`/site%20map.xml`), as it already was in its plain spelling. A catalog page that names that path in URL spelling is now excluded at build time with the warning `catalog-owned-artifact-excluded`, as request-time corpora already excluded it, and a `discovery.robots.sitemapPath` written as `/site%20map.xml` now gets its `Sitemap:` line in `robots.txt` instead of losing it. Names without such characters, like the default `sitemap.xml`, behave as before.
- `astro-aeo audit` now reads a Markdown companion line that holds only one complete HTML tag, such as `<custom-el>` or `</span>`, as the start of an HTML block, as CommonMark does (where no paragraph is open), up to the next blank line. Backticks and fence lines inside that block are no longer taken for code, so layout HTML after them is now reported by `markdown-html-residue` instead of being skipped, and backticks no longer pair across such a block.
