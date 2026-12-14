import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'astro-aeo-adapter-static-cloudflare',
    compatibilityDate: '2026-08-05',
    compatibilityFlags: ['nodejs_compat'],
  },
});
