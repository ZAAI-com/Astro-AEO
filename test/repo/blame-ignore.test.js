// @ts-check
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { REPO_ROOT } from '../setup/paths.js';

/** @param {string[]} args */
const git = (...args) =>
  execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

const revisions = readFileSync(join(REPO_ROOT, '.git-blame-ignore-revs'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));

// A shallow clone (the default checkout of a CI job) holds only the newest commits and
// cannot tell whether an older one is part of the history.
const shallow = git('rev-parse', '--is-shallow-repository') === 'true';

describe('.git-blame-ignore-revs', () => {
  test('lists full commit hashes', () => {
    expect(revisions.length).toBeGreaterThan(0);
    for (const revision of revisions) expect(revision).toMatch(/^[0-9a-f]{40}$/);
  });

  // A squash merge or a rebase gives the formatting commit a new hash, and its entry
  // then silently stops hiding anything from `git blame`.
  test.skipIf(shallow)('every listed commit is part of this history', () => {
    for (const revision of revisions) {
      expect(() => git('merge-base', '--is-ancestor', revision, 'HEAD'), revision).not.toThrow();
    }
  });
});
