---
'astro-aeo': minor
---

Support `@astrojs/cloudflare` 15 projects in `doctor` and `fix`:

- `doctor` and `fix` recognize a project with a `cloudflare.config.ts`, the file that replaces the
  Wrangler configuration from `@astrojs/cloudflare` 15 on, as a Cloudflare project. They edit or
  read `public/_headers` for it, as they do for a Wrangler project. Before, such a project counted
  as having no provider configuration.
- Astro-AEO's build output needs no change: its companions, `llms.txt` and the other artifacts
  already land in `.cloudflare/output/v1/workers/default/assets`, the folder Cloudflare 15
  deploys.
