// @ts-check
// Tripwire: every repository path that a workflow, a package script or a Conductor
// script names must exist. When files move, a missed rewire fails here, with the
// file and step that names the stale path, instead of in CI or a teammate's shell.
//
// This is a tokenizer, not a shell parser. A token is a path candidate only when its
// first segment is a tracked top-level entry of the directory it resolves from, or of
// the package root, so ordinary words never need guessing. The second rule matters at
// the repository root: `src/` or `test/` there can only be a package path that lost
// its `packages/astro-aeo/` prefix.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { PACKAGE_ROOT, REPO_ROOT } from '../setup/paths.js';

/**
 * @typedef {object} Candidate
 * @property {string} path Relative to `base`, without a leading `./`.
 * @property {string} base Absolute directory the path resolves from.
 * @property {string} source Repository-relative file that names the path.
 * @property {string} where Script name, or workflow job and step.
 */

/** Segments under which build output appears; only the part before them must exist. */
const GENERATED = new Set(['dist', '.astro', 'coverage', '.wrangler', '.vercel', '.netlify']);

/** @type {Map<string, Map<string, 'file' | 'directory'>>} */
const topLevelCache = new Map();

/**
 * Top-level entries git tracks under `base`, by kind.
 *
 * @param {string} base
 * @returns {Map<string, 'file' | 'directory'>}
 */
function trackedTopLevel(base) {
  let entries = topLevelCache.get(base);
  if (!entries) {
    entries = new Map();
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: base, encoding: 'utf8' }).split(
      '\0',
    );
    for (const file of files.filter(Boolean)) {
      const [first, ...rest] = file.split('/');
      entries.set(first, rest.length ? 'directory' : 'file');
    }
    topLevelCache.set(base, entries);
  }
  return entries;
}

/**
 * Whether a token names a path below `base`: its first segment is a tracked top-level
 * entry of `base` or of the package root. A lone word must be a tracked file
 * (`.tool-versions`, `action.yml`), because a lone directory name is usually a command
 * or a key (`pnpm test`, `[scripts]`).
 *
 * @param {string} token
 * @param {string} base
 * @returns {boolean}
 */
function isCandidate(token, base) {
  const first = token.split('/')[0];
  const kinds = [trackedTopLevel(base).get(first), trackedTopLevel(PACKAGE_ROOT).get(first)];
  return token.includes('/') ? kinds.some(Boolean) : kinds.includes('file');
}

/**
 * Splits text into tokens and keeps the ones that may be paths. Not yet filtered by
 * the tracked top-level names; that needs the base directory.
 *
 * @param {string} text
 * @returns {string[]}
 */
function pathTokens(text) {
  // A GitHub expression is a runtime value, never a literal path.
  const plain = text.replace(/\$\{\{[\s\S]*?\}\}/g, '$EXPR');
  /** @type {string[]} */
  const tokens = [];
  for (let token of plain.split(/[\s'"(),;|&<>[\]]+/)) {
    if (!token) continue;
    // `--flag=value` and `NAME=value`: only the value can be a path.
    const assignment = /^(?:--?[\w-]+|[A-Za-z_]\w*)=(.*)$/.exec(token);
    if (assignment) token = assignment[1];
    else if (token.startsWith('-')) continue;
    // `"$repo_root/test/fixtures/sites/demo"` names `test/fixtures/sites/demo` below a known root.
    token = token.replace(/^\$(?:\{\w+\}|\w+)\//, '');
    if (token.includes('://') || /[*?{$`]/.test(token)) continue;
    if (token.startsWith('./')) token = token.slice(2);
    if (!token || token.split('/').includes('node_modules')) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * Candidates named in `text`, resolved from `base`.
 *
 * @param {string} text
 * @param {string} base
 * @param {Omit<Candidate, 'path' | 'base'>} origin
 * @returns {Candidate[]}
 */
function textCandidates(text, base, origin) {
  return pathTokens(text)
    .filter((token) => isCandidate(token, base))
    .map((path) => ({ path, base, ...origin }));
}

/**
 * The part of a candidate that has to exist: everything, or the part before a
 * generated output segment such as `dist`.
 *
 * @param {string} path
 * @returns {string}
 */
function requiredPart(path) {
  const segments = path.split('/');
  const generated = segments.findIndex((segment) => GENERATED.has(segment));
  return (generated === -1 ? segments : segments.slice(0, generated)).join('/');
}

/**
 * @param {Candidate[]} candidates
 * @returns {string[]} One line per missing path, naming who names it.
 */
function missingPaths(candidates) {
  return candidates
    .filter(({ path, base }) => {
      const required = requiredPart(path);
      return required !== '' && !existsSync(join(base, required));
    })
    .map(({ path, base, source, where }) => {
      const shown = base === REPO_ROOT ? path : `${relative(REPO_ROOT, base) || '.'}/${path}`;
      return `${shown} (named by ${source}, ${where})`;
    });
}

/**
 * Candidates from one workflow or composite action document.
 *
 * @param {string} source Repository-relative file name.
 * @param {any} document Parsed YAML.
 * @returns {Candidate[]}
 */
function workflowCandidates(source, document) {
  /** @type {Candidate[]} */
  const candidates = [];
  /**
   * `uses: ./x` names a local action directory (its `action.yml`) or a reusable workflow file.
   *
   * @param {unknown} uses
   * @param {string} where
   */
  const local = (uses, where) => {
    if (typeof uses !== 'string' || !uses.startsWith('./')) return;
    const target = uses.slice(2).replace(/\/$/, '');
    const path = /\.ya?ml$/.test(target) ? target : join(target, 'action.yml');
    candidates.push({ path, base: REPO_ROOT, source, where });
  };
  /**
   * @param {unknown} directory
   * @param {string} where
   * @returns {string | undefined} Absolute base, or undefined when only known at run time.
   */
  const workingDirectory = (directory, where) => {
    if (typeof directory !== 'string' || directory === '.') return REPO_ROOT;
    if (directory.includes('${{')) return undefined;
    candidates.push({ path: directory.replace(/^\.\//, ''), base: REPO_ROOT, source, where });
    return join(REPO_ROOT, directory);
  };

  /** @type {[string, any][]} */
  const jobs = document.runs?.steps
    ? [['runs', { steps: document.runs.steps }]]
    : Object.entries(document.jobs ?? {});
  for (const [jobId, job] of jobs) {
    local(job.uses, `job ${jobId}`);
    const jobDirectory =
      job.defaults?.run?.['working-directory'] ?? document.defaults?.run?.['working-directory'];
    (job.steps ?? []).forEach((/** @type {any} */ step, /** @type {number} */ index) => {
      const where = `job ${jobId}, step ${JSON.stringify(step.name ?? step.id ?? step.uses ?? `#${index + 1}`)}`;
      local(step.uses, where);
      // `with:` paths and action references resolve from the workspace, not the step directory.
      for (const value of Object.values(step.with ?? {})) {
        if (typeof value === 'string')
          candidates.push(...textCandidates(value, REPO_ROOT, { source, where }));
      }
      if (typeof step.run !== 'string') return;
      // A directory known only at run time (a composite action's input, for example)
      // belongs to the caller's project, so its commands cannot be checked here.
      const base = workingDirectory(step['working-directory'] ?? jobDirectory, where);
      if (base) candidates.push(...textCandidates(step.run, base, { source, where }));
    });
  }
  return candidates;
}

/**
 * Candidates from a `package.json`: script commands, `bin` and `exports` targets.
 *
 * @param {any} pkg
 * @param {string} root Absolute directory of the manifest; its paths resolve from here.
 * @returns {Candidate[]}
 */
function packageCandidates(pkg, root) {
  const source = relative(REPO_ROOT, join(root, 'package.json')).split(sep).join('/');
  /** @type {Candidate[]} */
  const candidates = [];
  for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
    candidates.push(...textCandidates(String(command), root, { source, where: `script ${name}` }));
  }
  /**
   * `bin` and `exports` hold only paths, so they skip the top-level filter.
   *
   * @param {unknown} value
   * @param {string} where
   */
  const targets = (value, where) => {
    if (typeof value === 'string') {
      for (const path of pathTokens(value)) candidates.push({ path, base: root, source, where });
    } else if (value && typeof value === 'object') {
      for (const [key, nested] of Object.entries(value)) targets(nested, `${where} ${key}`);
    }
  };
  targets(pkg.bin, 'bin');
  targets(pkg.exports, 'exports');
  return candidates;
}

/**
 * Candidates from a shell script or TOML file. Full-line comments are skipped: they
 * explain behavior and may quote a wrong path on purpose.
 *
 * @param {string} source Repository-relative file name.
 * @param {string} text
 * @returns {Candidate[]}
 */
function plainTextCandidates(source, text) {
  return text
    .split('\n')
    .flatMap((line, index) =>
      line.trimStart().startsWith('#')
        ? []
        : textCandidates(line, REPO_ROOT, { source, where: `line ${index + 1}` }),
    );
}

/**
 * @param {string} file
 * @returns {any}
 */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** @param {string} directory Repository-relative. */
function listFiles(directory, /** @type {RegExp} */ pattern) {
  return readdirSync(join(REPO_ROOT, directory))
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => `${directory}/${name}`);
}

const sources = {
  workflows: [...listFiles('.github/workflows', /\.ya?ml$/), 'action.yml'].flatMap((file) =>
    workflowCandidates(file, parse(readFileSync(join(REPO_ROOT, file), 'utf8'))),
  ),
  // The workspace root's scripts delegate to the package; the package's name its files.
  'package.json': [REPO_ROOT, PACKAGE_ROOT].flatMap((root) =>
    packageCandidates(readJson(join(root, 'package.json')), root),
  ),
  conductor: ['.conductor/settings.toml', ...listFiles('.conductor/scripts', /\.sh$/)].flatMap(
    (file) => plainTextCandidates(file, readFileSync(join(REPO_ROOT, file), 'utf8')),
  ),
};

/**
 * Paths the move of the package into packages/astro-aeo/ left stale in CI and Conductor
 * files, as `missingPaths` prints them. The commit that rewires CI empties this list.
 *
 * @type {ReadonlyArray<string>}
 */
const PENDING_REWIRE = [
  'kit/scripts/checks/test-node-server-compat.mjs (named by .github/workflows/W-Node-Compat.yml, job server, step "Run the real Node-server compatibility contract")',
  'kit/scripts/release/check-changesets.mjs (named by .github/workflows/W1-Test.yml, job test, step "Require a Changeset or an already-versioned release")',
  'test/fixtures/prebuilt/dist-valid (named by .github/workflows/W1-Test.yml, job action-smoke, step "A clean build passes")',
  'test/fixtures/prebuilt/dist-broken (named by .github/workflows/W1-Test.yml, job action-smoke, step "A broken build fails after writing its report")',
  'test/fixtures/prebuilt/dist-valid (named by .github/workflows/W1-Test.yml, job action-upload, step "Audit the valid fixture and upload its SARIF to code scanning")',
  'src/index.js (named by .github/workflows/W1-Test.yml, job node-compat, step "Smoke import under Node")',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a step name quoting a GitHub expression
  'kit/config/vitest.config.js (named by .github/workflows/W1-Test.yml, job node-compat, step "Default test suite under Node ${{ matrix.node }}")',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a step name quoting a GitHub expression
  'test/fixtures/consumers/types-consumer/tsconfig.json (named by .github/workflows/W1-Test.yml, job node-compat, step "TypeScript 5.5 consumer under Node ${{ matrix.node }}")',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a step name quoting a GitHub expression
  'test/fixtures/consumers/js-consumer/tsconfig.json (named by .github/workflows/W1-Test.yml, job node-compat, step "TypeScript 5.5 consumer under Node ${{ matrix.node }}")',
  'src/cli/astro-aeo.js (named by .github/workflows/W1-Test.yml, job node-compat, step "CLI runs under Node")',
  'test/fixtures/prebuilt/dist-valid (named by .github/workflows/W1-Test.yml, job node-compat, step "CLI runs under Node")',
  'test/fixtures/sites/demo/dist (named by .conductor/scripts/archive.sh, line 5)',
  'test/fixtures/sites/demo/.astro (named by .conductor/scripts/archive.sh, line 5)',
  'test/fixtures/sites/demo (named by .conductor/scripts/run-demo.sh, line 12)',
];

// Floors sit a little below today's counts (workflows 31, package.json 76 of which
// 47 are exports, conductor 9). A sudden drop means the extractor stopped seeing
// paths, not that the paths are fine. Lower a floor only when paths were removed on purpose.
const FLOORS = { workflows: 18, 'package.json': 66, conductor: 7 };

describe('repository paths named by tooling', () => {
  test.each(Object.keys(FLOORS))(
    '%s names enough paths for the check to mean something',
    (group) => {
      const key = /** @type {keyof typeof FLOORS} */ (group);
      expect(sources[key].length).toBeGreaterThanOrEqual(FLOORS[key]);
    },
  );

  test.each(Object.keys(sources))('every path %s names exists', (group) => {
    const missing = missingPaths(sources[/** @type {keyof typeof sources} */ (group)]);
    expect(missing.filter((line) => !PENDING_REWIRE.includes(line))).toEqual([]);
  });

  test('the pending list holds only paths that are still missing', () => {
    const missing = Object.values(sources).flatMap((candidates) => missingPaths(candidates));
    expect(PENDING_REWIRE.filter((line) => !missing.includes(line))).toEqual([]);
  });

  // `pnpm test` at the root runs `pnpm --filter astro-aeo run test`; a delegate that names
  // a script the member lacks fails only when someone runs it.
  test('every root script that delegates to a member names a script the member has', () => {
    const root = readJson(join(REPO_ROOT, 'package.json'));
    const pkg = readJson(join(PACKAGE_ROOT, 'package.json'));
    /** @type {Map<string, any>} */
    const members = new Map([[pkg.name, pkg]]);
    const delegates = Object.entries(root.scripts).flatMap(([name, command]) => {
      const match = /^pnpm --filter (\S+) run (\S+)$/.exec(String(command));
      return match ? [{ name, member: match[1], script: match[2] }] : [];
    });
    expect(delegates.length).toBeGreaterThan(20);
    const broken = delegates.filter(
      ({ member, script }) => !members.get(member)?.scripts?.[script],
    );
    expect(broken).toEqual([]);
  });
});

describe('path extractor', () => {
  test('keeps path tokens and drops URLs, flags, globs and expansions', () => {
    const text = [
      'node ./kit/scripts/release/release-check.mjs --tag "$GITHUB_REF_NAME" --root=test/fixtures/sites/demo',
      'curl https://example.com/src/index.js -o out.json',
      'ls test/fixtures/*.json src/{a,b}.js `pwd`/src',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: shell and workflow syntax under test
      'astro dev --root "$repo_root/test/fixtures/sites/demo" && rm -rf ${root}/test/fixtures/sites/demo/dist',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: shell and workflow syntax under test
      'cp node_modules/astro/package.json . 2>/dev/null; echo ${{ inputs.target }}',
      // Lone words: only a tracked top-level file counts, never a directory name.
      'pnpm test && test -s kit && cat .tool-versions',
    ].join('\n');
    expect(pathTokens(text).filter((token) => isCandidate(token, REPO_ROOT))).toEqual([
      'kit/scripts/release/release-check.mjs',
      'test/fixtures/sites/demo',
      'test/fixtures/sites/demo',
      'test/fixtures/sites/demo/dist',
      '.tool-versions',
    ]);
  });

  test('requires only the part of a generated output path that precedes the output', () => {
    expect(requiredPart('test/fixtures/sites/demo/dist')).toBe('test/fixtures/sites/demo');
    expect(requiredPart('test/fixtures/sites/demo/.astro/types.d.ts')).toBe(
      'test/fixtures/sites/demo',
    );
    // A tracked directory whose name merely starts with `dist` is checked in full.
    expect(requiredPart('test/fixtures/prebuilt/dist-valid')).toBe(
      'test/fixtures/prebuilt/dist-valid',
    );
  });

  test('reports a missing path with the file, job and step that name it', () => {
    const workflow = {
      jobs: {
        smoke: {
          steps: [
            {
              name: 'CLI runs',
              run: 'node bin/astro-aeo.js validate test/fixtures/prebuilt/dist-renamed',
            },
            {
              name: 'Audit',
              uses: './',
              with: { target: 'packages/astro-aeo/test/fixtures/prebuilt/dist-valid/' },
            },
          ],
        },
        compat: { uses: './.github/workflows/W-Missing.yml' },
      },
    };
    expect(missingPaths(workflowCandidates('.github/workflows/fake.yml', workflow))).toEqual([
      'test/fixtures/prebuilt/dist-renamed (named by .github/workflows/fake.yml, job smoke, step "CLI runs")',
      '.github/workflows/W-Missing.yml (named by .github/workflows/fake.yml, job compat)',
    ]);
  });

  test('reports a missing package script, bin or export target', () => {
    const pkg = {
      scripts: {
        'schema:check': 'node kit/scripts/schema/check-schema-gone.mjs',
        ok: 'node kit/scripts/schema/check-schema.mjs',
      },
      bin: { 'astro-aeo': './bin/missing.js' },
      exports: { './gone': { types: './src/gone.d.ts', default: './src/index.js' } },
    };
    expect(missingPaths(packageCandidates(pkg, PACKAGE_ROOT))).toEqual([
      'packages/astro-aeo/kit/scripts/schema/check-schema-gone.mjs (named by packages/astro-aeo/package.json, script schema:check)',
      'packages/astro-aeo/bin/missing.js (named by packages/astro-aeo/package.json, bin astro-aeo)',
      'packages/astro-aeo/src/gone.d.ts (named by packages/astro-aeo/package.json, exports ./gone types)',
    ]);
  });

  test('reports a missing path in a Conductor script, ignoring comments', () => {
    const script =
      '# lands on test/fixtures/sites/demo/test/fixtures/sites/demo, on purpose\nexec astro dev --root "$repo_root/test/fixtures/sites/demoo"\n';
    expect(missingPaths(plainTextCandidates('.conductor/scripts/fake.sh', script))).toEqual([
      'test/fixtures/sites/demoo (named by .conductor/scripts/fake.sh, line 2)',
    ]);
  });
});
