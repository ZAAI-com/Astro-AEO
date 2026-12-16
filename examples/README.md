# Examples

Small, complete Astro projects, one per kind of site. Each README says what the example shows and how to run it. The first eight in the table are short recipes: which files to read, what the build produces, and how to make it yours. Every release builds and audits all of them.

## Start from one

Copy the folder of the example closest to your site, then follow its README. The copy installs `astro-aeo` from npm like any other project.

In a clone of this repository, [create-astro-aeo](../bundles/create-astro-aeo/README.md) makes the copy for you:

```bash
pnpm run create -- ../my-site --template blog
```

Leave out `--template` and the tool asks which example to use.

| Example | Shows |
|---|---|
| [marketing](marketing/) | companions, `llms.txt`, robots policy, organization graph |
| [blog](blog/) | dated posts, `ArticleJsonLd`, `llms.txt` sections |
| [starlight](starlight/) | the Starlight plugin and authored Markdown |
| [saas](saas/) | excluding an app area, `FaqJsonLd` |
| [commerce](commerce/) | product graphs from `astro-aeo/schema` |
| [local-business](local-business/) | `LocalBusiness` graph, domain profile |
| [i18n](i18n/) | locales, reciprocal `hreflang`, per-locale corpora |
| [ssr](ssr/) | Node adapter, content negotiation, a page catalog |
| [emdash](emdash/) | an EmDash marketing site with a blog and customers, mixing all template types |
| [emdash-blog](emdash-blog/) | EmDash's Blog template: posts, pages, taxonomy archives, an excluded search page |
| [emdash-marketing](emdash-marketing/) | EmDash's Marketing template: fixed pages built from content blocks |
| [emdash-portfolio](emdash-portfolio/) | EmDash's Portfolio template: projects and an about page |
| [emdash-starter](emdash-starter/) | EmDash's Starter template: posts and pages at the site root |
| [emdash-cloudflare](emdash-cloudflare/) | the mixed EmDash site on Cloudflare: D1, R2, and workerd |

**Using [EmDash](https://emdashcms.com/)?** Start with the example for the template you scaffolded (`npm create emdash@latest -- --template blog`, for example): each shows the one `emdashAeo()` line to add and exactly which pages end up in `llms.txt`. If your site mixes content types, start with [emdash](emdash/); on Cloudflare, with [emdash-cloudflare](emdash-cloudflare/).

<!-- generated:numbers -->

## Numbers and proof

- **Examples:** 14: 7 static, 1 server-rendered and 6 on EmDash.
- **Checked:** every release builds and audits each one (`examples/examples.test.js` and `examples/emdash.test.js`).

<!-- /generated:numbers -->

## For maintainers

- **The examples are not part of the published `astro-aeo` package.** In this repository each one builds against the `astro-aeo` of the working tree.
- **Every example needs a row in the table above.** An example is a folder here whose `package.json` git tracks. The row's description is the one line that `--list` of [create-astro-aeo](../bundles/create-astro-aeo/README.md) prints, and the tool fails for an example without a row.
- **Every example tracks its own `.gitignore`** (dependencies, build output, `.env` files), because a copy no longer sits under the repository's. The starter's tests fail for an example without one.
- **`pnpm run test:examples` builds and audits every example**, on every release. The audit must report no errors, with one exception: `ssr` and the EmDash examples render on demand, so their build has no HTML files and the audit's `no-html` error is expected.
- **The EmDash examples are also served.** The same run seeds each one, starts its built server (in workerd for Cloudflare), and checks `llms.txt`, companions, negotiation, and live publishing against the seeded content. They use Astro 7.5, which needs Node 22.23.4 or newer.
- **`examples.test.js` and `emdash.test.js` in this folder are the tests of the examples, not an example.** They are not workspace members, and `pnpm run test:examples` runs them.
