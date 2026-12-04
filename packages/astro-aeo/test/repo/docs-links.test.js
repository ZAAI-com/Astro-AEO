// @ts-check
// Every relative link in the repository's Markdown resolves: the target exists on disk,
// and an `#anchor` into a tracked Markdown file names one of its headings. The docs are
// split across one README per feature, so a moved section or a renamed heading breaks
// links in other files; this finds them in the unit run instead of on GitHub.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, test } from 'vitest';
import { REPO_ROOT } from '../setup/paths.js';

/**
 * Files whose own links are not checked: history, generated output, and the content pages
 * of recipe sites, whose links are URLs of the built site rather than repository paths.
 */
const SKIP_SOURCES = [
  /^packages\/astro-aeo\/CHANGELOG\.md$/,
  /^docs\/release-evidence\//,
  /^docs\/rules\.md$/,
  /^packages\/astro-aeo\/test\/fixtures\//,
  /^recipes\/[^/]+\/src\//,
  /(^|\/)node_modules\//,
];

/** Targets whose anchors are not checked (existence still is): frozen history. */
const HISTORY_TARGETS = [/^packages\/astro-aeo\/CHANGELOG\.md$/, /^docs\/release-evidence\//];

/**
 * Known broken links, as `source -> target`. Keep this list short and explain each entry.
 *
 * Every entry below was broken by moving the package into packages/astro-aeo/: links
 * between the package and the repository root lost their common folder. The commit that
 * syncs the package README re-bases them and empties this list.
 *
 * @type {ReadonlyArray<string>}
 */
const ALLOWLIST = [
  '.github/CONTRIBUTING.md -> ../src/README.md',
  '.github/CONTRIBUTING.md -> ../src/README.md#where-code-may-run',
  'AGENTS.md -> src/README.md',
  'AGENTS.md -> test/README.md',
  'AGENTS.md -> kit/README.md',
  'README.md -> src/emdash/README.md',
  'README.md -> src/starlight/README.md',
  'README.md -> src/serving/README.md',
  'README.md -> src/corpus/README.md',
  'README.md -> src/markdown/README.md',
  'README.md -> src/schema/README.md#json-ld-components',
  'README.md -> src/schema/README.md',
  'README.md -> src/semantic/README.md',
  'README.md -> src/discovery/README.md',
  'README.md -> src/discovery/sitemap/README.md',
  'README.md -> src/discovery/README.md#profile-email',
  'README.md -> src/cli/README.md',
  'README.md -> src/integration/README.md',
  'README.md -> src/config/README.md',
  'README.md -> src/page/README.md',
  'README.md -> src/extract/README.md',
  'README.md -> src/renderers/README.md',
  'README.md -> src/corpus/rag/README.md',
  'README.md -> src/discovery/indexnow/README.md',
  'README.md -> src/plugins/README.md',
  'README.md -> src/analytics/README.md',
  'README.md -> src/cache/README.md',
  'README.md -> src/edge/README.md',
  'README.md -> src/audit/README.md',
  'README.md -> src/doctor/README.md',
  'README.md -> src/reports/README.md',
  'README.md -> kit/benchmarks/README.md',
  'docs/CONTENT_OPTIMIZATION.md -> ../src/audit/README.md#content-optimization',
  'docs/DOCTOR.md -> ../src/doctor/README.md#deployment-evidence-and-manual-advice',
  'docs/GOOGLE_SCHEMA_PROFILES.md -> ../src/schema/README.md#google-structured-data-profile-scope',
  'docs/README.md -> ../src/README.md#features',
  'docs/README.md -> ../src/audit/README.md#content-optimization',
  'docs/README.md -> ../src/doctor/README.md#deployment-evidence-and-manual-advice',
  'docs/README.md -> ../src/schema/README.md#google-structured-data-profile-scope',
  'docs/README.md -> ../src/corpus/rag/README.md#rag-ingestion',
  'docs/README.md -> ../src/reports/README.md#read-only-reports',
  'docs/contributing/architecture.md -> ../../src/README.md',
  'docs/contributing/architecture.md -> ../../src/output/README.md',
  'docs/contributing/architecture.md -> ../../src/serving/README.md',
  'docs/contributing/architecture.md -> ../../src/edge/README.md',
  'docs/contributing/architecture.md -> ../../test/repo/architecture.config.js',
  'docs/contributing/architecture.md -> ../../test/repo/architecture.test.js',
  'docs/contributing/architecture.md -> ../../src/page/README.md',
  'docs/contributing/architecture.md -> ../../src/analytics/README.md',
  'docs/contributing/releasing.md -> ../../kit/scripts/release/release-check.mjs',
  'docs/contributing/releasing.md -> ../../kit/scripts/release/compatibility-report.mjs',
  'docs/contributing/releasing.md -> ../../kit/scripts/release/package-smoke.mjs',
  'docs/contributing/releasing.md -> ../../kit/benchmarks/thresholds.mjs',
  'docs/contributing/releasing.md -> ../../kit/benchmarks/README.md',
  'docs/contributing/testing.md -> ../../kit/config/vitest.config.js',
  'docs/contributing/testing.md -> ../../test/README.md',
  'docs/contributing/testing.md -> ../../test/fixtures/README.md',
  'docs/migrating.md -> ../src/cache/README.md',
  'docs/rag.md -> ../src/corpus/rag/README.md#rag-ingestion',
  'docs/reports.md -> ../src/reports/README.md#read-only-reports',
  'kit/config/README.md -> ../../test/README.md',
  'packages/astro-aeo/README.md -> docs/SETUP_PROMPT.md',
  'packages/astro-aeo/README.md -> docs/rules.md',
  'packages/astro-aeo/README.md -> docs/STANDARDS_AND_COMPATIBILITY.md',
  'packages/astro-aeo/README.md -> docs/migrating.md',
  'packages/astro-aeo/README.md -> docs/contributing/testing.md',
  'packages/astro-aeo/README.md -> recipes/',
  'packages/astro-aeo/README.md -> .github/CONTRIBUTING.md',
  'packages/astro-aeo/README.md -> docs/release-evidence/1.6.0-decisions.md',
  'packages/astro-aeo/kit/README.md -> config/README.md',
  'packages/astro-aeo/kit/benchmarks/README.md -> ../../docs/release-evidence/1.6.0-release-preparation.md',
  'packages/astro-aeo/src/audit/README.md -> ../../docs/rules.md',
  'packages/astro-aeo/src/emdash/README.md -> ../../recipes/',
  'packages/astro-aeo/src/emdash/README.md -> ../../recipes/emdash-cloudflare/',
  'packages/astro-aeo/src/starlight/README.md -> ../../recipes/starlight/',
  'packages/astro-aeo/test/README.md -> ../docs/contributing/testing.md',
];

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

/**
 * Splits Markdown into lines outside fenced code, with inline code spans blanked.
 *
 * @param {string} text
 * @returns {string[]}
 */
function proseLines(text) {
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
    lines.push(line.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, (span) => ' '.repeat(span.length)));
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
  for (const line of proseLines(text)) {
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) anchors.add(headingAnchor(heading[1], seen));
    for (const match of line.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  }
  return anchors;
}

/**
 * Link targets in prose: inline links and images, and reference definitions.
 *
 * @param {string} text
 * @returns {string[]}
 */
function linksOf(text) {
  /** @type {string[]} */
  const targets = [];
  for (const line of proseLines(text)) {
    for (const match of line.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g))
      targets.push(match[1].replace(/^<|>$/g, ''));
    const definition = /^\s{0,3}\[[^\]]+\]:\s+(<[^>]*>|\S+)/.exec(line);
    if (definition) targets.push(definition[1].replace(/^<|>$/g, ''));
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
      const pathPart = decodeURIComponent(hash < 0 ? target : target.slice(0, hash)).replace(
        /\?.*$/,
        '',
      );
      const anchor = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1));
      const resolved =
        pathPart === ''
          ? source
          : normalize(
              pathPart.startsWith('/') ? pathPart.slice(1) : join(dirname(source), pathPart),
            )
              .replace(/\\/g, '/')
              .replace(/\/$/, '');
      if (resolved.startsWith('..') || !existsSync(join(REPO_ROOT, resolved))) {
        broken.push(`${source} -> ${target}`);
        continue;
      }
      if (
        !anchor ||
        !trackedSet.has(resolved) ||
        HISTORY_TARGETS.some((pattern) => pattern.test(resolved))
      )
        continue;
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
    expect(headingAnchor('Small corpora, chunks, manifests, and gzip')).toBe(
      'small-corpora-chunks-manifests-and-gzip',
    );
    expect(headingAnchor('The universal robots.txt group')).toBe('the-universal-robotstxt-group');
    expect(headingAnchor('Corpus: llms.txt, chunks and manifests')).toBe(
      'corpus-llmstxt-chunks-and-manifests',
    );
    expect(headingAnchor('Read `llms.txt` [here](x.md)')).toBe('read-llmstxt-here');
    expect(headingAnchor('Wie veröffentliche ich die Website?')).toBe(
      'wie-veröffentliche-ich-die-website',
    );
    expect(headingAnchor('snake_case and kebab-case')).toBe('snake_case-and-kebab-case');
  });

  test('numbers repeated headings from -1', () => {
    const seen = new Map();
    expect(
      ['Options', 'Options', 'Options'].map((heading) => headingAnchor(heading, seen)),
    ).toEqual(['options', 'options-1', 'options-2']);
  });

  test('ignores headings inside fenced code', () => {
    const anchors = anchorsOf('# Title\n\n```markdown\n## Not a heading\n```\n\n## Real\n');
    expect([...anchors]).toEqual(['title', 'real']);
  });
});

describe('Markdown links', () => {
  const result = scan();

  test('the scan covers the documentation', () => {
    console.log(
      `docs-links: ${sources.length} files, ${result.links} relative links, ${result.anchors} anchors`,
    );
    // Floors: an empty or broken scan must not pass silently.
    expect(sources.length).toBeGreaterThanOrEqual(40);
    expect(sources).toContain('README.md');
    expect(sources).toContain('packages/astro-aeo/src/config/README.md');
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
