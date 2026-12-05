import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';

// Listed after aeo(), so its build hook runs after Astro-AEO's own step and
// before the sitemap finalizer that would commit the build's output.
const failAfterAeo = {
  name: 'fail-after-aeo',
  hooks: {
    'astro:build:done': () => {
      throw new Error('boom');
    },
  },
};

export default defineConfig({
  site: 'https://marker-failure.example.com',
  integrations: [
    aeo({
      corpus: { index: { enabled: false }, full: { enabled: false } },
      discovery: { sitemap: { mode: 'disabled' } },
    }),
    failAfterAeo,
  ],
});
