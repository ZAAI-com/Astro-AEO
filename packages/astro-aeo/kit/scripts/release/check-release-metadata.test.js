// @ts-check
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';
import { STARTER_ROOT, starterMetadataErrors } from './check-release-metadata.mjs';

const starter = { name: 'create-astro-aeo', version: '2.1.0' };

describe('starterMetadataErrors', () => {
  test('passes when both packages share the version', () => {
    expect(
      starterMetadataErrors({
        version: '2.1.0',
        starter,
        starterChangelog: '# create-astro-aeo\n',
        requireTag: false,
      }),
    ).toEqual([]);
  });

  test('fails when the two package versions differ', () => {
    expect(
      starterMetadataErrors({
        version: '2.1.0',
        starter: { ...starter, version: '2.0.1' },
        starterChangelog: '',
        requireTag: false,
      }),
    ).toEqual([
      'create-astro-aeo is "2.0.1" but astro-aeo is "2.1.0"; both release with one version (the Changesets fixed group)',
    ]);
  });

  test('with a tag required, also needs the version heading in the starter changelog', () => {
    const input = { version: '2.1.0', starter, requireTag: true };
    expect(starterMetadataErrors({ ...input, starterChangelog: '# create-astro-aeo\n' })).toEqual([
      'packages/create-astro-aeo/CHANGELOG.md has no exact "## 2.1.0" heading',
    ]);
    expect(
      starterMetadataErrors({ ...input, starterChangelog: '# create-astro-aeo\n\n## 2.1.0\n' }),
    ).toEqual([]);
    // 2.1.0 must not match 2.1.01 or 2x1x0.
    expect(
      starterMetadataErrors({ ...input, starterChangelog: '## 2.1.01\n## 2x1x0\n' }),
    ).toHaveLength(1);
  });

  test('fails when the folder holds another package', () => {
    expect(
      starterMetadataErrors({
        version: '2.1.0',
        starter: { name: 'other', version: '2.1.0' },
        starterChangelog: '',
        requireTag: false,
      }),
    ).toEqual(['packages/create-astro-aeo/package.json does not name create-astro-aeo']);
  });
});

describe('this repository', () => {
  test('the starter sits in packages/create-astro-aeo at the version of astro-aeo', () => {
    expect(STARTER_ROOT).toBe(join(REPO_ROOT, 'packages', 'create-astro-aeo'));
    const version = (/** @type {string} */ root) =>
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    expect(version(STARTER_ROOT)).toBe(version(PACKAGE_ROOT));
  });

  test('the script passes on the working tree', () => {
    const result = spawnSync(
      process.execPath,
      [join(PACKAGE_ROOT, 'kit/scripts/release/check-release-metadata.mjs')],
      { cwd: PACKAGE_ROOT, encoding: 'utf8', env: { ...process.env, GITHUB_REF_TYPE: '' } },
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/for astro-aeo and create-astro-aeo/);
  });
});
