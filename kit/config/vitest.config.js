import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// One config, seven named projects. Every caller passes both `--config` (Vitest does not
// discover this file outside the working directory) and `--project` (with `projects`
// set, a bare `vitest run` would run every suite, the slow opt-in ones included).
// Inline projects inherit everything below `test` here except `projects`, `name` and
// `root`; arrays such as `exclude` are concatenated with each project's own.

// Package root: two levels up, today and after the package moves into packages/astro-aeo/.
const root = fileURLToPath(new URL('../../', import.meta.url));

// Node always runs. Cloudflare, Deno, and Bun are selected explicitly by the test
// environment because their production runtimes are not present everywhere.
// runtime.test.js does its own per-runtime skipping. The static Cloudflare file has a
// single runtime, so it is selected here rather than booting workerd for an environment
// that never asked for it.
const selected = new Set(
  (process.env.ASTRO_AEO_ADAPTER_RUNTIMES ?? 'node,cloudflare,deno,bun')
    .split(',')
    .map((name) => name.trim()),
);

/**
 * One file at a time, with a longer timeout, for suites that run real builds or runtimes.
 *
 * @param {number} ms
 */
const serial = (ms) => ({ testTimeout: ms, hookTimeout: ms, maxWorkers: 1 });

export default defineConfig({
  root,
  test: {
    // The root `globalSetup` runs once per run, whichever projects are selected.
    globalSetup: ['test/setup/clear-processing-caches.js'],
    exclude: ['**/node_modules/**', '**/.git/**', '**/dist/**', 'test/fixtures/**', 'recipes/**'],
    // The build e2e spawns `astro build`, which is slower than the default timeouts.
    testTimeout: 120000,
    hookTimeout: 120000,
    projects: [
      {
        test: {
          name: 'unit',
          // Tests are colocated next to the source they cover.
          include: [
            'src/**/*.test.{js,ts}',
            'cli/**/*.test.{js,ts}',
            'scripts/**/*.test.{js,ts}',
            'kit/**/*.test.{js,ts}',
            // Repository-wide checks (roots, path tripwire). The rest of test/ has its own projects.
            'test/repo/**/*.test.js',
          ],
          // The two e2e suites that boot a server are opt-in: *.dev.test.js spawns
          // `astro dev` (`test:dev`), *.ssr.test.js builds and boots an adapter server
          // (`test:ssr`). Both would also race the build e2e for a fixture root.
          exclude: ['**/*.dev.test.js', '**/*.ssr.test.js'],
        },
      },
      {
        // Opt-in, like the dev e2e: this builds and boots a real adapter server, so it is
        // excluded from `pnpm test` and run by `pnpm run test:ssr`. Its own sequence group
        // keeps a run that selects both `unit` and `ssr` from racing them for a fixture root.
        test: { name: 'ssr', include: ['src/**/*.ssr.test.js'], sequence: { groupOrder: 1 } },
      },
      {
        // Runs only the dev-server e2e (spawns `astro dev`). Kept out of `unit` so the
        // slow, server-bound test is opt-in via `pnpm run test:dev`.
        test: { name: 'dev', include: ['src/**/*.dev.test.js'], fileParallelism: false },
      },
      {
        // Every adapter owns its fixture root and output directories. The five builds
        // can therefore be release-gated without racing another Astro invocation.
        test: { name: 'adapters-build', include: ['test/adapters/build.test.js'], ...serial(180000) },
      },
      {
        test: {
          name: 'adapters-runtime',
          include: [
            'test/adapters/runtime.test.js',
            ...(selected.has('cloudflare') ? ['test/adapters/static-cloudflare.test.js'] : []),
          ],
          ...serial(180000),
        },
      },
      {
        // The static edge handlers inside a real edge runtime. The pure contract suite runs
        // in `unit`; this one boots workerd through Wrangler, so it is opt-in like the
        // adapter runtime suite.
        test: { name: 'edge', include: ['test/edge/**/*.test.js'], ...serial(180000) },
      },
      {
        // Every recipe is a real Astro build, so this suite is opt-in like the adapter suites.
        test: { name: 'recipes', include: ['test/recipes/**/*.test.js'], ...serial(300000) },
      },
    ],
  },
});
