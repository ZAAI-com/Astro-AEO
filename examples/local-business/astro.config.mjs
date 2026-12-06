import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [
    aeo({
      site: {
        profile: {
          enabled: true,
          name: 'Harbor Street Bakery',
          description: 'A neighborhood bakery.',
          email: 'hello@www.example.com',
        },
      },
      discovery: {
        sitemap: { mode: 'disabled' },
      },
    }),
  ],
});
