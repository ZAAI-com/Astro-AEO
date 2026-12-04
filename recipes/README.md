# Recipes

Small, complete Astro projects, one per kind of site. Each builds on its own and passes `astro-aeo audit` with no errors; `pnpm run test:recipes` proves it on every release. They are not part of the published `astro-aeo` package.

Start a new project from one of them with `npm create astro-aeo@latest -- --template <recipe>` (or without `--template` to choose): the [create-astro-aeo](../packages/create-astro-aeo/README.md) starter ships every recipe as a template. The description in the table below is the one-line description its `--list` prints, so every recipe needs a row.

| Recipe | Shows |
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

**Using [EmDash](https://emdashcms.com/)?** Start with the recipe for the template you scaffolded
(`npm create emdash@latest -- --template blog`, for example): each shows the one `emdashAeo()` line
to add and exactly which pages end up in `llms.txt`. If your site mixes content types, start with
[emdash](emdash/); on Cloudflare, with [emdash-cloudflare](emdash-cloudflare/).

The EmDash recipes render on demand, so `pnpm run test:recipes` seeds each one, starts its built
server (in workerd for Cloudflare), and checks `llms.txt`, companions, negotiation, and live
publishing against the seeded content. They use Astro 7.4, which needs Node 22.23.4 or newer.
