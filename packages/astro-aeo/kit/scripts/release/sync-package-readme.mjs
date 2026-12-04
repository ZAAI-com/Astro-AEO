#!/usr/bin/env node
// @ts-check
// Writes the package's README.md and LICENSE from the repository root's, or with
// --check fails when the committed copies differ. The starter package,
// packages/create-astro-aeo/, ships a byte copy of the root LICENSE too, checked and written
// the same way; its README is its own text, not a copy.
//
// The root README is canonical: GitHub shows it, and a published error message links to
// its "Migrating to 2.0" anchor. npm shows the README inside the published folder,
// packages/astro-aeo/, and resolves its relative links from that folder (through
// `repository.directory`). The copy is therefore the root README with its relative links
// re-based: a link into the package folder loses that prefix, any other relative link
// climbs to the repository root, and absolute URLs, root-absolute paths and pure
// `#anchors` stay. Fenced code and inline code spans are never touched. LICENSE is
// copied byte for byte.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { isEntryPoint } from '../lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

/** Files the package ships as copies of the repository root's. */
export const SYNCED = /** @type {const} */ (['README.md', 'LICENSE']);

/** Other workspace packages, repository-relative, that ship a byte copy of the root LICENSE. */
export const LICENSE_COPIES = /** @type {const} */ (['packages/create-astro-aeo']);

/**
 * One relative link target re-based from the repository root to the package folder.
 *
 * @param {string} target The link destination as written.
 * @param {string} folder The package folder, repository-relative, for example `packages/astro-aeo`.
 * @returns {string}
 */
export function rebaseTarget(target, folder) {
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
  const normalized = posix.normalize(path).replace(/\/$/, '');
  const rebased = posix.relative(folder, normalized) || '.';
  return `${rebased}${trailing}${rest}`;
}

/**
 * Re-bases every relative link of a Markdown document for a copy in `folder`: inline
 * links and images, reference definitions, and `href`/`src` attributes of inline HTML.
 *
 * @param {string} markdown
 * @param {string} folder
 * @returns {string}
 */
export function rebaseMarkdownLinks(markdown, folder) {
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
        return `${head}${rewrap(raw, (target) => rebaseTarget(target, folder))}${tail}`;
      }
      // Code spans stay as written; only the prose between them is rewritten.
      return line
        .split(/((`+)(?:(?!\2)[\s\S])*?\2)/)
        .map((part, index) => {
          // split() with two groups yields text, span, inner backticks, text, ...
          if (index % 3 !== 0) return index % 3 === 1 ? part : '';
          return part
            .replace(
              /(\]\(\s*)(<[^>]*>|[^)\s]+)/g,
              (_match, head, raw) =>
                `${head}${rewrap(raw, (target) => rebaseTarget(target, folder))}`,
            )
            .replace(
              /(\b(?:href|src)=")([^"]*)(")/g,
              (_match, head, target, tail) => `${head}${rebaseTarget(target, folder)}${tail}`,
            );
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
 * The package copy of each synced file, computed from the repository root.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 * @returns {Array<{ file: string, expected: string, path: string }>}
 */
export function expectedCopies(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const folder = relative(repoRoot, packageRoot).split(sep).join('/');
  return SYNCED.map((file) => {
    const source = readFileSync(join(repoRoot, file), 'utf8');
    return {
      file,
      expected: file === 'README.md' ? rebaseMarkdownLinks(source, folder) : source,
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

/**
 * The LICENSE copies of the other packages in `LICENSE_COPIES`.
 *
 * @param {string} [repoRoot]
 * @returns {Array<{ file: string, expected: string, path: string }>} `file` is repository-relative.
 */
export function licenseCopies(repoRoot = REPO_ROOT) {
  const expected = readFileSync(join(repoRoot, 'LICENSE'), 'utf8');
  return LICENSE_COPIES.map((folder) => ({
    file: `${folder}/LICENSE`,
    expected,
    path: join(repoRoot, ...folder.split('/'), 'LICENSE'),
  }));
}

/**
 * Every committed copy, of the package and of the other packages, that differs from the root.
 *
 * @param {string} [repoRoot]
 * @param {string} [packageRoot]
 * @returns {string[]} Repository-relative file names.
 */
export function staleRepositoryCopies(repoRoot = REPO_ROOT, packageRoot = PACKAGE_ROOT) {
  const folder = relative(repoRoot, packageRoot).split(sep).join('/');
  const stale = staleCopies(repoRoot, packageRoot).map((file) => `${folder}/${file}`);
  for (const { file, expected, path } of licenseCopies(repoRoot)) {
    let current = null;
    try {
      current = readFileSync(path, 'utf8');
    } catch {}
    if (current !== expected) stale.push(file);
  }
  return stale;
}

if (isEntryPoint(import.meta.url)) {
  const folder = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
  if (process.argv.includes('--check')) {
    const stale = staleRepositoryCopies();
    if (stale.length > 0) {
      for (const file of stale) {
        console.error(`${file} differs from the root ${file.split('/').pop()}.`);
      }
      console.error('Run `pnpm run readme:sync` and commit the result.');
      process.exit(1);
    }
    const copies = [
      ...SYNCED.map((file) => `${folder}/${file}`),
      ...LICENSE_COPIES.map((other) => `${other}/LICENSE`),
    ];
    console.log(
      `${copies.slice(0, -1).join(', ')} and ${copies.at(-1)} match the repository root.`,
    );
  } else {
    for (const { file, expected, path } of expectedCopies()) {
      writeFileSync(path, expected);
      console.log(`Wrote ${folder}/${file}.`);
    }
    for (const { file, expected, path } of licenseCopies()) {
      writeFileSync(path, expected);
      console.log(`Wrote ${file}.`);
    }
  }
}
