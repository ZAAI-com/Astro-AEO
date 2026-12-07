#!/usr/bin/env node
// @ts-check
// Writes the package's README.md and LICENSE from the repository's root README.md and
// LICENSE, or with --check fails when the committed copies differ.
//
// The root README.md is canonical: GitHub shows it on the repository's front page and
// requires it for the action's Marketplace listing, and a published error message links
// to its "Migrating to 2.0" anchor. npm shows the README
// inside the published folder, astro-aeo/, and resolves its relative links from
// that folder (through `repository.directory`). The copy is therefore the source README
// with its relative links re-based: each target is resolved against the source file's
// folder, then written relative to the package folder, while absolute URLs, root-absolute
// paths and pure `#anchors` stay. Fenced code and inline code spans are never touched.
// LICENSE is copied byte for byte.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

/** Files the package ships as copies, by package file name, with their repository-relative source. */
export const SOURCES = /** @type {const} */ ({ 'README.md': 'README.md', LICENSE: 'LICENSE' });

/** Package file names of the synced copies. */
export const SYNCED = /** @type {Array<keyof typeof SOURCES>} */ (Object.keys(SOURCES));

/**
 * One relative link target re-based from the source file's folder to the package folder.
 *
 * @param {string} target The link destination as written.
 * @param {string} folder The package folder, repository-relative, for example `astro-aeo`.
 * @param {string} [sourceFolder] The source file's folder, repository-relative, for example `docs`; empty for the repository root.
 * @returns {string}
 */
export function rebaseTarget(target, folder, sourceFolder = '') {
  // Absolute URLs (`https:`, `mailto:`), protocol-relative and root-absolute paths, and
  // pure anchors mean the same from either file.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/') || target.startsWith('#')) {
    return target;
  }
  const split = target.search(/[?#]/);
  const path = split < 0 ? target : target.slice(0, split);
  const rest = split < 0 ? '' : target.slice(split);
  if (path === '') return target;
  const trailing = path.endsWith('/') ? '/' : '';
  const normalized = posix.normalize(posix.join(sourceFolder, path)).replace(/\/$/, '');
  const rebased = posix.relative(folder, normalized) || '.';
  return `${rebased}${trailing}${rest}`;
}

/**
 * Re-bases every relative link of a Markdown document in `sourceFolder` for a copy in
 * `folder`: inline links and images, reference definitions, and `href`/`src` attributes of
 * inline HTML.
 *
 * @param {string} markdown
 * @param {string} folder
 * @param {string} [sourceFolder] Empty for the repository root.
 * @returns {string}
 */
export function rebaseMarkdownLinks(markdown, folder, sourceFolder = '') {
  /** @param {string} target */
  const rebase = (target) => rebaseTarget(target, folder, sourceFolder);
  /** @type {string | null} */
  let fence = null;
  return markdown
    .split('\n')
    .map((line) => {
      if (fence) {
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
        return line;
      }
      const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (open) {
        fence = open[1];
        return line;
      }
      const definition = /^(\s{0,3}\[[^\]]+\]:\s+)(<[^>]*>|\S+)(.*)$/.exec(line);
      if (definition) {
        const [, head, raw, tail] = definition;
        return `${head}${rewrap(raw, rebase)}${tail}`;
      }
      // Code spans stay as written; only the prose between them is rewritten.
      return line
        .split(/((`+)(?:(?!\2)[\s\S])*?\2)/)
        .map((part, index) => {
          // split() with two groups yields text, span, inner backticks, text, ...
          if (index % 3 !== 0) return index % 3 === 1 ? part : '';
          return part.replace(/(\]\(\s*)(<[^>]*>|[^)\s]+)/g, (_match, head, raw) => `${head}${rewrap(raw, rebase)}`).replace(/(\b(?:href|src)=")([^"]*)(")/g, (_match, head, target, tail) => `${head}${rebase(target)}${tail}`);
        })
        .join('');
    })
    .join('\n');
}

/**
 * Applies `change` to a link destination, keeping its angle brackets if it has them.
 *
 * @param {string} raw
 * @param {(target: string) => string} change
 */
function rewrap(raw, change) {
  return raw.startsWith('<') && raw.endsWith('>') ? `<${change(raw.slice(1, -1))}>` : change(raw);
}

/**
 * The package copy of each synced file, computed from its source in the repository.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 * @returns {Array<{ file: string, source: string, expected: string, path: string }>}
 */
export function expectedCopies(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const folder = relative(repoRoot, packageRoot).split(sep).join('/');
  return SYNCED.map((file) => {
    const source = SOURCES[file];
    const text = readFileSync(join(repoRoot, source), 'utf8');
    const sourceFolder = posix.dirname(source) === '.' ? '' : posix.dirname(source);
    return {
      file,
      source,
      expected: file === 'README.md' ? rebaseMarkdownLinks(text, folder, sourceFolder) : text,
      path: join(packageRoot, file),
    };
  });
}

/**
 * The synced files whose committed package copy differs from the computed one.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 * @returns {string[]} Package-relative file names.
 */
export function staleCopies(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  return expectedCopies(repoRoot, packageRoot)
    .filter(({ expected, path }) => {
      try {
        return readFileSync(path, 'utf8') !== expected;
      } catch {
        return true;
      }
    })
    .map(({ file }) => file);
}

if (isEntryPoint(import.meta.url)) {
  const folder = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
  if (process.argv.includes('--check')) {
    const stale = staleCopies();
    if (stale.length > 0) {
      for (const file of stale) {
        console.error(`${folder}/${file} differs from ${SOURCES[file]}.`);
      }
      console.error('Run `pnpm run readme:sync` and commit the result.');
      process.exit(1);
    }
    console.log(`${folder}/${SYNCED.join(' and ')} match ${SYNCED.map((file) => SOURCES[file]).join(' and ')}.`);
  } else {
    for (const { file, expected, path } of expectedCopies()) {
      writeFileSync(path, expected);
      console.log(`Wrote ${folder}/${file}.`);
    }
  }
}
