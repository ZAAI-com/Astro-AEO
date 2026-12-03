# Development

```bash
pnpm install
pnpm test              # colocated unit + CLI + build e2e tests (Vitest)
pnpm run test:watch    # Vitest in watch mode
pnpm run test:dev      # dev-server e2e (spawns astro dev)
pnpm run typecheck     # tsc --noEmit against JSDoc types
pnpm run test:types    # public declarations on the TypeScript 5.5 floor
pnpm run demo:dev      # run the demo site in test/fixtures/sites/demo
pnpm run demo:build    # build the demo site
pnpm run demo:validate # run the validator CLI on the demo build
pnpm run test:ssr      # adapter e2e (builds and boots @astrojs/node)
pnpm run test:trailing # always/never/ignore under a base path on the Node adapter
pnpm run test:adapters # build five adapters; request-test Node, workerd, Deno, and Bun
pnpm run release:check # schema, compatibility, tarball, adapters, and benchmarks
```

Tag publication adds `--require-clean`, checks that the numeric tag equals the package and changelog
version, and refuses a dirty checkout before the packed-tarball and provider gates run. Both pull
requests and tagged publication also run real pinned Node servers on Astro 6.2, 6.3, and 7.

Tests are colocated next to the source they cover as `*.test.js`. The frozen
`test/fixtures/golden/golden-1.0` output proves static byte compatibility with the actual 1.0
implementation (its configuration is translated into canonical keys), while
`test/fixtures/golden/config-compat` proves that 1.0 keys are rejected and that a canonical build
matches the bytes 1.6.1 produced. The package is authored as plain ESM JavaScript with JSDoc types and a
hand-written `index.d.ts`, so it needs no build step and installs cleanly as a git dependency.

Working on this repo with an AI agent? See [`AGENTS.md`](../../AGENTS.md) for the architecture, conventions, and test workflow. Notable changes are tracked in [`CHANGELOG.md`](../../CHANGELOG.md).
