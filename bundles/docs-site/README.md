# The Astro-AEO docs site

The documentation of Astro-AEO as a website: a [Starlight](https://starlight.astro.build/) site that is built with Astro-AEO itself, so it serves its own Markdown copies and its own `llms.txt`.

It is not deployed. This folder keeps it buildable until there is a place to publish it. It is a private workspace member (`astro-aeo-docs-site`, version `0.0.0`), never versioned, tagged or published.

## How it works

The site has no text of its own. Every page is made from a README of this repository:

| Page | Made from |
|---|---|
| Home | the root [`README.md`](../../README.md), up to "Upgrading" |
| One page per feature | the feature's README under [`astro-aeo/src/`](../../astro-aeo/src/README.md), up to "Working on this code" |
| One page per example | the READMEs in [`examples/`](../../examples/README.md) |
| Guides | the pages in [`docs/guides/`](../../docs/guides/) |
| Audit rules | [`docs/rules.md`](../../docs/rules.md) |
| Setup prompt, standards, upgrade notes | the pages in `astro-aeo/docs/` |
| Migrating to 2.0 | the "Upgrading" part of the root README |

So a fact is written once, beside the code it describes, and the site follows. To change a page, edit its README. To add a page, add a row to [`src/sync/pages.js`](src/sync/pages.js): the sidebar and the sections of the site's `llms.txt` come from the same list.

## Run it

From the repository root:

```bash
pnpm run docs:dev      # sync the pages, then start the dev server
pnpm run docs:build    # sync the pages, then build into bundles/docs-site/dist
pnpm --filter astro-aeo-docs-site run audit    # audit the build with astro-aeo
```

`sync` writes the pages to `src/content/docs/` and the README images to `public/readme/`. Both folders are generated and ignored by git: never edit them.

## Before it goes live

The site has no address yet, so the build uses the reserved name `https://docs.astro-aeo.example`. Two environment variables set the real one:

| Variable | Meaning | Default |
|---|---|---|
| `DOCS_SITE_URL` | The site's origin, such as `https://docs.example.com` | `https://docs.astro-aeo.example` |
| `DOCS_SITE_BASE` | The path the site sits below, such as `/Astro-AEO` on GitHub Pages | `/` |

```bash
DOCS_SITE_URL=https://zaai-com.github.io DOCS_SITE_BASE=/Astro-AEO pnpm run docs:build
```

Nothing deploys the site: no workflow builds or uploads it.

What `astro-aeo audit` says about the build today (2026-12-16), to settle before it goes live:

- **No errors.** The pages quote sample `llms.txt` output in code blocks, and the audit reads a
  link quoted in code as text, not as a link to follow. `astro-aeo validate` still follows such
  links (its output is frozen) and reports 16 `missing-md` and `corpus-link-missing` errors here.
- **No social image.** Every page gets the `og-image-missing` warning: the site needs an
  `og:image`, set once in the `head` option of `astro.config.mjs`.
- **Short titles.** Some page titles are shorter than the audit recommends for a search result.

## What the sync does to a README

- **Title.** The README's first heading becomes the page title, and leaves the text.
- **Description.** The first paragraph, cut to 160 characters at the end of a sentence.
- **Maintainer notes.** A feature page stops before "Working on this code".
- **Links to another README.** They lead to that README's page, with the anchor. A link to a folder leads to the page of the folder's README.
- **Links to anything else** (source files, the license, the maintainer notes) lead to the repository on GitHub.
- **Images.** They are copied into the site. A light and dark pair (`<picture>` with `prefers-color-scheme`) becomes two images that follow Starlight's theme switch.
- **Edit link.** Each page links to its README on GitHub.

A link that leads nowhere, or an anchor the target does not have, stops the sync with the file and the link.

<!-- generated:numbers -->

## Numbers and proof

- **Pages:** 50 in 10 groups, each written from a Markdown file of the repository and none by hand.
- **Sources:** 24 feature pages, 14 examples and 5 guides.

<!-- /generated:numbers -->

## Working on this code

| File | Holds |
|---|---|
| `src/sync/pages.js` | The page list: source, route, sidebar label and group of every page |
| `src/sync/transform.js` | Pure text transforms: anchors, cutting a part, titles, descriptions, link rewriting, theme images, frontmatter |
| `src/sync/site.js` | `planSite`: the page files and images of the whole site, from the page list and two callbacks that read the repository |
| `src/sync/sidebar.js` | The Starlight sidebar and the `llms.txt` sections, from the page list |
| `src/sync/sync.js` | The command: plans from the disk, empties the two generated folders and writes them |
| `astro.config.mjs` | Starlight with `starlightAeo()`, the sidebar and the sections |
| `src/styles/brand.css` | The accent color |

Rules:

- **No page text here.** If a page reads badly, fix the README it comes from.
- **The sync is pure up to `sync.js`.** `planSite` gets the repository through callbacks, so the tests run it on a repository in memory.
- **A route is an address.** Once the site is live, a changed `route` in `pages.js` breaks links to it.
- **Only Node built-ins in `src/sync/`.** The site's dependencies are Astro, Starlight and `astro-aeo` from the working tree.

Tests are `node:test` files beside the code, like the starter's:

```bash
pnpm run test:docs-site        # transforms, the planner, and the page list against this repository
pnpm run typecheck:docs-site   # JSDoc types
```

`repository.test.js` fails when a feature or an example gains a README that is no page, and when a README links to something the site cannot resolve.
