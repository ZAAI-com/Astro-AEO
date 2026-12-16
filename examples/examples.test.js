import { describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEnvironment, measureBuild, readResults, staleReason, staticExamples } from '../astro-aeo/benchmarks/examples-markdown.mjs';
import { auditDist } from '../astro-aeo/src/commands/audit/local.js';
import { checkExampleLinks, readRepositoryFacts } from '../astro-aeo/testing/checks/check-example-links.mjs';
import { installedBin, PACKAGE_ROOT, REPO_ROOT } from '../astro-aeo/testing/paths.js';

const EXAMPLES = join(REPO_ROOT, 'examples');
// The examples are the folders whose package.json git tracks and the checkout has, so a stray
// node_modules or dist left by a branch without that example is not built.
const names = readRepositoryFacts().examples.map((example) => example.path.slice('examples/'.length));
// An on-demand site has no HTML files to audit: its pages exist at request time.
const ON_DEMAND = new Set(['ssr']);
// EmDash examples need a seeded database and a running server, so emdash.test.js
// builds and audits each of them once.
const isEmDash = (name) => name === 'emdash' || name.startsWith('emdash-');
// The READMEs quote what these builds hold (pages, sizes as HTML and as Markdown, audit totals)
// from one committed file. Each build below is compared with its entry there.
const MEASURED = readResults()?.examples ?? {};
const STATIC = staticExamples();

describe('examples', () => {
  test('cover the fourteen documented kinds of site, each with a README', () => {
    expect(names).toEqual(['blog', 'commerce', 'emdash', 'emdash-blog', 'emdash-cloudflare', 'emdash-marketing', 'emdash-portfolio', 'emdash-starter', 'i18n', 'local-business', 'marketing', 'saas', 'ssr', 'starlight']);
    const index = readFileSync(join(EXAMPLES, 'README.md'), 'utf8');
    for (const name of names) {
      expect(existsSync(join(EXAMPLES, name, 'README.md')), name).toBe(true);
      expect(index).toContain(`](${name}/)`);
    }
  });

  // Each example is a workspace member and builds with its own dependencies. Its plain
  // semver range for astro-aeo must still resolve to this working tree, or every build
  // below would test a registry copy instead of the code under review.
  test('have a committed measurement for each static example, and for no other', () => {
    expect(STATIC).toEqual(names.filter((name) => !isEmDash(name) && !ON_DEMAND.has(name)));
    expect(Object.keys(MEASURED)).toEqual(STATIC);
  });

  test('link astro-aeo from the working tree', () => {
    expect(checkExampleLinks(readRepositoryFacts())).toEqual([]);
  });

  test.each(names.filter((name) => !isEmDash(name)))('%s builds and audits with no errors', (name) => {
    const root = join(EXAMPLES, name);
    // Built as a user builds it, without Vitest's NODE_ENV=test, so the build matches its measurement.
    const build = spawnSync(process.execPath, [installedBin(root, 'astro'), 'build', '--root', root], {
      cwd: PACKAGE_ROOT,
      encoding: 'utf8',
      env: buildEnvironment(),
    });
    expect(build.status, `${build.stdout}${build.stderr}`).toBe(0);
    // A misspelled or misplaced option is ignored with a warning, so an example would
    // silently stop showing what its README promises. Astro logs warnings to stdout.
    expect(`${build.stdout}${build.stderr}`).not.toMatch(/unknown config key/);
    // A server build puts its static files under dist/client.
    const dist = existsSync(join(root, 'dist', 'client')) ? join(root, 'dist', 'client') : join(root, 'dist');
    if (name === 'local-business') {
      const profile = JSON.parse(readFileSync(join(dist, '.well-known', 'domain-profile.json'), 'utf8'));
      expect(profile).toMatchObject({ name: 'Harbor Street Bakery' });
    }
    const { findings, pagesChecked } = auditDist(dist, { projectRoot: root });
    const errors = findings.filter((finding) => finding.severity === 'error' && !(ON_DEMAND.has(name) && finding.ruleId === 'no-html'));
    expect(errors.map((finding) => `${finding.ruleId} ${finding.url ?? finding.file ?? ''}: ${finding.message}`)).toEqual([]);
    if (!ON_DEMAND.has(name)) expect(pagesChecked).toBeGreaterThan(0);
    // A stale entry means a README shows a number the build no longer has: run
    // `pnpm run measure:examples`, then `pnpm run readme:numbers`.
    if (STATIC.includes(name)) expect(staleReason(measureBuild(dist, root), MEASURED[name]), `examples/${name}`).toBeNull();
  });
});
