import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightAeo from 'astro-aeo/starlight';

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [
    starlight({
      title: 'Example Docs',
      plugins: [starlightAeo()],
    }),
  ],
});
