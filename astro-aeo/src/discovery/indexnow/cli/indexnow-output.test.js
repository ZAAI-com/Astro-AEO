import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, test } from 'vitest';
import { serializeIndexNowQueue, sha256 } from '../build/indexnow-state.js';
import { IndexNowInvocationError, writePrivateFile } from './indexnow-io.js';
import { INDEXNOW_SUBMIT_JSON_VERSION, formatFailedSubmitSummary, formatSubmitJson, formatSubmitSummary, resolveSummaryOutput, writeFailedSubmitSummary, writeSubmitSummary } from './indexnow-output.js';
import { INDEXNOW_ENDPOINT, submitIndexNow } from './indexnow-submit.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function temporaryRoot() {
  const root = mkdtempSync(join(tmpdir(), 'astro-aeo-submit-output-'));
  roots.push(root);
  return root;
}

describe('indexnow submit outputs', () => {
  test('--json is exactly one versioned object with the documented fields', () => {
    const text = formatSubmitJson({ submitted: 3, pending: 1, strictFailure: true, warnings: ['IndexNow submission failed for https://example.com: HTTP 500'] });
    expect(text.endsWith('}\n')).toBe(true);
    const report = JSON.parse(text);
    expect(Object.keys(report)).toEqual(['version', 'submitted', 'pending', 'strictFailure', 'warnings']);
    expect(report).toEqual({ version: INDEXNOW_SUBMIT_JSON_VERSION, submitted: 3, pending: 1, strictFailure: true, warnings: ['IndexNow submission failed for https://example.com: HTTP 500'] });
    expect(INDEXNOW_SUBMIT_JSON_VERSION).toBe(1);
  });

  test('the Markdown summary states the outcome and neutralizes markup in warnings', () => {
    expect(formatSubmitSummary({ submitted: 2, pending: 0, strictFailure: false, warnings: [] })).toBe('# Astro-AEO IndexNow submission\n\n2 URL(s) submitted, 0 pending: completed.\n');
    const summary = formatSubmitSummary({ submitted: 0, pending: 4, strictFailure: true, warnings: ['failed <script>x</script> | *bold*\n# heading'] });
    expect(summary).toContain('0 URL(s) submitted, 4 pending: failed (strict).');
    expect(summary).toContain('- failed \\<script\\>x\\</script\\> \\| \\*bold\\* \\# heading');
    expect(formatSubmitSummary({ submitted: 1, pending: 1, strictFailure: false, warnings: ['w'] })).toContain('completed with warnings');
  });

  test('--summary-output may not replace the queue, its journal or private state', () => {
    const cwd = temporaryRoot();
    const queueFile = join(cwd, '.astro', 'aeo-cache', 'indexnow', 'pending-v1.json');
    expect(resolveSummaryOutput('summary.md', { cwd, queueFile })).toBe(join(cwd, 'summary.md'));
    for (const value of ['', '  ', '.astro/aeo-cache/indexnow/ack-v1.json', '.astro/aeo-cache/indexnow', join(cwd, '.astro/aeo-cache/indexnow/summary.md')]) {
      expect(() => resolveSummaryOutput(value, { cwd, queueFile }), value).toThrow(IndexNowInvocationError);
    }
    const custom = join(cwd, 'queue.json');
    expect(() => resolveSummaryOutput('queue.json', { cwd, queueFile: custom })).toThrow(/must not name the IndexNow queue/u);
    expect(() => resolveSummaryOutput('progress-v1.json', { cwd, queueFile: custom })).toThrow(IndexNowInvocationError);
    expect(resolveSummaryOutput('other.md', { cwd, queueFile: custom })).toBe(join(cwd, 'other.md'));
  });

  test('--summary-output may not reach the queue, its journal or private state through a linked folder', () => {
    const cwd = temporaryRoot();
    const state = join(cwd, '.astro', 'aeo-cache', 'indexnow');
    mkdirSync(state, { recursive: true });
    symlinkSync(state, join(cwd, 'reports'));
    const queueFile = join(state, 'pending-v1.json');
    for (const value of ['reports/summary.md', 'reports/pending-v1.json', 'reports/ack-v1.json', 'reports/new/summary.md', '.ASTRO/aeo-cache/indexnow/summary.md']) {
      expect(() => resolveSummaryOutput(value, { cwd, queueFile }), value).toThrow(/must not name the IndexNow queue/u);
    }
    const queues = join(cwd, 'queues');
    mkdirSync(queues);
    symlinkSync(queues, join(cwd, 'linked-queues'));
    const custom = join(queues, 'queue.json');
    for (const value of ['linked-queues/queue.json', 'linked-queues/progress-v1.json']) {
      expect(() => resolveSummaryOutput(value, { cwd, queueFile: custom }), value).toThrow(/must not name the IndexNow queue/u);
    }
    // A linked folder that leads anywhere else is fine, and the path is kept as typed.
    mkdirSync(join(cwd, 'out'));
    symlinkSync(join(cwd, 'out'), join(cwd, 'linked-out'));
    expect(resolveSummaryOutput('linked-out/summary.md', { cwd, queueFile })).toBe(join(cwd, 'linked-out', 'summary.md'));
    expect(resolveSummaryOutput('linked-queues/summary.md', { cwd, queueFile: custom })).toBe(join(cwd, 'linked-queues', 'summary.md'));
  });

  test('writes the summary through a renamed temporary file and reports a failure as a warning', () => {
    const root = temporaryRoot();
    const result = { submitted: 1, pending: 0, strictFailure: false, warnings: [] };
    const file = join(root, 'out', 'summary.md');
    expect(writeSubmitSummary(file, result)).toBeUndefined();
    expect(readFileSync(file, 'utf8')).toBe(formatSubmitSummary(result));
    expect(readdirSync(join(root, 'out'))).toEqual(['summary.md']);
    mkdirSync(join(root, 'taken'));
    expect(writeSubmitSummary(join(root, 'taken'), result)).toMatch(/^IndexNow could not write the --summary-output file: /u);
  });

  test('the summary of a run that stopped with an error gives the message, the warnings and no counts', () => {
    expect(formatFailedSubmitSummary('cannot parse /tmp/q.json as JSON', [])).toBe('# Astro-AEO IndexNow submission\n\nSubmission stopped with an error (exit 2): cannot parse /tmp/q.json as JSON\n');
    expect(formatFailedSubmitSummary('bad <b>*queue*</b>\n# x', ['lock | left'])).toBe('# Astro-AEO IndexNow submission\n\nSubmission stopped with an error (exit 2): bad \\<b\\>\\*queue\\*\\</b\\> \\# x\n\nWarnings:\n\n- lock \\| left\n');
  });

  test('writes the failure summary, and a failure to write it becomes a warning on the error', () => {
    const root = temporaryRoot();
    const file = join(root, 'out', 'summary.md');
    const error = Object.assign(new IndexNowInvocationError('invalid IndexNow queue'), { warnings: ['lock left'] });
    expect(writeFailedSubmitSummary(file, error)).toBe(error);
    expect(readFileSync(file, 'utf8')).toBe(formatFailedSubmitSummary('invalid IndexNow queue', ['lock left']));
    expect(error.warnings).toEqual(['lock left']);
    mkdirSync(join(root, 'taken'));
    const unwritable = new IndexNowInvocationError('invalid IndexNow queue');
    const rethrown = /** @type {Error & { warnings?: string[] }} */ (writeFailedSubmitSummary(join(root, 'taken'), unwritable));
    expect(rethrown).toBe(unwritable);
    expect(rethrown.warnings).toEqual([expect.stringMatching(/^IndexNow could not write the --summary-output file: /u)]);
    // A thrown value that is not an Error still keeps the warning.
    const wrapped = /** @type {Error & { warnings?: string[] }} */ (writeFailedSubmitSummary(join(root, 'taken'), 'plain'));
    expect(wrapped.message).toBe('plain');
    expect(wrapped.warnings).toHaveLength(1);
  });

  test('neither output carries the key, a key-derived path or a POST body', async () => {
    const root = temporaryRoot();
    const KEY = 'secret-Key-4567';
    writePrivateFile(join(root, 'key.txt'), `${KEY}\n`);
    const queuePath = join(root, 'pending-v1.json');
    writePrivateFile(
      queuePath,
      serializeIndexNowQueue({
        version: 1,
        origins: [
          {
            origin: 'https://example.com',
            mode: 'private',
            strict: true,
            targetDigest: sha256('target'),
            key: { source: 'file', path: 'key.txt' },
            operations: [{ url: 'https://example.com/private-page', operation: 'upsert', fingerprint: sha256('a') }],
          },
        ],
      }),
    );
    /** @type {string[]} */
    const bodies = [];
    const result = await submitIndexNow(queuePath, {
      projectRoot: root,
      env: {},
      sleep: async () => {},
      transport: {
        async request(url, options) {
          if (url === INDEXNOW_ENDPOINT) {
            bodies.push(String(options.body));
            return { status: 403, headers: {}, body: `rejected ${options.body}`, url };
          }
          return { status: 200, headers: {}, body: KEY, url };
        },
      },
    });
    expect(result).toMatchObject({ submitted: 0, pending: 1, strictFailure: true });
    expect(bodies).toHaveLength(1);
    const outputs = [formatSubmitJson(result), formatSubmitSummary(result)];
    for (const output of outputs) {
      expect(output).not.toContain(KEY);
      expect(output).not.toContain(`${KEY}.txt`);
      expect(output).not.toContain('key.txt');
      expect(output).not.toContain(bodies[0]);
      expect(output).not.toContain('urlList');
    }
    expect(JSON.parse(outputs[0]).warnings).toEqual(['IndexNow submission failed for https://example.com: HTTP 403']);
  });

  test('the failure summary of a key that does not verify carries neither the key nor its path', async () => {
    const root = temporaryRoot();
    const KEY = 'secret-Key-4567';
    writePrivateFile(join(root, 'key.txt'), `${KEY}\n`);
    const queuePath = join(root, 'pending-v1.json');
    writePrivateFile(
      queuePath,
      serializeIndexNowQueue({
        version: 1,
        origins: [
          {
            origin: 'https://example.com',
            mode: 'private',
            strict: false,
            targetDigest: sha256('target'),
            key: { source: 'file', path: 'key.txt' },
            operations: [{ url: 'https://example.com/private-page', operation: 'upsert', fingerprint: sha256('a') }],
          },
        ],
      }),
    );
    const error = await submitIndexNow(queuePath, {
      projectRoot: root,
      env: {},
      sleep: async () => {},
      transport: {
        async request(url) {
          return { status: 200, headers: {}, body: 'another-key-0000', url };
        },
      },
    }).catch((/** @type {unknown} */ thrown) => thrown);
    expect(error).toBeInstanceOf(IndexNowInvocationError);
    const file = join(root, 'summary.md');
    writeFailedSubmitSummary(file, error);
    const summary = readFileSync(file, 'utf8');
    expect(summary).toContain('Submission stopped with an error (exit 2): IndexNow key verification failed for https://example.com');
    for (const secret of [KEY, `${KEY}.txt`, 'key.txt']) expect(summary).not.toContain(secret);
  });
});
