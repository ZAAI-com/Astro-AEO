// @ts-check
// Tripwire: every repository path that a workflow, a package script or a Conductor
// script names must exist. When files move, a missed rewire fails here, with the
// file and step that names the stale path, instead of in CI or a teammate's shell.
//
// This is a tokenizer, not a shell parser. A token is a path candidate only when its
// first segment is a tracked top-level entry of the directory it resolves from, or of
// the package root, so ordinary words never need guessing. The second rule matters at
// the repository root: `src/` there can only be a package path that lost its
// `astro-aeo/` prefix.
//
// That rule cannot see a folder the package no longer has: `test/` is not a tracked
// top-level entry anywhere now, so `test/fixtures/...` would be taken for a word and
// pass. `RETIRED` names the folders and subfolders earlier layouts had; a token below
// one is reported as stale, whether or not something exists there again.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { PACKAGE_ROOT, REPO_ROOT } from '../paths.js';

/**
 * @typedef {object} Candidate
 * @property {string} path Relative to `base`, without a leading `./`.
 * @property {string} base Absolute directory the path resolves from.
 * @property {string} source Repository-relative file that names the path.
 * @property {string} where Script name, or workflow job and step.
 */

/** Segments under which build output appears; only the part before them must exist. */
const GENERATED = new Set(['dist', '.astro', 'coverage', '.cloudflare', '.wrangler', '.vercel', '.netlify']);

/**
 * Folders of the package that earlier layouts had and the current one does not: the
 * `test/` folder (its tests now sit beside their code) and `kit/` (the shared configs
 * moved to the repository root), and the subfolders of `ops/` that became `release/`,
 * `benchmarks/`, `testing/` and `fixtures/`.
 */
const RETIRED = ['test', 'kit', 'ops/scripts', 'ops/config', 'ops/benchmarks', 'ops/release-evidence'];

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
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: base, encoding: 'utf8' }).split('\0');
    for (const file of files.filter(Boolean)) {
      const [first, ...rest] = file.split('/');
      entries.set(first, rest.length ? 'directory' : 'file');
    }
    topLevelCache.set(base, entries);
  }
  return entries;
}

/**
 * Whether a path is below a retired package folder. From the package folder it always is;
 * from another directory only when that directory has no top-level entry of that name, so
 * the repository root's own `kit/` stays valid.
 *
 * @param {string} path
 * @param {string} base Absolute directory the path resolves from.
 * @returns {boolean}
 */
function isRetired(path, base) {
  const retired = RETIRED.find((name) => path.startsWith(`${name}/`));
  return retired !== undefined && (base === PACKAGE_ROOT || !trackedTopLevel(base).has(retired.split('/')[0]));
}

/**
 * Whether a token names a path below `base`: its first segment is a tracked top-level
 * entry of `base` or of the package root. A lone word must be a tracked file
 * (`action.yml`, `pnpm-lock.yaml`), because a lone directory name is usually a command
 * or a key (`pnpm test`, `[scripts]`). A token below a retired folder is always a
 * candidate, so that it can be reported.
 *
 * @param {string} token
 * @param {string} base
 * @returns {boolean}
 */
function isCandidate(token, base) {
  if (isRetired(token, base)) return true;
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
    // `"$repo_root/fixtures/sites/demo"` names `fixtures/sites/demo` below a known root.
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
 * @returns {string[]} One line per missing or retired path, naming who names it.
 */
function missingPaths(candidates) {
  return candidates
    .filter(({ path, base }) => {
      if (isRetired(path, base)) return true;
      const required = requiredPart(path);
      return required !== '' && !existsSync(join(base, required));
    })
    .map(({ path, base, source, where }) => {
      const shown = base === REPO_ROOT ? path : `${relative(REPO_ROOT, base) || '.'}/${path}`;
      return `${shown} (named by ${source}, ${where})${isRetired(path, base) ? ' is below a retired folder' : ''}`;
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
  const jobs = document.runs?.steps ? [['runs', { steps: document.runs.steps }]] : Object.entries(document.jobs ?? {});
  for (const [jobId, job] of jobs) {
    local(job.uses, `job ${jobId}`);
    const jobDirectory = job.defaults?.run?.['working-directory'] ?? document.defaults?.run?.['working-directory'];
    (job.steps ?? []).forEach((/** @type {any} */ step, /** @type {number} */ index) => {
      const where = `job ${jobId}, step ${JSON.stringify(step.name ?? step.id ?? step.uses ?? `#${index + 1}`)}`;
      local(step.uses, where);
      // `with:` paths and action references resolve from the workspace, not the step
      // directory, unless the action takes a `working-directory` input as this repository's
      // own action does: its other inputs then resolve from that directory.
      const inputs = step.with ?? {};
      const inputBase = typeof inputs['working-directory'] === 'string' ? workingDirectory(inputs['working-directory'], where) : REPO_ROOT;
      for (const [name, value] of Object.entries(inputs)) {
        if (typeof value === 'string' && name !== 'working-directory' && inputBase) candidates.push(...textCandidates(value, inputBase, { source, where }));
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
  return text.split('\n').flatMap((line, index) => (line.trimStart().startsWith('#') ? [] : textCandidates(line, REPO_ROOT, { source, where: `line ${index + 1}` })));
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

/** The composite actions below `.github/actions/`, each in its own folder with an `action.yml`. */
function localActionFiles() {
  return readdirSync(join(REPO_ROOT, '.github/actions'))
    .sort()
    .map((name) => `.github/actions/${name}/action.yml`)
    .filter((file) => existsSync(join(REPO_ROOT, file)));
}

/** The package workspace members: the published package (`astro-aeo/`, the one package at the root) and every folder under `bundles/` with a manifest (the private starter tool and the private docs site). */
const MEMBER_ROOTS = [
  PACKAGE_ROOT,
  ...readdirSync(join(REPO_ROOT, 'bundles'))
    .map((name) => join(REPO_ROOT, 'bundles', name))
    .filter((root) => existsSync(join(root, 'package.json'))),
].sort();

const sources = {
  workflows: [...listFiles('.github/workflows', /\.ya?ml$/), ...localActionFiles(), 'action.yml'].flatMap((file) => workflowCandidates(file, parse(readFileSync(join(REPO_ROOT, file), 'utf8')))),
  // The workspace root's scripts delegate to the packages; the packages' name their files.
  'package.json': [REPO_ROOT, ...MEMBER_ROOTS].flatMap((root) => packageCandidates(readJson(join(root, 'package.json')), root)),
  conductor: ['.conductor/settings.toml', ...listFiles('.conductor/scripts', /\.sh$/)].flatMap((file) => plainTextCandidates(file, readFileSync(join(REPO_ROOT, file), 'utf8'))),
};

// Floors sit a little below today's counts (workflows 46, package.json 76 of which
// 47 are exports, conductor 9). A sudden drop means the extractor stopped seeing
// paths, not that the paths are fine. Lower a floor only when paths were removed on purpose.
const FLOORS = { workflows: 18, 'package.json': 66, conductor: 7 };

describe('repository paths named by tooling', () => {
  test.each(Object.keys(FLOORS))('%s names enough paths for the check to mean something', (group) => {
    const key = /** @type {keyof typeof FLOORS} */ (group);
    expect(sources[key].length).toBeGreaterThanOrEqual(FLOORS[key]);
  });

  // A composite action under `.github/actions/` is read like a workflow: its `with:` inputs and run steps count.
  test('reads the paths of the composite actions below .github/actions', () => {
    const helper = sources.workflows.filter(({ source }) => source === '.github/actions/setup-ci/action.yml');
    expect(helper.map(({ path }) => path)).toContain('kit/config/.tool-versions');
  });

  test.each(Object.keys(sources))('every path %s names exists', (group) => {
    expect(missingPaths(sources[/** @type {keyof typeof sources} */ (group)])).toEqual([]);
  });

  // `pnpm test` at the root runs `pnpm --filter astro-aeo run test`; a delegate that names
  // a script the member lacks fails only when someone runs it.
  test('every root script that delegates to a member names a script the member has', () => {
    const root = readJson(join(REPO_ROOT, 'package.json'));
    /** @type {Map<string, any>} */
    const members = new Map(
      MEMBER_ROOTS.map((member) => {
        const pkg = readJson(join(member, 'package.json'));
        return [pkg.name, pkg];
      }),
    );
    expect([...members.keys()].sort()).toEqual(['astro-aeo', 'astro-aeo-docs-site', 'create-astro-aeo']);
    const delegates = Object.entries(root.scripts).flatMap(([name, command]) => {
      const match = /^pnpm --filter (\S+) run (\S+)$/.exec(String(command));
      return match ? [{ name, member: match[1], script: match[2] }] : [];
    });
    expect(delegates.length).toBeGreaterThan(20);
    const broken = delegates.filter(({ member, script }) => !members.get(member)?.scripts?.[script]);
    expect(broken).toEqual([]);
  });
});

describe('path extractor', () => {
  test('keeps path tokens and drops URLs, flags, globs and expansions', () => {
    const text = [
      'node ./release/release-check.mjs --tag "$GITHUB_REF_NAME" --root=fixtures/sites/demo',
      'curl https://example.com/src/index.js -o out.json',
      'ls fixtures/*.json src/{a,b}.js `pwd`/src',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: shell and workflow syntax under test
      'astro dev --root "$repo_root/fixtures/sites/demo" && rm -rf ${root}/fixtures/sites/demo/dist',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: shell and workflow syntax under test
      'cp node_modules/astro/package.json . 2>/dev/null; echo ${{ inputs.target }}',
      // Lone words: only a tracked top-level file counts, never a directory name.
      'pnpm test && test -s kit && cat action.yml',
    ].join('\n');
    expect(pathTokens(text).filter((token) => isCandidate(token, REPO_ROOT))).toEqual(['release/release-check.mjs', 'fixtures/sites/demo', 'fixtures/sites/demo', 'fixtures/sites/demo/dist', 'action.yml']);
  });

  test('requires only the part of a generated output path that precedes the output', () => {
    expect(requiredPart('fixtures/sites/demo/dist')).toBe('fixtures/sites/demo');
    expect(requiredPart('fixtures/sites/demo/.astro/types.d.ts')).toBe('fixtures/sites/demo');
    // A tracked directory whose name merely starts with `dist` is checked in full.
    expect(requiredPart('fixtures/prebuilt/dist-valid')).toBe('fixtures/prebuilt/dist-valid');
  });

  test('reports a missing path with the file, job and step that name it', () => {
    const workflow = {
      jobs: {
        smoke: {
          steps: [
            {
              name: 'CLI runs',
              run: 'node bin/astro-aeo.js validate fixtures/prebuilt/dist-renamed',
            },
            {
              name: 'Audit',
              uses: './',
              with: { target: 'astro-aeo/fixtures/prebuilt/dist-valid/' },
            },
            // The action's other inputs resolve from its `working-directory` input.
            {
              name: 'Audit in the package',
              uses: './',
              with: {
                'working-directory': 'astro-aeo',
                target: 'fixtures/prebuilt/dist-valid',
                'sarif-file': 'fixtures/prebuilt/dist-gone/out.sarif',
              },
            },
          ],
        },
        compat: { uses: './.github/workflows/W-Missing.yml' },
      },
    };
    expect(missingPaths(workflowCandidates('.github/workflows/fake.yml', workflow))).toEqual([
      'fixtures/prebuilt/dist-renamed (named by .github/workflows/fake.yml, job smoke, step "CLI runs")',
      'astro-aeo/fixtures/prebuilt/dist-gone/out.sarif (named by .github/workflows/fake.yml, job smoke, step "Audit in the package")',
      '.github/workflows/W-Missing.yml (named by .github/workflows/fake.yml, job compat)',
    ]);
  });

  test('reports a missing package script, bin or export target', () => {
    const pkg = {
      scripts: {
        'schema:check': 'node ops/generators/check-schema-gone.mjs',
        ok: 'node ops/generators/check-schema.mjs',
      },
      bin: { 'astro-aeo': './bin/missing.js' },
      exports: { './gone': { types: './src/gone.d.ts', default: './src/entries/index.js' } },
    };
    expect(missingPaths(packageCandidates(pkg, PACKAGE_ROOT))).toEqual([
      'astro-aeo/ops/generators/check-schema-gone.mjs (named by astro-aeo/package.json, script schema:check)',
      'astro-aeo/bin/missing.js (named by astro-aeo/package.json, bin astro-aeo)',
      'astro-aeo/src/gone.d.ts (named by astro-aeo/package.json, exports ./gone types)',
    ]);
  });

  describe('retired folders', () => {
    const origin = { source: '.github/workflows/fake.yml', where: 'job build, step "Run"' };

    test('none of them is tracked in the package', () => {
      for (const name of RETIRED) {
        expect(execFileSync('git', ['ls-files', '--', name], { cwd: PACKAGE_ROOT, encoding: 'utf8' }), name).toBe('');
      }
    });

    test('reports a path below a retired folder, from the package folder or the root', () => {
      const text = 'node test/fixtures/sites/demo/run.mjs && cat kit/scripts/x.mjs && node ops/scripts/y.mjs ops/config/z.js ops/benchmarks/a ops/release-evidence/b.md';
      const stale = (/** @type {string} */ path) => `${path} (named by .github/workflows/fake.yml, job build, step "Run") is below a retired folder`;
      expect(missingPaths(textCandidates(text, PACKAGE_ROOT, origin))).toEqual(['test/fixtures/sites/demo/run.mjs', 'kit/scripts/x.mjs', 'ops/scripts/y.mjs', 'ops/config/z.js', 'ops/benchmarks/a', 'ops/release-evidence/b.md'].map((path) => stale(`astro-aeo/${path}`)));
      // At the repository root `kit/` is the shared configs folder: `kit/scripts/` is a missing path there, not a retired one.
      const named = '(named by .github/workflows/fake.yml, job build, step "Run")';
      expect(missingPaths(textCandidates(text, REPO_ROOT, origin))).toEqual([stale('test/fixtures/sites/demo/run.mjs'), `kit/scripts/x.mjs ${named}`, ...['ops/scripts/y.mjs', 'ops/config/z.js', 'ops/benchmarks/a', 'ops/release-evidence/b.md'].map(stale)]);
    });

    test('keeps the repository root kit/config valid and plain words alone', () => {
      expect(missingPaths(textCandidates('biome ci --config-path kit/config/biome.base.jsonc', REPO_ROOT, origin))).toEqual([]);
      expect(isRetired('kit/config/biome.base.jsonc', REPO_ROOT)).toBe(false);
      expect(isRetired('kit/config/biome.base.jsonc', PACKAGE_ROOT)).toBe(true);
      // A command word is not a path, and the live subfolders of ops/ are not retired.
      expect(pathTokens('pnpm test && node --test src/a.test.js').filter((token) => isCandidate(token, PACKAGE_ROOT))).toEqual(['src/a.test.js']);
      expect(isRetired('ops/lib/paths.mjs', PACKAGE_ROOT)).toBe(false);
      expect(missingPaths(textCandidates('node ops/lib/paths.mjs', PACKAGE_ROOT, origin))).toEqual([]);
    });
  });

  test('reports a missing path in a Conductor script, ignoring comments', () => {
    const script = '# lands on fixtures/sites/demo/fixtures/sites/demo, on purpose\nexec astro dev --root "$repo_root/fixtures/sites/demoo"\n';
    expect(missingPaths(plainTextCandidates('.conductor/scripts/fake.sh', script))).toEqual(['fixtures/sites/demoo (named by .conductor/scripts/fake.sh, line 2)']);
  });
});
