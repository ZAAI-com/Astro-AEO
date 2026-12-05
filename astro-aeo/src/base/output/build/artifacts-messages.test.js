// Pins every writer message no other test names verbatim: diagnostics (code, severity,
// message, pathname), logger text, thrown errors and the onSettled calls, branch by
// branch. Everything goes through the public `createArtifactWriter` facade so the
// pins hold while the writer's internals move between modules.
import { test, expect, describe, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createArtifactWriter } from './artifacts.js';

let sandbox;
let dir;

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'aeo-artifact-messages-'));
  dir = join(sandbox, 'project');
  mkdirSync(dir);
});

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

/** Run a scenario and record everything the writer said. */
function observe(scenario) {
  const diagnostics = [];
  const warnings = [];
  const infos = [];
  const settled = [];
  const logger = { info: (m) => infos.push(m), warn: (m) => warnings.push(m) };
  const deferred = (options = {}) =>
    createArtifactWriter({
      distDir: pathToFileURL(`${dir}/`),
      logger,
      deferred: true,
      projectRoot: dir,
      diagnostics,
      failOn: 'error',
      onSettled: (result) => settled.push(result),
      ...options,
    });
  const immediate = (options = {}) =>
    createArtifactWriter({
      distDir: pathToFileURL(`${dir}/`),
      logger,
      ...options,
    });
  let error;
  let result;
  try {
    result = scenario({ deferred, immediate, diagnostics, warnings, infos, settled });
  } catch (caught) {
    error = describeError(caught);
  }
  return { diagnostics, warnings, infos, settled, ...(error ? { error } : {}), ...(result === undefined ? {} : { result }) };
}

/** @param {unknown} error */
function describeError(error) {
  const value = /** @type {any} */ (error);
  return {
    type: value.constructor.name,
    message: value.message,
    ...(Array.isArray(value.errors) ? { errors: value.errors.map(describeError) } : {}),
  };
}

/** Return the error a call throws, described, or fail. */
function thrown(fn) {
  try {
    fn();
  } catch (error) {
    return describeError(error);
  }
  throw new Error('expected the call to throw');
}

const write = (route, extra = {}) => ({ owner: 'llmsTxt', route, contents: route, ...extra });
const file = (path, contents = 'existing') => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, contents);
  return path;
};
const diagnostic = (code, severity, message, pathname) => ({
  version: 1,
  code,
  severity,
  message,
  ...(pathname ? { pathname } : {}),
});
const retained = (count, reason) => `astro-aeo: ${reason}, so ${count} stale output(s) from the previous build were kept; ` + 'the next build with a writable cache removes them.';
const VALIDATION = (count) => ({
  type: 'ArtifactValidationError',
  message: `astro-aeo: artifact validation failed with ${count} blocking diagnostic(s).`,
});
const AGGREGATE = 'astro-aeo: the build failed and one or more mandatory marker redactions could not be completed.';
const AGGREGATE_MANIFEST = 'astro-aeo: the build failed and its diagnostics manifest could not be updated.';
const COMMIT_FAILED = 'astro-aeo: the artifact transaction failed and was rolled back.';
const CONFLICT = (claimants, label) => `astro-aeo: generated artifact claims from ${claimants} conflict at ${label}; no claimant was emitted. Change one claimant's exact output pathname.`;

/** Two claims on one served pathname: a mandatory validation failure. */
function conflicting(writer) {
  writer.write(write('/same.txt'));
  writer.write(write('/same.txt', { owner: 'urlMap' }));
}
const SAME = diagnostic('artifact-generated-conflict', 'error', CONFLICT('core "llmsTxt", core "urlMap"', '/same.txt'), '/same.txt');

/** Emit `names` once so a later build has a prior ownership ledger. */
function priorBuild(deferred, names) {
  const first = deferred({ onSettled: undefined });
  for (const name of names) first.write(write(`/${name}`, { contents: name }));
  first.commit();
}

describe('artifact writer messages', () => {
  test.each([
    {
      name: 'url-map-existing-output inside the output directory',
      run: ({ deferred }) => {
        const path = file(join(dir, 'docs', 'Url-Map.md'));
        const writer = deferred();
        writer.write({ path, owner: 'urlMap', contents: 'generated' });
        return writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('url-map-existing-output', 'warning', 'astro-aeo: /docs/Url-Map.md already exists; the project-root URL map was preserved. Choose a different output path.')],
        warnings: ['astro-aeo: /docs/Url-Map.md already exists; the project-root URL map was preserved. Choose a different output path.'],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'url-map-existing-output labels a project-root path outside the output directory',
      run: ({ deferred }) => {
        const path = file(join(dir, 'Url-Map.md'));
        const writer = deferred({ distDir: pathToFileURL(`${join(dir, 'dist')}/`) });
        writer.write({ path, owner: 'urlMap', contents: 'generated' });
        return writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('url-map-existing-output', 'warning', 'astro-aeo: /Url-Map.md already exists; the project-root URL map was preserved. Choose a different output path.')],
        warnings: ['astro-aeo: /Url-Map.md already exists; the project-root URL map was preserved. Choose a different output path.'],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'url-map-existing-output labels a path outside both roots',
      run: ({ deferred }) => {
        const path = file(join(sandbox, 'outside', 'Url-Map.md'));
        const writer = deferred();
        writer.write({ path, owner: 'urlMap', contents: 'generated' });
        return writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('url-map-existing-output', 'warning', 'astro-aeo: <external artifact path> already exists; the project-root URL map was preserved. Choose a different output path.')],
        warnings: ['astro-aeo: <external artifact path> already exists; the project-root URL map was preserved. Choose a different output path.'],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'url-map-public-file warns even under the overwrite policy',
      run: ({ deferred }) => {
        const publicRoot = join(dir, 'public');
        const path = file(join(publicRoot, 'Url-Map.md'));
        const writer = deferred({ publicDir: pathToFileURL(`${publicRoot}/`) });
        writer.write({ path, owner: 'urlMap', contents: 'generated', onConflict: 'overwrite' });
        const report = writer.commit();
        return { report, contents: readFileSync(path, 'utf8') };
      },
      expected: {
        diagnostics: [diagnostic('url-map-public-file', 'warning', 'astro-aeo: /public/Url-Map.md also exists in public/. Astro-AEO overwrote the committed file; remove it, or choose a different output path.')],
        warnings: ['astro-aeo: /public/Url-Map.md also exists in public/. Astro-AEO overwrote the committed file; remove it, or choose a different output path.'],
        infos: [],
        settled: [{ committed: true }],
        result: { report: { total: 1, byOwner: { urlMap: 1 } }, contents: 'generated' },
      },
    },
    {
      name: 'artifact-external-owner-preserved names a project route and public/',
      run: ({ deferred }) => {
        const publicRoot = join(dir, 'public');
        file(join(publicRoot, 'both.txt'));
        const writer = deferred({
          publicDir: pathToFileURL(`${publicRoot}/`),
          routePaths: new Set(['/both.txt']),
        });
        writer.write(write('/both.txt'));
        return writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('artifact-external-owner-preserved', 'warning', 'astro-aeo: /both.txt is owned by a project route and public/. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', '/both.txt')],
        warnings: ['astro-aeo: /both.txt is owned by a project route and public/. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.'],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'artifact-external-owner-preserved names existing build output',
      run: ({ deferred }) => {
        file(join(dir, 'existing.txt'));
        const writer = deferred();
        writer.write(write('/existing.txt'));
        return writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('artifact-external-owner-preserved', 'warning', 'astro-aeo: /existing.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', '/existing.txt')],
        warnings: ['astro-aeo: /existing.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.'],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'artifact-external-owner-replaced is info for core and plugin authorization',
      run: ({ deferred }) => {
        const publicRoot = join(dir, 'public');
        file(join(publicRoot, 'plugin.txt'));
        const writer = deferred({
          publicDir: pathToFileURL(`${publicRoot}/`),
          routePaths: new Set(['/route.txt']),
          replacePaths: ['/route.txt'],
        });
        writer.write(write('/route.txt'));
        writer.write({
          pathname: '/plugin.txt',
          owner: { kind: 'plugin', name: 'fixture' },
          replace: true,
          representation: { body: 'plugin', contentType: 'text/plain' },
        });
        return writer.report();
      },
      expected: {
        diagnostics: [
          diagnostic('artifact-external-owner-replaced', 'info', 'astro-aeo: /route.txt replaced a project route by exact authorization.', '/route.txt'),
          diagnostic('artifact-external-owner-replaced', 'info', 'astro-aeo: /plugin.txt replaced public/ by exact authorization.', '/plugin.txt'),
        ],
        warnings: [],
        infos: ['astro-aeo: artifact registry wrote 2 artifact(s): llmsTxt=1, plugin:fixture=1'],
        settled: [{ committed: true }],
        result: { total: 2, byOwner: { llmsTxt: 1, 'plugin:fixture': 1 } },
      },
    },
    {
      name: 'artifact-group-skipped follows the member that blocked it',
      run: ({ deferred }) => {
        file(join(dir, 'blocked.txt'));
        const writer = deferred();
        writer.write(write('/blocked.txt', { group: 'pins/group' }));
        writer.write(write('/free.txt', { group: 'pins/group' }));
        return writer.commit();
      },
      expected: {
        diagnostics: [
          diagnostic('artifact-external-owner-preserved', 'warning', 'astro-aeo: /blocked.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', '/blocked.txt'),
          diagnostic('artifact-group-skipped', 'warning', 'astro-aeo: atomic artifact group pins/group was skipped because not every member could be emitted.'),
        ],
        warnings: [
          'astro-aeo: /blocked.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.',
          'astro-aeo: atomic artifact group pins/group was skipped because not every member could be emitted.',
        ],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 0, byOwner: {} },
      },
    },
    {
      name: 'registration diagnostics keep their wording',
      run: ({ deferred }) => {
        const writer = deferred({ base: '/docs', replacePaths: ['/docs/*.txt'] });
        const accepted = [
          writer.write({ pathname: '/docs/a.txt', owner: { kind: 'plugin', name: 'fixture' }, representation: { body: 'a', contentType: 'text/plain\0x' } }),
          writer.write({ pathname: '/a//b', owner: { kind: 'plugin', name: 'fixture' }, representation: { body: 'b', contentType: 'text/plain' } }),
          writer.write({ pathname: '/other/x.txt', owner: { kind: 'plugin', name: 'fixture' }, representation: { body: 'x', contentType: 'text/plain' } }),
          writer.write({ owner: 'urlMap', contents: 'x' }),
        ];
        return { accepted, error: thrown(() => writer.commit()) };
      },
      expected: {
        diagnostics: [
          diagnostic('artifact-invalid-replacement-path', 'error', 'Invalid exact artifact replacement pathname: /docs/*.txt'),
          diagnostic('artifact-invalid-representation', 'error', 'astro-aeo: an artifact returned an invalid representation.'),
          diagnostic('artifact-invalid-pathname', 'error', 'astro-aeo: invalid exact artifact pathname /a//b.'),
          diagnostic('artifact-invalid-destination', 'error', 'astro-aeo: /other/x.txt cannot be mapped to a safe build-output destination.', '/other/x.txt'),
          diagnostic('artifact-invalid-destination', 'error', 'astro-aeo: an internal project-file artifact requires a destination.'),
        ],
        warnings: [
          'Invalid exact artifact replacement pathname: /docs/*.txt',
          'astro-aeo: an artifact returned an invalid representation.',
          'astro-aeo: invalid exact artifact pathname /a//b.',
          'astro-aeo: /other/x.txt cannot be mapped to a safe build-output destination.',
          'astro-aeo: an internal project-file artifact requires a destination.',
        ],
        infos: [],
        settled: [{ committed: false }],
        result: { accepted: [false, false, false, false], error: VALIDATION(5) },
      },
    },
    {
      name: 'artifact-generated-conflict labels served, ancestor and external destinations',
      run: ({ deferred }) => {
        const outside = join(sandbox, 'outside', 'Url-Map.md');
        const writer = deferred();
        conflicting(writer);
        writer.write(write('/nested'));
        writer.write(write('/nested/child.txt'));
        writer.write({ path: outside, owner: 'urlMap', contents: 'a' });
        writer.write({ path: outside, owner: 'llmsTxt', contents: 'b' });
        writer.commit();
      },
      expected: {
        diagnostics: [SAME, diagnostic('artifact-generated-conflict', 'error', CONFLICT('core "llmsTxt", core "urlMap"', '<external artifact path>')), diagnostic('artifact-generated-conflict', 'error', CONFLICT('core "llmsTxt", core "llmsTxt"', '/nested and /nested/child.txt'), '/nested')],
        warnings: [CONFLICT('core "llmsTxt", core "urlMap"', '/same.txt'), CONFLICT('core "llmsTxt", core "urlMap"', '<external artifact path>'), CONFLICT('core "llmsTxt", core "llmsTxt"', '/nested and /nested/child.txt')],
        infos: [],
        settled: [{ committed: false }],
        error: VALIDATION(3),
      },
    },
    {
      name: 'artifact-redaction-failed aggregates every failed redaction after a validation failure',
      run: ({ deferred }) => {
        const broken = file(join(dir, 'broken.html'), '<p>marker</p>');
        const throwing = file(join(dir, 'throwing.html'), '<p>marker</p>');
        const healthy = file(join(dir, 'healthy.html'), '<p>marker</p>');
        const writer = deferred();
        writer.stageRedaction(broken, 'first-redaction', (value) => value);
        writer.stageRedaction(broken, 'second-redaction', () => 42);
        writer.stageRedaction(throwing, 'throwing-redaction', () => {
          throw new Error('redaction exploded');
        });
        writer.stageRedaction(healthy, 'healthy-redaction', (value) => value.replace('marker', ''));
        conflicting(writer);
        const error = thrown(() => writer.commit());
        // The healthy file is still redacted: cleanup is per file.
        return { error, healthy: readFileSync(healthy, 'utf8') };
      },
      expected: {
        diagnostics: [SAME, diagnostic('artifact-redaction-failed', 'error', 'astro-aeo: 2 mandatory marker redaction(s) failed while aborting the build.')],
        warnings: [CONFLICT('core "llmsTxt", core "urlMap"', '/same.txt'), 'astro-aeo: 2 mandatory marker redaction(s) failed while aborting the build.'],
        infos: [],
        settled: [{ committed: false }],
        result: {
          error: {
            type: 'AggregateError',
            message: AGGREGATE,
            errors: [VALIDATION(1), { type: 'TypeError', message: 'astro-aeo: second-redaction returned a non-string redaction.' }, { type: 'Error', message: 'redaction exploded' }],
          },
          healthy: '<p></p>',
        },
      },
    },
    {
      name: 'a non-string HTML transform fails the commit and names the edit that returned it',
      run: ({ deferred }) => {
        const html = file(join(dir, 'index.html'), '<head></head>');
        const writer = deferred({ onDiagnostics: () => {} });
        writer.stageTransform(html, 'first-transform', (value) => value);
        writer.stageTransform(html, 'second-transform', () => 42);
        writer.write(write('/kept.txt'));
        writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('artifact-commit-failed', 'error', COMMIT_FAILED)],
        warnings: [COMMIT_FAILED],
        infos: [],
        settled: [{ committed: false }],
        error: { type: 'TypeError', message: 'astro-aeo: second-transform returned a non-string HTML transform.' },
      },
    },
    {
      name: 'onDiagnostics throwing during the re-persist joins the commit failure',
      run: ({ deferred }) => {
        let calls = 0;
        const writer = deferred({
          beforeApply() {
            throw new Error('apply failed');
          },
          onDiagnostics() {
            calls++;
            if (calls === 2) throw new Error('persist failed');
          },
        });
        writer.write(write('/a.txt'));
        writer.commit();
      },
      expected: {
        diagnostics: [diagnostic('artifact-commit-failed', 'error', COMMIT_FAILED)],
        warnings: [COMMIT_FAILED],
        infos: [],
        settled: [{ committed: false }],
        error: {
          type: 'AggregateError',
          message: AGGREGATE_MANIFEST,
          errors: [
            { type: 'Error', message: 'apply failed' },
            { type: 'Error', message: 'persist failed' },
          ],
        },
      },
    },
    {
      name: 'onDiagnostics throwing before validation is rethrown as is',
      run: ({ deferred }) => {
        const writer = deferred({
          onDiagnostics() {
            throw new Error('first persist failed');
          },
        });
        writer.write(write('/a.txt'));
        writer.commit();
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [{ committed: false }],
        error: { type: 'Error', message: 'first persist failed' },
      },
    },
    {
      name: 'the read-only cache retention warning',
      run: ({ deferred }) => {
        priorBuild(deferred, ['old.txt', 'keep.txt']);
        const writer = deferred({ staleDeletion: false });
        writer.write(write('/keep.txt', { contents: 'keep.txt' }));
        return writer.commit();
      },
      expected: {
        diagnostics: [],
        warnings: [retained(1, 'the processing cache is read-only')],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 1, byOwner: { llmsTxt: 1 } },
      },
    },
    {
      name: 'the incomplete page inventory retention warning',
      run: ({ deferred }) => {
        priorBuild(deferred, ['old.txt', 'older.txt', 'keep.txt']);
        const writer = deferred();
        writer.write(write('/keep.txt', { contents: 'keep.txt' }));
        writer.withholdStaleDeletion();
        return writer.commit();
      },
      expected: {
        diagnostics: [],
        warnings: [retained(2, 'the page inventory is incomplete')],
        infos: [],
        settled: [{ committed: true }],
        result: { total: 1, byOwner: { llmsTxt: 1 } },
      },
    },
    {
      name: 'stale deletion authority cannot change after resolution or commit',
      run: ({ deferred }) => {
        const resolved = deferred();
        resolved.resolve();
        const committed = deferred();
        committed.commit();
        const previewed = deferred();
        previewed.preview();
        previewed.withholdStaleDeletion();
        return [thrown(() => resolved.withholdStaleDeletion()), thrown(() => committed.withholdStaleDeletion())];
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [{ committed: true }],
        result: [
          { type: 'Error', message: 'astro-aeo: cannot change stale deletion authority after resolution' },
          { type: 'Error', message: 'astro-aeo: cannot change stale deletion authority after resolution' },
        ],
      },
    },
    {
      name: 'registration after ownership resolution or commit',
      run: ({ deferred }) => {
        const html = join(dir, 'index.html');
        const resolved = deferred();
        resolved.resolve();
        const committed = deferred();
        committed.commit();
        return [resolved, committed].map((writer) => [
          thrown(() => writer.write(write('/late.txt'))),
          thrown(() => writer.stageTransform(html, 'late', (value) => value)),
          thrown(() => writer.stageRedaction(html, 'late', (value) => value)),
          thrown(() => writer.stagePrivateWrite(join(dir, 'state.json'), '{}')),
          thrown(() => writer.stagePrivateDelete(join(dir, 'state.json'))),
        ]);
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [{ committed: true }],
        result: Array.from({ length: 2 }, () => [
          { type: 'Error', message: 'astro-aeo: cannot register an artifact after ownership resolution' },
          { type: 'Error', message: 'astro-aeo: cannot register an HTML transform after ownership resolution' },
          { type: 'Error', message: 'astro-aeo: cannot register a redaction after ownership resolution' },
          { type: 'Error', message: 'astro-aeo: cannot register private state after ownership resolution' },
          { type: 'Error', message: 'astro-aeo: cannot register private state after ownership resolution' },
        ]),
      },
    },
    {
      name: 'private-state argument errors',
      run: ({ deferred }) => {
        const writer = deferred();
        return [
          thrown(() => writer.stagePrivateWrite('', '{}')),
          thrown(() => writer.stagePrivateWrite(/** @type {any} */ (undefined), '{}')),
          thrown(() => writer.stagePrivateWrite(join(dir, 'state.json'), /** @type {any} */ (42))),
          thrown(() => writer.stagePrivateDelete('')),
          thrown(() => writer.stagePrivateDelete(/** @type {any} */ (7))),
        ];
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [],
        result: [
          { type: 'TypeError', message: 'astro-aeo: private state requires a non-empty destination' },
          { type: 'TypeError', message: 'astro-aeo: private state requires a non-empty destination' },
          { type: 'TypeError', message: 'astro-aeo: private state must be text, bytes, or a producer' },
          { type: 'TypeError', message: 'astro-aeo: private state requires a non-empty destination' },
          { type: 'TypeError', message: 'astro-aeo: private state requires a non-empty destination' },
        ],
      },
    },
    {
      name: 'private state is written with its mode and deleted in the same commit',
      run: ({ deferred }) => {
        const doomed = file(join(dir, '.astro', 'doomed.json'));
        const writer = deferred();
        writer.stagePrivateWrite(join(dir, '.astro', 'text.json'), '{"text":true}');
        writer.stagePrivateWrite(join(dir, '.astro', 'produced.json'), () => '{"produced":true}', { mode: 0o640 });
        writer.stagePrivateDelete(doomed, { confineTo: dir });
        writer.commit();
        return ['text.json', 'produced.json'].map((name) => {
          const path = join(dir, '.astro', name);
          return [readFileSync(path, 'utf8'), statSync(path).mode & 0o777];
        });
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [{ committed: true }],
        result: [
          ['{"text":true}', 0o600],
          ['{"produced":true}', 0o640],
        ],
      },
    },
    {
      name: 'immediate writes require an output path',
      run: ({ immediate }) => {
        immediate().write({ owner: 'llmsTxt', route: '/llms.txt', contents: 'x' });
      },
      expected: {
        diagnostics: [],
        warnings: [],
        infos: [],
        settled: [],
        error: { type: 'Error', message: 'astro-aeo: immediate artifact writes require an output path' },
      },
    },
    {
      name: 'immediate overwrite and skip warnings',
      run: ({ immediate }) => {
        const publicRoot = join(dir, 'public');
        file(join(publicRoot, 'llms.txt'));
        const path = file(join(dir, 'llms.txt'), 'copied');
        const writer = immediate({
          publicDir: pathToFileURL(`${publicRoot}/`),
          routePaths: new Set(['/llms.txt']),
        });
        return [
          writer.write({ path, owner: 'dotmd', route: '/llms.txt', contents: 'a', onConflict: 'overwrite' }),
          writer.write({ path, owner: 'llmsTxt', route: '/llms.txt', contents: 'b', onConflict: 'warn-overwrite', conflictMessage: 'custom overwrite' }),
          writer.write({ path, owner: 'urlMap', route: '/llms.txt', contents: 'c', onConflict: 'skip', conflictMessage: 'custom skip' }),
          readFileSync(path, 'utf8'),
        ];
      },
      expected: {
        diagnostics: [],
        warnings: [
          'astro-aeo: /llms.txt is also produced by a route in this project. Astro-AEO overwrote it; remove the route, or turn off the dotmd output.',
          'astro-aeo: /llms.txt also exists in public/. Astro-AEO overwrote the copied file; remove it, or turn off the dotmd output.',
          'astro-aeo: llmsTxt and dotmd both write /llms.txt. Change one of their output paths; the later write wins and the earlier output is lost.',
          'astro-aeo: /llms.txt is also produced by a route in this project. Astro-AEO overwrote it; remove the route, or turn off the llmsTxt output.',
          'astro-aeo: /llms.txt also exists in public/. Astro-AEO overwrote the copied file; remove it, or turn off the llmsTxt output.',
          'custom overwrite',
          'custom skip',
          'astro-aeo: urlMap and llmsTxt both claim /llms.txt. The existing llmsTxt output was retained by the skip policy.',
          'astro-aeo: /llms.txt is also produced by a route in this project. The project route output was retained; turn off the urlMap output to remove this collision.',
          'astro-aeo: /llms.txt also exists in public/. The copied public file was retained; turn off the urlMap output to remove this collision.',
        ],
        infos: [],
        settled: [],
        result: [true, true, false, 'b'],
      },
    },
  ])('$name', ({ run, expected }) => {
    expect(observe(run)).toEqual(expected);
  });
});

describe('artifact writer inspection', () => {
  test('transformOwners lists every staged edit in staging order', () => {
    observe(({ deferred }) => {
      const writer = deferred();
      const html = join(dir, 'index.html');
      writer.stageTransform(html, 'head', (value) => value);
      writer.stageRedaction(html, 'marker-redaction', (value) => value);
      writer.stageTransform(html, 'tail', (value) => value);
      writer.stageTransform(join(dir, 'other.html'), 'other', (value) => value);
      expect(writer.transformOwners(html)).toEqual(['head', 'marker-redaction', 'tail']);
      expect(writer.transformOwners(join(dir, 'missing.html'))).toEqual([]);
    });
  });

  test.each([
    { withhold: false, stale: 'removed', warnings: [] },
    { withhold: true, stale: 'preserved', warnings: [retained(1, 'the page inventory is incomplete')] },
  ])('outputActions reports every action (withheld stale deletion: $withhold)', ({ withhold, stale, warnings }) => {
    const outcome = observe(({ deferred }) => {
      priorBuild(deferred, ['a.txt', 'b.txt', 'old.txt']);
      rmSync(join(dir, 'b.txt'));
      const writer = deferred({ routePaths: new Set(['/route.txt']) });
      writer.write(write('/a.txt', { contents: 'a.txt' }));
      writer.write(write('/b.txt', { contents: 'b.txt' }));
      writer.write(write('/c.txt', { contents: 'c.txt' }));
      writer.write(write('/route.txt'));
      writer.write({ route: '/runtime.txt', owner: { kind: 'core', name: 'llmsTxt' }, runtime: true });
      if (withhold) writer.withholdStaleDeletion();
      const actions = writer.outputActions();
      writer.commit();
      return actions;
    });
    expect(outcome).toEqual({
      diagnostics: [diagnostic('artifact-external-owner-preserved', 'warning', 'astro-aeo: /route.txt is owned by a project route. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', '/route.txt')],
      warnings: ['astro-aeo: /route.txt is owned by a project route. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', ...warnings],
      infos: [],
      settled: [{ committed: true }],
      result: [
        { pathname: '/a.txt', action: 'preserved' },
        { pathname: '/b.txt', action: 'restored' },
        { pathname: '/c.txt', action: 'generated' },
        { pathname: '/old.txt', action: stale },
        { pathname: '/route.txt', action: 'preserved' },
        { pathname: '/runtime.txt', action: 'runtime' },
      ],
    });
  });

  test('preview reports once, reruns producers and does not freeze registration', () => {
    const outcome = observe(({ deferred, warnings }) => {
      file(join(dir, 'existing.txt'));
      const writer = deferred();
      let produced = 0;
      writer.write(write('/existing.txt'));
      writer.write({
        owner: 'edgeManifest',
        route: '/manifest.json',
        representation: { body: '', contentType: 'application/json; charset=utf-8' },
        produce: (emitted) => `${++produced}:${emitted('/existing.txt', 'llmsTxt')}`,
      });
      const first = writer.preview().manifestEntries.map((entry) => entry.status);
      const afterFirst = warnings.length;
      writer.preview();
      expect(writer.write(write('/late.txt'))).toBe(true);
      writer.commit();
      return { first, afterFirst, produced, body: readFileSync(join(dir, 'manifest.json'), 'utf8') };
    });
    expect(outcome).toEqual({
      diagnostics: [diagnostic('artifact-external-owner-preserved', 'warning', 'astro-aeo: /existing.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.', '/existing.txt')],
      warnings: ['astro-aeo: /existing.txt is owned by existing build output. The existing output was retained; add the exact path to artifacts.replace for a core artifact, or set replace: true on the plugin claim.'],
      infos: [],
      settled: [{ committed: true }],
      result: { first: ['preserved', 'emitted'], afterFirst: 1, produced: 3, body: '3:false' },
    });
  });
});

describe('onSettled fires exactly once on every exit path', () => {
  test.each([
    {
      name: 'success, then a second commit',
      arrange: (writer) => writer.write(write('/a.txt')),
      errors: [null, null],
      committed: true,
    },
    {
      name: 'validation failure, then a second commit',
      arrange: (writer) => conflicting(writer),
      errors: ['ArtifactValidationError', 'ArtifactValidationError'],
      committed: false,
    },
    {
      name: 'redaction failure, then a second commit',
      arrange: (writer) => {
        const html = file(join(dir, 'index.html'), '<p></p>');
        writer.stageRedaction(html, 'broken', () => {
          throw new Error('redaction failed');
        });
        conflicting(writer);
      },
      errors: ['AggregateError', 'AggregateError'],
      committed: false,
    },
    {
      name: 'a thrown beforeApply, then a second commit',
      options: {
        beforeApply() {
          throw new Error('apply failed');
        },
      },
      arrange: (writer) => writer.write(write('/a.txt')),
      // The retry rethrows the first failure without running again.
      errors: ['Error', 'Error'],
      committed: false,
    },
  ])('$name', ({ options, arrange, errors, committed }) => {
    const outcome = observe(({ deferred, settled }) => {
      const writer = deferred(options);
      arrange(writer);
      const seen = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          writer.commit();
          seen.push(null);
        } catch (error) {
          seen.push(/** @type {any} */ (error).constructor.name);
        }
        expect(settled).toEqual([{ committed }]);
      }
      return seen;
    });
    expect(outcome.result).toEqual(errors);
    expect(outcome.settled).toEqual([{ committed }]);
  });
});

describe('abort ends a writer that never committed', () => {
  const ABORTED = { type: 'Error', message: 'finalizer failed' };

  test('applies only the redactions, writes no artifact and settles once', () => {
    const outcome = observe(({ deferred }) => {
      const html = file(join(dir, 'index.html'), '<head>head-marker</head><p>marker</p>');
      const writer = deferred();
      writer.stageTransform(html, 'enrichment', (value) => value.replace('<p>', '<p class="enriched">'));
      writer.stageRedaction(html, 'marker-redaction', (value) => value.replaceAll('head-marker', '').replaceAll('marker', ''));
      writer.write(write('/llms.txt'));
      writer.stagePrivateWrite(join(dir, 'private.json'), '{}');
      const error = new Error('finalizer failed');
      const aborted = thrown(() => writer.abort(error));
      let later;
      try {
        writer.commit();
      } catch (caught) {
        later = caught;
      }
      let reported;
      try {
        writer.report();
      } catch (caught) {
        reported = caught;
      }
      return {
        aborted,
        sameError: later === error && reported === error,
        html: readFileSync(html, 'utf8'),
        artifact: existsSync(join(dir, 'llms.txt')),
        privateState: existsSync(join(dir, 'private.json')),
      };
    });
    expect(outcome).toEqual({
      diagnostics: [],
      warnings: [],
      infos: [],
      settled: [{ committed: false }],
      result: { aborted: ABORTED, sameError: true, html: '<head></head><p></p>', artifact: false, privateState: false },
    });
  });

  test('reports a failed redaction and rethrows it with the abort error', () => {
    const outcome = observe(({ deferred }) => {
      const html = file(join(dir, 'index.html'), '<p>marker</p>');
      const writer = deferred();
      writer.stageRedaction(html, 'broken', () => {
        throw new Error('redaction exploded');
      });
      return thrown(() => writer.abort(new Error('finalizer failed')));
    });
    expect(outcome).toEqual({
      diagnostics: [diagnostic('artifact-redaction-failed', 'error', 'astro-aeo: 1 mandatory marker redaction(s) failed while aborting the build.')],
      warnings: ['astro-aeo: 1 mandatory marker redaction(s) failed while aborting the build.'],
      infos: [],
      settled: [{ committed: false }],
      result: { type: 'AggregateError', message: AGGREGATE, errors: [ABORTED, { type: 'Error', message: 'redaction exploded' }] },
    });
  });

  test('after a successful commit it only rethrows and changes nothing', () => {
    const outcome = observe(({ deferred }) => {
      const html = file(join(dir, 'index.html'), '<p>marker</p>');
      const writer = deferred();
      writer.stageRedaction(html, 'marker-redaction', (value) => value.replace('marker', ''));
      writer.write(write('/llms.txt'));
      writer.commit();
      writeFileSync(html, '<p>rebuilt marker</p>');
      const before = readFileSync(join(dir, 'llms.txt'), 'utf8');
      const aborted = thrown(() => writer.abort(new Error('finalizer failed')));
      return { aborted, html: readFileSync(html, 'utf8'), artifact: readFileSync(join(dir, 'llms.txt'), 'utf8') === before, report: writer.commit() };
    });
    expect(outcome).toEqual({
      diagnostics: [],
      warnings: [],
      infos: [],
      settled: [{ committed: true }],
      result: { aborted: ABORTED, html: '<p>rebuilt marker</p>', artifact: true, report: { total: 1, byOwner: { llmsTxt: 1 } } },
    });
  });

  test('after a failed commit it only rethrows its own error', () => {
    const outcome = observe(({ deferred }) => {
      const writer = deferred();
      conflicting(writer);
      const first = thrown(() => writer.commit());
      const aborted = thrown(() => writer.abort(new Error('finalizer failed')));
      return { first, aborted, later: thrown(() => writer.commit()) };
    });
    expect(outcome).toEqual({
      diagnostics: [SAME],
      warnings: [CONFLICT('core "llmsTxt", core "urlMap"', '/same.txt')],
      infos: [],
      settled: [{ committed: false }],
      result: { first: VALIDATION(1), aborted: ABORTED, later: VALIDATION(1) },
    });
  });

  test('the immediate writer rethrows the error', () => {
    const outcome = observe(({ immediate }) => thrown(() => immediate().abort(new Error('finalizer failed'))));
    expect(outcome).toEqual({ diagnostics: [], warnings: [], infos: [], settled: [], result: ABORTED });
  });
});
