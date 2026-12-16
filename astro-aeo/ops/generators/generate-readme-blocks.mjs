#!/usr/bin/env node
// @ts-check
// Writes the generated blocks of every README (see readme-blocks.mjs). `pnpm run readme:numbers`
// runs this and then the README sync, so the npm copy of the front page follows.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../lib/paths.mjs';
import { applyBlocks, blocksOf } from './readme-blocks.mjs';
import { readFacts } from './readme-facts.mjs';

let changed = 0;
for (const [path, blocks] of Object.entries(blocksOf(readFacts()))) {
  const file = join(REPO_ROOT, path);
  const text = readFileSync(file, 'utf8');
  const next = applyBlocks(text, blocks, path);
  if (next === text) continue;
  writeFileSync(file, next, 'utf8');
  console.log(`Wrote ${path}`);
  changed++;
}
console.log(changed === 0 ? 'Every README block is current.' : `Updated ${changed} README file(s).`);
