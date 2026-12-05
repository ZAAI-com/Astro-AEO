#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { renderRuleDocs } from './rule-docs.mjs';
import { REPO_ROOT } from '../lib/paths.mjs';

const destination = resolve(REPO_ROOT, 'docs/rules.md');
await writeFile(destination, renderRuleDocs(), 'utf8');
console.log(`Wrote ${destination}`);
