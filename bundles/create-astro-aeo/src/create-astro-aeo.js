#!/usr/bin/env node
// @ts-check
// The starter's command. `pnpm run create` at the repository root runs it.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './cli.js';

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  packageRoot: dirname(dirname(fileURLToPath(import.meta.url))),
});
