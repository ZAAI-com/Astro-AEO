#!/usr/bin/env node
// @ts-check
// What the example projects' builds hold, measured: how many pages got a Markdown copy,
// how large the pages are as HTML and as Markdown, and what the audit says. The READMEs
// quote these numbers (`ops/generators/readme-facts.mjs`), so they are committed in
// `benchmarks/results/examples-markdown.json`, and `examples/examples.test.js` fails when a
// build no longer matches its entry.
//
//   node benchmarks/examples-markdown.mjs     builds every static example and writes the file
//
// Only static examples are measured: a site that renders on demand writes no page files.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { installedBin } from '../ops/lib/commands.mjs';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';
import { auditDist } from '../src/commands/audit/local.js';
import { countApproximateTokens } from '../src/content/corpus/corpus-tokenizer.js';

/** The committed measurements, relative to the package root. */
export const RESULTS_FILE = 'benchmarks/results/examples-markdown.json';
/** The counter behind the token figures: the package's own, which every corpus file uses by default. */
export const TOKENIZER = 'astro-aeo-approx@1';
/** How far a size may drift from its committed figure before the entry counts as stale. */
export const SIZE_TOLERANCE = 0.02;

/**
 * @typedef {object} BuildMeasurement
 * @property {number} pages Pages that have a Markdown copy.
 * @property {number} htmlBytes The HTML of those pages.
 * @property {number} markdownBytes Their Markdown copies.
 * @property {number} htmlTokens
 * @property {number} markdownTokens
 * @property {string[]} files The site-level files the build wrote, of `llms.txt`, `llms-full.txt`, `sitemap.xml` and `robots.txt`.
 * @property {number} auditErrors
 * @property {number} auditWarnings
 */

/**
 * The environment an example is built in: the caller's without `NODE_ENV`, as when a user runs
 * `astro build`. Vitest sets `NODE_ENV=test`, and under it Starlight writes about 2 KB more HTML
 * per page, so the examples test and this script build with this same environment.
 *
 * @returns {NodeJS.ProcessEnv}
 */
export function buildEnvironment() {
  const { NODE_ENV: _ignored, ...environment } = process.env;
  return environment;
}

/** @param {string} directory @returns {string[]} Every file below it, as absolute paths. */
function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]));
}

/**
 * Measures one build folder. A page counts when the build wrote its Markdown copy:
 * `blog/first-post.md` belongs to `blog/first-post/index.html` or `blog/first-post.html`.
 *
 * @param {string} dist The build folder.
 * @param {string} projectRoot The project it belongs to, for the audit.
 * @returns {BuildMeasurement}
 */
export function measureBuild(dist, projectRoot) {
  /** @type {BuildMeasurement} */
  const measured = { pages: 0, htmlBytes: 0, markdownBytes: 0, htmlTokens: 0, markdownTokens: 0, files: [], auditErrors: 0, auditWarnings: 0 };
  for (const markdown of walk(dist)
    .filter((file) => file.endsWith('.md'))
    .sort()) {
    const stem = markdown.slice(0, -'.md'.length);
    const html = [relative(dist, stem) === 'index' ? join(dist, 'index.html') : join(stem, 'index.html'), `${stem}.html`].find((candidate) => existsSync(candidate));
    if (!html) continue;
    measured.pages++;
    measured.htmlBytes += statSync(html).size;
    measured.markdownBytes += statSync(markdown).size;
    measured.htmlTokens += countApproximateTokens(readFileSync(html, 'utf8'));
    measured.markdownTokens += countApproximateTokens(readFileSync(markdown, 'utf8'));
  }
  measured.files = ['llms.txt', 'llms-full.txt', 'sitemap.xml', 'robots.txt'].filter((file) => existsSync(join(dist, file)));
  const { findings } = auditDist(dist, { projectRoot });
  measured.auditErrors = findings.filter((finding) => finding.severity === 'error').length;
  measured.auditWarnings = findings.filter((finding) => finding.severity === 'warning').length;
  return measured;
}

/**
 * The first difference between a fresh measurement and its committed entry, or null when the
 * entry still holds: counts must be equal, sizes within `SIZE_TOLERANCE`.
 *
 * @param {BuildMeasurement} fresh
 * @param {BuildMeasurement | undefined} committed
 * @returns {string | null}
 */
export function staleReason(fresh, committed) {
  if (!committed) return 'has no committed measurement';
  for (const key of /** @type {const} */ (['pages', 'auditErrors', 'auditWarnings'])) {
    if (fresh[key] !== committed[key]) return `${key} is ${fresh[key]}, the committed figure is ${committed[key]}`;
  }
  if (fresh.files.join(' ') !== committed.files.join(' ')) return `files are ${fresh.files.join(', ')}, the committed list is ${committed.files.join(', ')}`;
  for (const key of /** @type {const} */ (['htmlBytes', 'markdownBytes', 'htmlTokens', 'markdownTokens'])) {
    if (Math.abs(fresh[key] - committed[key]) > committed[key] * SIZE_TOLERANCE) return `${key} is ${fresh[key]}, more than ${SIZE_TOLERANCE * 100} percent from the committed ${committed[key]}`;
  }
  return null;
}

/** The static examples: a tracked example whose manifest names no Astro adapter and no EmDash. @returns {string[]} */
export function staticExamples() {
  const names = spawnSync('git', ['ls-files', '-z', '--', 'examples/*/package.json'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .stdout.split('\0')
    .filter(Boolean)
    .map((file) => file.split('/')[1]);
  return names
    .filter((name) => {
      const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'examples', name, 'package.json'), 'utf8'));
      const dependencies = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
      return !dependencies.some((dependency) => dependency === 'emdash' || /^@astrojs\/(node|cloudflare|netlify|vercel|deno)$/.test(dependency));
    })
    .sort();
}

/** @returns {{ measured: string; version: string; tokenizer: string; examples: Record<string, BuildMeasurement> } | null} */
export function readResults() {
  const file = join(PACKAGE_ROOT, RESULTS_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

function main() {
  /** @type {Record<string, BuildMeasurement>} */
  const examples = {};
  for (const name of staticExamples()) {
    const root = join(REPO_ROOT, 'examples', name);
    const build = spawnSync(process.execPath, [installedBin(root, 'astro'), 'build', '--root', root], { cwd: PACKAGE_ROOT, encoding: 'utf8', env: buildEnvironment() });
    if (build.status !== 0) throw new Error(`examples/${name} did not build:\n${build.stdout}${build.stderr}`);
    examples[name] = measureBuild(join(root, 'dist'), root);
    console.log(`${name}: ${examples[name].pages} page(s), ${examples[name].htmlBytes} bytes of HTML, ${examples[name].markdownBytes} bytes of Markdown`);
  }
  const previous = readResults();
  const version = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;
  // The date and version say when the figures were taken, so they move only with a figure.
  const unchanged = previous && JSON.stringify(previous.examples) === JSON.stringify(examples) && previous.tokenizer === TOKENIZER;
  const results = unchanged ? previous : { measured: new Date().toISOString().slice(0, 10), version, tokenizer: TOKENIZER, examples };
  writeFileSync(join(PACKAGE_ROOT, RESULTS_FILE), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  console.log(unchanged ? `${RESULTS_FILE} is current.` : `Wrote ${RESULTS_FILE.split('/').join(sep)}.`);
}

if (isEntryPoint(import.meta.url)) main();
