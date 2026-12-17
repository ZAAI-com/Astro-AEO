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
// An image outside the package folder is the exception: the published folder does not hold
// it and a path that climbs out of that folder is not known to load on npm, so the copy
// names it by its address on the default branch (`raw.githubusercontent.com/<repository>/main/`).
// LICENSE is copied byte for byte.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';

/** The branch whose files the package README's images are loaded from. */
export const IMAGE_BRANCH = 'main';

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
 * Where a GitHub repository serves the bytes of its files on a branch, from the
 * `repository.url` of a manifest.
 *
 * @param {string} repositoryUrl For example `git+https://github.com/ZAAI-com/Astro-AEO.git`.
 * @param {string} [branch]
 * @returns {string} Without a trailing slash.
 */
export function rawBaseUrl(repositoryUrl, branch = IMAGE_BRANCH) {
  const match = /github\.com[/:]([^/]+)\/([^/#]+?)(?:\.git)?\/?$/.exec(repositoryUrl);
  if (!match) throw new Error(`Not a GitHub repository URL: ${repositoryUrl}`);
  return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${branch}`;
}

/**
 * One image source re-based like a link, except that an image outside the package folder
 * is named by its address under `rawBase`.
 *
 * @param {string} target The image source as written.
 * @param {string} folder The package folder, repository-relative.
 * @param {string} [sourceFolder] The source file's folder; empty for the repository root.
 * @param {string} [rawBase] From `rawBaseUrl`. Without it the image is re-based like a link.
 * @returns {string}
 */
export function rebaseImageTarget(target, folder, sourceFolder = '', rawBase = '') {
  const rebased = rebaseTarget(target, folder, sourceFolder);
  if (!rawBase || !rebased.startsWith('../')) return rebased;
  const fromRoot = posix.normalize(posix.join(folder, rebased));
  // A path that leaves the repository has no address there: leave it as a link would be.
  return fromRoot.startsWith('..') ? rebased : `${rawBase}/${fromRoot}`;
}

/**
 * Whether the `](` at `close` ends the label of an image (`![alt](`), not of a link. Walks
 * back to the bracket that opens the label, so the link around a badge,
 * `[![alt](image)](link)`, is told apart from the badge in it.
 *
 * @param {string} text
 * @param {number} close Index of the `]`.
 */
function closesImageLabel(text, close) {
  let depth = 0;
  for (let index = close; index >= 0; index -= 1) {
    if (text[index] === ']') depth += 1;
    else if (text[index] === '[') {
      depth -= 1;
      if (depth === 0) return index > 0 && text[index - 1] === '!';
    }
  }
  return false;
}

/**
 * Re-bases every relative link of a Markdown document in `sourceFolder` for a copy in
 * `folder`: inline links and images, reference definitions, and the `href`, `src` and
 * `srcset` attributes of inline HTML. With `rawBase`, an image outside `folder` (a Markdown
 * image, `src` or `srcset`) is written as an absolute address instead.
 *
 * @param {string} markdown
 * @param {string} folder
 * @param {string} [sourceFolder] Empty for the repository root.
 * @param {string} [rawBase] From `rawBaseUrl`.
 * @returns {string}
 */
export function rebaseMarkdownLinks(markdown, folder, sourceFolder = '', rawBase = '') {
  /** @param {string} target */
  const rebase = (target) => rebaseTarget(target, folder, sourceFolder);
  /** @param {string} target */
  const rebaseImage = (target) => rebaseImageTarget(target, folder, sourceFolder, rawBase);
  // `srcset` lists candidates, each a source and an optional width or density.
  /** @param {string} value */
  const rebaseSrcset = (value) =>
    value
      .split(',')
      .map((candidate) => candidate.replace(/^(\s*)(\S+)/, (_match, space, source) => `${space}${rebaseImage(source)}`))
      .join(',');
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
          return part
            .replace(/(\]\(\s*)(<[^>]*>|[^)\s]+)/g, (_match, head, raw, offset, whole) => `${head}${rewrap(raw, closesImageLabel(whole, offset) ? rebaseImage : rebase)}`)
            .replace(/(\b(href|src|srcset)=")([^"]*)(")/g, (_match, head, name, target, tail) => `${head}${name === 'href' ? rebase(target) : name === 'src' ? rebaseImage(target) : rebaseSrcset(target)}${tail}`);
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
  /** @type {string | undefined} */
  let rawBase;
  /** The image base of the package, read only when a README is synced (a scratch package may have no manifest). */
  const imageBase = () => {
    if (rawBase === undefined) {
      try {
        rawBase = rawBaseUrl(JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).repository?.url ?? '');
      } catch {
        rawBase = '';
      }
    }
    return rawBase;
  };
  return SYNCED.map((file) => {
    const source = SOURCES[file];
    const text = readFileSync(join(repoRoot, source), 'utf8');
    const sourceFolder = posix.dirname(source) === '.' ? '' : posix.dirname(source);
    return {
      file,
      source,
      expected: file === 'README.md' ? rebaseMarkdownLinks(text, folder, sourceFolder, imageBase()) : text,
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
