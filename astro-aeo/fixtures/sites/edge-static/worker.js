import { createCloudflareHandler } from 'astro-aeo/edge/cloudflare';

// A Worker in front of static assets, the shape `wrangler deploy` ships.
export default { fetch: createCloudflareHandler().fetch };
