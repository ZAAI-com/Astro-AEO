// @ts-check
// Every relative link in the repository's Markdown resolves: the target exists on disk,
// and an `#anchor` into a tracked Markdown file names one of its headings. The docs are
// split across one README per feature, so a moved section or a renamed heading breaks
// links in other files; this finds them in the unit run instead of on GitHub.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, test } from 'vitest';
import { REPO_ROOT } from '../paths.js';

/**
 * Files whose own links are not checked: history, generated output, and the content pages
 * of example sites, whose links are URLs of the built site rather than repository paths.
 */
const SKIP_SOURCES = [/^astro-aeo\/CHANGELOG\.md$/, /^astro-aeo\/release\/evidence\//, /^docs\/rules\.md$/, /^astro-aeo\/fixtures\//, /^examples\/[^/]+\/src\//, /(^|\/)node_modules\//];

/** Targets whose anchors are not checked (existence still is): frozen history. */
const HISTORY_TARGETS = [/^astro-aeo\/CHANGELOG\.md$/, /^astro-aeo\/release\/evidence\//];

/**
 * Known broken links, as `source -> target`. Keep this list short and explain each entry.
 *
 * @type {ReadonlyArray<string>}
 */
const ALLOWLIST = [];

/**
 * GitHub's anchor for a heading: rendered text, lower-cased, punctuation dropped, each
 * space a hyphen. `seen` counts earlier uses, so a repeat gains `-1`, `-2`, and so on.
 *
 * @param {string} heading Heading source text, without the leading `#` markers.
 * @param {Map<string, number>} [seen]
 * @returns {string}
 */
function headingAnchor(heading, seen) {
  const text = heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images keep their text
    .replace(/<[^>]+>/g, '') // inline HTML tags
    .replace(/`/g, '');
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
  if (!seen) return base;
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

/** An inline code span: a run of backticks up to the next run of the same length. */
const CODE_SPAN = /(`+)(?:(?!\1)[\s\S])*?\1/g;

/** @param {string} line The line with each inline code span replaced by spaces. */
const blankCode = (line) => line.replace(CODE_SPAN, (span) => ' '.repeat(span.length));

/**
 * Splits Markdown into lines outside fenced code, with inline code spans blanked.
 *
 * @param {string} text
 * @returns {string[]}
 */
function proseLines(text) {
  return linesOutsideFences(text).map(blankCode);
}

/**
 * The lines of Markdown outside fenced code, as written. A heading's anchor needs them: GitHub
 * keeps the text of a code span in the anchor (`` `.md` `` becomes `md`).
 *
 * @param {string} text
 * @returns {string[]}
 */
function linesOutsideFences(text) {
  /** @type {string[]} */
  const lines = [];
  /** @type {string | null} */
  let fence = null;
  for (const line of text.split('\n')) {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    if (open) {
      fence = open[1];
      continue;
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Every anchor a Markdown file defines: headings (with GitHub's duplicate suffixes) and
 * explicit `<a id>` or `<a name>` targets.
 *
 * @param {string} text
 * @returns {Set<string>}
 */
function anchorsOf(text) {
  const anchors = new Set();
  const seen = new Map();
  for (const line of linesOutsideFences(text)) {
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) anchors.add(headingAnchor(heading[1], seen));
    for (const match of blankCode(line).matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  }
  return anchors;
}

/**
 * Link targets in prose: inline links and images, reference definitions, and the `href`,
 * `src` and `srcset` of inline HTML (a README places its images with `<picture>`, which no
 * Markdown link names).
 *
 * @param {string} text
 * @returns {string[]}
 */
function linksOf(text) {
  /** @type {string[]} */
  const targets = [];
  for (const line of proseLines(text)) {
    for (const match of line.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g)) targets.push(match[1].replace(/^<|>$/g, ''));
    const definition = /^\s{0,3}\[[^\]]+\]:\s+(<[^>]*>|\S+)/.exec(line);
    if (definition) targets.push(definition[1].replace(/^<|>$/g, ''));
    for (const match of line.matchAll(/\s(href|src|srcset)="([^"]*)"/g)) {
      // A srcset is a comma-separated list of `address descriptor` candidates.
      const addresses = match[1] === 'srcset' ? match[2].split(',').map((candidate) => candidate.trim().split(/\s+/)[0]) : [match[2].trim()];
      targets.push(...addresses.filter(Boolean));
    }
  }
  return targets;
}

const tracked = execFileSync('git', ['ls-files', '-z', '--', '*.md'], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);
const trackedSet = new Set(tracked);
const sources = tracked.filter((file) => !SKIP_SOURCES.some((pattern) => pattern.test(file)));

/** @type {Map<string, Set<string>>} */
const anchorCache = new Map();
/** @param {string} file Repository-relative Markdown path. */
function anchorsFor(file) {
  let anchors = anchorCache.get(file);
  if (!anchors) {
    anchors = anchorsOf(readFileSync(join(REPO_ROOT, file), 'utf8'));
    anchorCache.set(file, anchors);
  }
  return anchors;
}

function scan() {
  /** @type {string[]} */
  const broken = [];
  let links = 0;
  let anchors = 0;
  for (const source of sources) {
    for (const target of linksOf(readFileSync(join(REPO_ROOT, source), 'utf8'))) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue; // absolute URL
      links++;
      const hash = target.indexOf('#');
      const pathPart = decodeURIComponent(hash < 0 ? target : target.slice(0, hash)).replace(/\?.*$/, '');
      const anchor = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1));
      const resolved =
        pathPart === ''
          ? source
          : normalize(pathPart.startsWith('/') ? pathPart.slice(1) : join(dirname(source), pathPart))
              .replace(/\\/g, '/')
              .replace(/\/$/, '');
      if (resolved.startsWith('..') || !existsSync(join(REPO_ROOT, resolved))) {
        broken.push(`${source} -> ${target}`);
        continue;
      }
      if (!anchor || !trackedSet.has(resolved) || HISTORY_TARGETS.some((pattern) => pattern.test(resolved))) continue;
      anchors++;
      if (!anchorsFor(resolved).has(anchor)) broken.push(`${source} -> ${target}`);
    }
  }
  return { broken, links, anchors };
}

describe('headingAnchor', () => {
  test('follows GitHub: lower case, punctuation dropped, spaces to hyphens', () => {
    expect(headingAnchor('Migrating to 2.0')).toBe('migrating-to-20');
    expect(headingAnchor('Serving .md companions')).toBe('serving-md-companions');
    expect(headingAnchor('Small corpora, chunks, manifests, and gzip')).toBe('small-corpora-chunks-manifests-and-gzip');
    expect(headingAnchor('The universal robots.txt group')).toBe('the-universal-robotstxt-group');
    expect(headingAnchor('Corpus: llms.txt, chunks and manifests')).toBe('corpus-llmstxt-chunks-and-manifests');
    expect(headingAnchor('Read `llms.txt` [here](x.md)')).toBe('read-llmstxt-here');
    expect(headingAnchor('Wie veröffentliche ich die Website?')).toBe('wie-veröffentliche-ich-die-website');
    expect(headingAnchor('snake_case and kebab-case')).toBe('snake_case-and-kebab-case');
  });

  test('numbers repeated headings from -1', () => {
    const seen = new Map();
    expect(['Options', 'Options', 'Options'].map((heading) => headingAnchor(heading, seen))).toEqual(['options', 'options-1', 'options-2']);
  });

  test('reads the links of inline HTML, and none from code', () => {
    const html = '<picture><source srcset="a-dark.png 1x, a-dark@2x.png 2x"><img src="a.png" alt="A"></picture> <a href="b.md#c">b</a>';
    expect(linksOf(`${html}\n\n\`<img src="code.png">\`\n`)).toEqual(['a-dark.png', 'a-dark@2x.png', 'a.png', 'b.md#c']);
    expect(linksOf('[text](d.md "Title") and ![image](<e f.png>)\n\n[ref]: g.md\n')).toEqual(['d.md', 'e f.png', 'g.md']);
  });

  test('keeps the text of a code span in a heading, as GitHub does, and no anchor from code', () => {
    expect([...anchorsOf('## How do I serve `.md` as Markdown?\n\nUse `<a id="not-an-anchor">` here.\n')]).toEqual(['how-do-i-serve-md-as-markdown']);
  });

  test('ignores headings inside fenced code', () => {
    const anchors = anchorsOf('# Title\n\n```markdown\n## Not a heading\n```\n\n## Real\n');
    expect([...anchors]).toEqual(['title', 'real']);
  });
});

describe('Markdown links', () => {
  const result = scan();

  test('the scan covers the documentation', () => {
    console.log(`docs-links: ${sources.length} files, ${result.links} relative links, ${result.anchors} anchors`);
    // Floors: an empty or broken scan must not pass silently.
    expect(sources.length).toBeGreaterThanOrEqual(40);
    expect(sources).toContain('README.md');
    expect(sources).toContain('astro-aeo/src/engine/config/README.md');
    expect(result.links).toBeGreaterThanOrEqual(100);
    expect(result.anchors).toBeGreaterThanOrEqual(10);
  });

  test('every relative target exists and every anchor names a heading', () => {
    const unexpected = result.broken.filter((link) => !ALLOWLIST.includes(link));
    expect(unexpected).toEqual([]);
  });

  test('the allowlist holds only links that are still broken', () => {
    expect(ALLOWLIST.filter((link) => !result.broken.includes(link))).toEqual([]);
  });
});
