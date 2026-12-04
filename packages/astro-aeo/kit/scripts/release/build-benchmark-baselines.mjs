#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PACKAGE_ROOT } from '../lib/paths.mjs';

const astro = resolve(PACKAGE_ROOT, 'node_modules/.bin/astro');

for (const fixture of ['node-baseline', 'cloudflare-baseline']) {
  console.log(`Building ${fixture}`);
  const result = spawnSync(
    astro,
    ['build', '--root', resolve(PACKAGE_ROOT, 'test/fixtures/adapters', fixture)],
    {
      cwd: PACKAGE_ROOT,
      stdio: 'inherit',
      env: process.env,
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
