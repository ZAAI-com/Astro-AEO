// @ts-check
// Vitest global setup. Fixture and example builds import the working tree's
// src/, but the processing cache keys on the package version, which does not
// change between source edits, so a warm cache could serve Markdown extracted
// by older code. Removing only processing-v1 keeps the ownership and IndexNow
// ledgers beside it intact.
//
// Projects are found by a bounded walk rather than a list, so a nested project
// (fixtures/sites/schema-tools/node) is cleared and regrouping fixtures
// needs no edit here. The roots come from the dependency-free ops helper, not
// testing/paths.js, which reads installed packages on import.
import { existsSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

/** Folders that hold sources, output or dependencies, never a project of their own. */
const SKIPPED = new Set(['node_modules', 'dist', 'src', 'public', 'seed']);

/**
 * Removes `.astro/aeo-cache/processing-v1` from `start` and from every directory up
 * to `maxDepth` levels below it, and nothing else. Dot-folders, symbolic links and
 * the folders in `SKIPPED` are not descended into, and a project whose `.astro` or
 * `.astro/aeo-cache` is a symbolic link is skipped, so nothing outside the walked tree
 * is removed. A `start` that is missing, a file or a symbolic link is not walked and is not
 * an error: nothing is removed.
 *
 * @param {string} start
 * @param {number} maxDepth
 * @returns {string[]} The processing caches that existed and were removed.
 */
export function clearProcessingCachesBelow(start, maxDepth) {
  /** @type {string[]} */
  const removed = [];
  // lstat, so a linked start (which would lead the walk outside) counts as not a directory.
  if (!lstatSync(start, { throwIfNoEntry: false })?.isDirectory()) return removed;
  /**
   * @param {string} directory
   * @param {number} depth
   */
  const visit = (directory, depth) => {
    const astro = join(directory, '.astro');
    const aeoCache = join(astro, 'aeo-cache');
    const cache = join(aeoCache, 'processing-v1');
    // rmSync follows a linked parent, so a symlinked .astro or aeo-cache would reach outside.
    if (![astro, aeoCache].some((path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())) {
      const present = existsSync(cache);
      rmSync(cache, { recursive: true, force: true });
      if (present) removed.push(cache);
    }
    if (depth >= maxDepth) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      // A Dirent describes the entry itself, so a symbolic link is never a directory here.
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue;
      visit(join(directory, entry.name), depth + 1);
    }
  };
  visit(start, 0);
  return removed;
}

export default function clearProcessingCaches() {
  // Fixtures nest as kind / name / variant; examples are one level deep.
  clearProcessingCachesBelow(join(PACKAGE_ROOT, 'fixtures'), 3);
  clearProcessingCachesBelow(join(REPO_ROOT, 'examples'), 1);
}
