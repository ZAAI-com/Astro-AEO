import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, test } from 'vitest';
import { serializeIndexNowQueue } from '../build/indexnow-state.js';
import { writePrivateFile } from './indexnow-io.js';
import { formatFailedSubmitSummary } from './indexnow-output.js';
import { CLI_BIN } from '../../../../testing/paths.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('indexnow CLI dispatch', () => {
  test('submits an empty queue without resolving credentials', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-cli-'));
    roots.push(root);
    const queue = join(root, 'pending-v1.json');
    writePrivateFile(queue, serializeIndexNowQueue({ version: 1, origins: [] }));
    const result = spawnSync(process.execPath, [CLI_BIN, 'indexnow', 'submit', queue], {
      cwd: root,
      encoding: 'utf8',
      env: {},
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('0 submitted, 0 pending');
    expect(result.stderr).toBe('');
  });

  test('--json prints one object and --summary-output writes Markdown, with the same exit status', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-cli-'));
    roots.push(root);
    const queue = join(root, 'pending-v1.json');
    writePrivateFile(queue, serializeIndexNowQueue({ version: 1, origins: [] }));
    const run = (/** @type {string[]} */ flags) => spawnSync(process.execPath, [CLI_BIN, 'indexnow', 'submit', queue, ...flags], { cwd: root, encoding: 'utf8', env: {} });
    const json = run(['--json']);
    expect(json.status).toBe(0);
    expect(json.stderr).toBe('');
    expect(JSON.parse(json.stdout)).toEqual({ version: 1, submitted: 0, pending: 0, strictFailure: false, warnings: [] });
    const summary = run(['--summary-output', 'out/summary.md']);
    expect(summary.status).toBe(0);
    expect(summary.stdout).toBe('astro-aeo indexnow submit: 0 submitted, 0 pending\n');
    expect(readFileSync(join(root, 'out', 'summary.md'), 'utf8')).toBe('# Astro-AEO IndexNow submission\n\n0 URL(s) submitted, 0 pending: completed.\n');
  });

  test('an invocation error with --json exits 2 with nothing on stdout', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-cli-'));
    roots.push(root);
    const queue = join(root, 'pending-v1.json');
    writePrivateFile(queue, serializeIndexNowQueue({ version: 1, origins: [] }));
    const run = (/** @type {string[]} */ flags) => spawnSync(process.execPath, [CLI_BIN, 'indexnow', 'submit', ...flags], { cwd: root, encoding: 'utf8', env: {} });
    for (const flags of [
      [queue, '--json', '--bogus'],
      [join(root, 'missing.json'), '--json'],
      [queue, '--json', '--summary-output', queue],
    ]) {
      const result = run(flags);
      expect(result.status, flags.join(' ')).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/^astro-aeo: /u);
    }
    // The refused summary did not replace the queue.
    expect(readFileSync(queue, 'utf8')).toBe(serializeIndexNowQueue({ version: 1, origins: [] }));
    expect(existsSync(join(root, 'missing.json'))).toBe(false);
  });

  test('--summary-output still writes a summary when submit stops with exit 2', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-cli-'));
    roots.push(root);
    const queue = join(root, 'pending-v1.json');
    writePrivateFile(queue, '{bad');
    for (const flags of [
      ['--summary-output', 'out/summary.md'],
      ['--json', '--summary-output', 'out/summary.md'],
    ]) {
      rmSync(join(root, 'out'), { recursive: true, force: true });
      const result = spawnSync(process.execPath, [CLI_BIN, 'indexnow', 'submit', queue, ...flags], { cwd: root, encoding: 'utf8', env: {} });
      expect(result.status, flags.join(' ')).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(`astro-aeo: cannot parse ${queue} as JSON\n`);
      // The path goes through the summary's Markdown escaping; the exact bytes are pinned in indexnow-output.test.js.
      expect(readFileSync(join(root, 'out', 'summary.md'), 'utf8')).toBe(formatFailedSubmitSummary(`cannot parse ${queue} as JSON`, []));
    }
    // The queue is left as it was.
    expect(readFileSync(queue, 'utf8')).toBe('{bad');
  });

  test('uses exit 2 for invalid invocation', () => {
    const result = spawnSync(process.execPath, [CLI_BIN, 'indexnow', 'prepare', '--source', 'unsafe'], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--source must be cache or config');
  });
});
