// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightAeo from 'astro-aeo/starlight';
import { PAGES, REPOSITORY } from './src/sync/pages.js';
import { sectionsOf, sidebarOf } from './src/sync/sidebar.js';

// The site has no address yet: the default is a reserved name that can never resolve. Set
// DOCS_SITE_URL (and DOCS_SITE_BASE for a site below a path, as on GitHub Pages) to build
// it for a real host. `pnpm run sync` reads DOCS_SITE_BASE too, so links carry the base.
const site = process.env.DOCS_SITE_URL ?? 'https://docs.astro-aeo.example';
const base = process.env.DOCS_SITE_BASE ?? '/';

export default defineConfig({
  site,
  base,
  integrations: [
    starlight({
      title: 'Astro-AEO',
      description: 'Astro-AEO makes your Astro website ready for AI search: a Markdown copy of every page, llms.txt and a Schema.org graph.',
      social: [{ icon: 'github', label: 'GitHub', href: REPOSITORY }],
      customCss: ['./src/styles/brand.css'],
      // Starlight writes no robots tag; say what the default is, as the audit asks.
      head: [{ tag: 'meta', attrs: { name: 'robots', content: 'index, follow' } }],
      sidebar: sidebarOf(PAGES),
      // The site is built with the package it documents: every page gets a Markdown copy,
      // and llms.txt groups the pages like the sidebar does.
      plugins: [starlightAeo({ aeo: { corpus: { index: { sections: sectionsOf(PAGES) } } } })],
    }),
  ],
});
