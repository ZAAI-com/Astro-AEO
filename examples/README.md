# Examples

Small, complete Astro projects, one per kind of site. Each builds on its own and passes `astro-aeo audit` with no errors; `pnpm run test:examples` proves it on every release. They are not part of the published `astro-aeo` package.

To start a project from one, copy its folder: it installs `astro-aeo` from npm. In a clone of the repository, `pnpm run create -- ../my-site --template <example>` (or without `--template` to choose) makes the copy for you: [create-astro-aeo](../bundles/create-astro-aeo/README.md) is a repository tool that reads the examples here. The description in the table below is the one-line description its `--list` prints, so every example (a folder here whose `package.json` git tracks) needs a row. Each example also tracks its own `.gitignore` (dependencies, build output, `.env` files), because a copy no longer sits under the repository's; the starter's tests fail for an example without one.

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

**Using [EmDash](https://emdashcms.com/)?** Start with the example for the template you scaffolded
(`npm create emdash@latest -- --template blog`, for example): each shows the one `emdashAeo()` line
to add and exactly which pages end up in `llms.txt`. If your site mixes content types, start with
[emdash](emdash/); on Cloudflare, with [emdash-cloudflare](emdash-cloudflare/).

The EmDash examples render on demand, so `pnpm run test:examples` seeds each one, starts its built
server (in workerd for Cloudflare), and checks `llms.txt`, companions, negotiation, and live
publishing against the seeded content. They use Astro 7.4, which needs Node 22.23.4 or newer.

`examples.test.js` and `emdash.test.js` in this folder are the tests of the examples, not an
example: they are not workspace members, and `pnpm run test:examples` runs them.
