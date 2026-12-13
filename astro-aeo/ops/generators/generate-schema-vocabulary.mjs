#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { VOCABULARY_MODULE, renderSchemaVocabulary } from './schema-vocabulary.mjs';
import { PACKAGE_ROOT } from '../lib/paths.mjs';

const destination = resolve(PACKAGE_ROOT, VOCABULARY_MODULE);
await writeFile(destination, renderSchemaVocabulary(), 'utf8');
console.log(`Wrote ${destination}`);
