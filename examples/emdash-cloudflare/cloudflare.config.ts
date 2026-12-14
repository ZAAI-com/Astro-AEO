import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'astro-aeo-example-emdash-cloudflare',
    // EmDash's Worker entry: Astro's handler plus EmDash's scheduled maintenance.
    entrypoint: './src/worker.js',
    compatibilityDate: '2026-02-24',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      DB: bindings.d1({ name: 'astro-aeo-example-emdash' }),
      MEDIA: bindings.r2({ name: 'astro-aeo-example-emdash-media' }),
    },
    triggers: [triggers.scheduled({ schedule: '* * * * *' })],
  },
});
