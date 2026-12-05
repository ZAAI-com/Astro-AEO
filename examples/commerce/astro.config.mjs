import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [
    aeo({ pages: { exclude: ['/cart'] }, discovery: { sitemap: { mode: 'disabled' } } }),
  ],
});
