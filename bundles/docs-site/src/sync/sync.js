#!/usr/bin/env node
// @ts-check
// Writes the pages of the docs site from the READMEs of this repository:
//
//   node src/sync/sync.js        (also the first step of `pnpm run dev` and `pnpm run build`)
//
// The content folder and the image folder are generated and ignored by git. They are emptied
// first, so a page that left the page list leaves the site too.
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRANCH, MAINTAINER_HEADING, PAGES, REPOSITORY } from './pages.js';
import { IMAGE_FOLDER, planSite } from './site.js';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The docs site package, `bundles/docs-site/`. */
export const SITE_ROOT = resolve(HERE, '..', '..');

/** The repository the sources are read from. */
export const REPO_ROOT = resolve(SITE_ROOT, '..', '..');

/** Where the generated pages go: Starlight's content folder. */
export const CONTENT_ROOT = join(SITE_ROOT, 'src', 'content', 'docs');

/** Where the images of the READMEs go, served from the site's root. */
export const IMAGE_ROOT = join(SITE_ROOT, 'public', IMAGE_FOLDER);

/** Tagline and first button of the home page. */
export const HERO = { tagline: 'Your Astro site, ready for every AI search.', action: 'start/getting-started' };

/**
 * The plan of the whole site, read from a repository on disk.
 *
 * @param {string} [repoRoot]
 * @param {string} [base] The site's base path.
 */
export function planFromDisk(repoRoot = REPO_ROOT, base = process.env.DOCS_SITE_BASE ?? '/') {
  return planSite({
    pages: PAGES,
    read: (path) => readFileSync(join(repoRoot, path), 'utf8'),
    kind: (path) => {
      const stats = statSync(join(repoRoot, path), { throwIfNoEntry: false });
      return stats ? (stats.isDirectory() ? 'dir' : 'file') : null;
    },
    repository: REPOSITORY,
    branch: BRANCH,
    maintainerHeading: MAINTAINER_HEADING,
    base,
    hero: HERO,
  });
}

function main() {
  const plan = planFromDisk();
  rmSync(CONTENT_ROOT, { recursive: true, force: true });
  rmSync(IMAGE_ROOT, { recursive: true, force: true });
  for (const [path, text] of plan.files) {
    mkdirSync(dirname(join(CONTENT_ROOT, path)), { recursive: true });
    writeFileSync(join(CONTENT_ROOT, path), text);
  }
  mkdirSync(IMAGE_ROOT, { recursive: true });
  for (const [name, source] of plan.images) cpSync(join(REPO_ROOT, source), join(IMAGE_ROOT, name));
  const { pages, toPages, toRepository, images } = plan.counts;
  console.log(`Wrote ${pages} pages and ${images} images: ${toPages} links lead to a page, ${toRepository} to the repository on GitHub.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
