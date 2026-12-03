import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from '../lib/paths.mjs';

const TOOL_VERSIONS = readFileSync(join(REPO_ROOT, '.tool-versions'), 'utf8');

// Each pinned runtime prints its version differently: `deno --version` starts
// with "deno 2.9.8", while `bun --version` prints the bare "1.4.5".
const RUNTIMES = {
  deno: {
    label: 'Deno',
    parse: (/** @type {string} */ stdout) => stdout.match(/^deno (\S+)/)?.[1],
  },
  bun: {
    label: 'Bun',
    parse: (/** @type {string} */ stdout) => stdout.match(/^(\d+\.\d+\.\d+\S*)\s*$/m)?.[1],
  },
};

/** @param {'deno' | 'bun'} name */
export function pinnedRuntimeVersion(name) {
  const version = TOOL_VERSIONS.match(new RegExp(`^${name} (\\d+\\.\\d+\\.\\d+)$`, 'm'))?.[1];
  if (!version)
    throw new Error(`The ${RUNTIMES[name].label} runtime must have an exact .tool-versions pin.`);
  return version;
}

/** @param {'deno' | 'bun'} name */
export function checkRuntimeVersion(name) {
  const { label, parse } = RUNTIMES[name];
  const expected = pinnedRuntimeVersion(name);
  const result = spawnSync(name, ['--version'], { encoding: 'utf8' });
  const actual = result.stdout ? parse(result.stdout) : undefined;
  if (result.status !== 0 || actual !== expected) {
    throw new Error(
      `${label} local contract requires ${expected}; received ${actual ?? 'unavailable'}.`,
    );
  }
  return actual;
}
