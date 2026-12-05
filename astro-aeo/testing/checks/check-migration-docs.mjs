#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LEGACY_MOVES } from '../../src/engine/config/config-removed.js';
import { REPO_ROOT } from '../../ops/lib/paths.mjs';

const readme = await readFile(resolve(REPO_ROOT, 'docs/README.md'), 'utf8');
const start = readme.indexOf('### Migrating to 2.0');
// The section ends at the next heading of level 2 or 3, whichever comes first.
const next = /\n#{2,3} /.exec(readme.slice(start + 4));
const end = next ? start + 4 + next.index : -1;

if (start < 0) {
  console.error('docs/README.md is missing the "Migrating to 2.0" section.');
  process.exit(1);
}

// Fenced examples hold their own backticks, which would pair with the table's spans.
const migration = readme.slice(start, end < 0 ? undefined : end).replace(/^```[\s\S]*?^```$/gm, '');
const codeSpans = [...migration.matchAll(/`([^`]+)`/g)].flatMap((match) => match[1].split(/\s*,\s*|\s+\/\s+/)).map((value) => value.replace(/:\s*.*$/, '').trim());

function isCovered(path) {
  return codeSpans.some((value) => {
    if (value === path) return true;
    if (value.endsWith('.*')) return path.startsWith(value.slice(0, -1));
    return false;
  });
}

const missing = [];
for (const move of LEGACY_MOVES) {
  if (!isCovered(move.from)) missing.push(move.from);
  if (!isCovered(move.to)) missing.push(move.to);
}

if (missing.length > 0) {
  console.error('docs/README.md migration table does not cover these configured moves:');
  for (const path of [...new Set(missing)].sort()) console.error(`  - ${path}`);
  process.exitCode = 1;
} else {
  console.log(`README migration table covers all ${LEGACY_MOVES.length} removed 1.0 keys.`);
}
