#!/usr/bin/env node
// @ts-check
// The package's `prepack` and `postpack` scripts. Before npm packs the package, this writes
// every recipe of the repository into `templates/` (see `writeTemplates`), so the tarball
// scaffolds offline. After packing, `--clean` removes the folder again; it is git-ignored
// either way, so the checkout stays clean. Never shipped: it needs the repository. Messages go
// to stderr, so `npm pack --json` keeps printing only JSON on stdout.
import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRepository, writeTemplates } from './templates.js';

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const templates = join(packageRoot, 'templates');

if (process.argv.includes('--clean')) {
  await rm(templates, { recursive: true, force: true });
  console.error('Removed templates/.');
} else {
  const repository = await findRepository(packageRoot);
  if (!repository) {
    throw new Error(
      'create-astro-aeo packs only from the Astro-AEO repository: its templates come from recipes/',
    );
  }
  const manifest = await writeTemplates(
    repository.recipesDir,
    templates,
    repository.astroAeoVersion,
  );
  console.error(
    `Wrote ${manifest.templates.length} templates to templates/, each with astro-aeo ${manifest.astroAeo}.`,
  );
}
