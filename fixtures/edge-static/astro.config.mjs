import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';
import { cloudflareEdge } from 'astro-aeo/edge/cloudflare';

// A fully static site with no adapter: content negotiation happens in the host's
// edge layer, from the manifest this build emits.
export default defineConfig({
  site: 'https://edge-static.example.com',
  integrations: [
    aeo({
      markdown: { negotiation: 'response' },
      discovery: { sitemap: { mode: 'disabled' } },
      plugins: [cloudflareEdge()],
    }),
  ],
});
