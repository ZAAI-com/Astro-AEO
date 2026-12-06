#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { installedBin } from '../ops/lib/commands.mjs';
import { PACKAGE_ROOT } from '../ops/lib/paths.mjs';

// Astro's own entry, run with this Node: the .bin shim is a .cmd file on Windows.
const astro = installedBin(PACKAGE_ROOT, 'astro');

for (const fixture of ['node-baseline', 'cloudflare-baseline']) {
  console.log(`Building ${fixture}`);
  const result = spawnSync(process.execPath, [astro, 'build', '--root', resolve(PACKAGE_ROOT, 'fixtures/adapters', fixture)], {
    cwd: PACKAGE_ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
