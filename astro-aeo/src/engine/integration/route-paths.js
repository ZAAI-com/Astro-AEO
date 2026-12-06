// @ts-check
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';
import { compareCodeUnits } from '../../base/shared/compare.js';

/**
 * Public files are external runtime owners just like project and integration
 * routes. Their physical path is app-relative: Astro mounts the public
 * directory at the configured base rather than requiring a second base folder
 * inside public/. Symlinks are ignored so configuration discovery never follows
 * a project-controlled path outside publicDir. The list is sorted by code unit:
 * it reaches the emitted server source, which must not depend on the order the
 * filesystem lists a directory in.
 *
 * @param {URL} publicDir
 * @returns {string[]}
 */
export function publicRuntimePathnames(publicDir) {
  const root = fileURLToPath(publicDir);
  /** @type {string[]} */
  const files = [];
  /** @param {string} directory @param {string[]} parts */
  const visit = (directory, parts) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const nextParts = [...parts, entry.name];
      if (entry.isDirectory()) visit(resolve(directory, entry.name), nextParts);
      else if (entry.isFile()) files.push(`/${nextParts.join('/')}`);
    }
  };
  visit(root, []);
  return files.map(normalize).sort(compareCodeUnits);
}

/**
 * @param {string} p
 * @returns {string}
 */
export function normalize(p) {
  let s = p.startsWith('/') ? p : `/${p}`;
  if (s.length > 1) s = s.replace(/\/$/, '');
  return s;
}

/** @param {string} pathname @returns {string} */
export function canonicalRuntimePath(pathname) {
  return normalize(pathname);
}
