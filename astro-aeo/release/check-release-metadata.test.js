import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PACKAGE_ROOT } from '../testing/paths.js';
import { isPublishableVersion } from './check-release-metadata.mjs';

describe('isPublishableVersion', () => {
  test('accepts SemVer 2.0.0 releases and prereleases', () => {
    for (const version of ['0.0.0', '1.2.3', '2.1.0', '10.20.30', '1.2.3-0', '1.2.3-alpha', '1.2.3-alpha.1', '1.2.3-rc.10', '1.2.3-0a', '1.2.3-x-y-z.--', '1.0.0-alpha.beta.11', '1.2.3-a1b2.0']) {
      expect(isPublishableVersion(version), version).toBe(true);
    }
  });

  test('rejects leading zeros in numeric identifiers', () => {
    for (const version of ['01.2.3', '1.02.3', '1.2.03', '00.0.0', '1.2.3-01', '1.2.3-alpha.01', '1.2.3-00']) {
      expect(isPublishableVersion(version), version).toBe(false);
    }
  });

  test('rejects build metadata, empty identifiers and other malformed versions', () => {
    for (const version of ['1.2.3+build', '1.2.3-alpha+build.1', '1.2.3-', '1.2.3-alpha..1', '1.2.3-alpha.', '1.2', '1.2.3.4', 'v1.2.3', ' 1.2.3', '1.2.3\n', '1.2.3-al_pha', '', undefined, 123]) {
      expect(isPublishableVersion(version), JSON.stringify(version)).toBe(false);
    }
  });
});

describe('check-release-metadata command', () => {
  test('still runs its checks when started as a script', async () => {
    const { version } = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
    const result = spawnSync(process.execPath, [resolve(PACKAGE_ROOT, 'release/check-release-metadata.mjs')], {
      cwd: PACKAGE_ROOT,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_REF_TYPE: '', GITHUB_REF_NAME: '' },
    });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain(`Release metadata agrees on ${version}.`);
    expect(result.status).toBe(0);
  });
});
