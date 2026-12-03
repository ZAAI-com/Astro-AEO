import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://filtered.example.com',
  integrations: [
    aeo({
      discovery: {
        sitemap: { options: { filter: () => false } },
        robots: { enabled: true },
      },
    }),
  ],
});
