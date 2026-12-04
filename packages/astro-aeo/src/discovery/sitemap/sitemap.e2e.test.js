import { beforeAll, describe, expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT, fixture } from '../../../test/setup/paths.js';

const OWNED = fixture('sites', 'sitemap-owned');
const FILTERED = fixture('sites', 'sitemap-filtered');

function build(root) {
  execFileSync('node', [ASTRO_BIN, 'build', '--root', root], {
    cwd: PACKAGE_ROOT,
    stdio: 'ignore',
  });
}

beforeAll(() => {
  build(OWNED);
  build(FILTERED);
});

describe('sitemap build finalization', () => {
  test('preserves an endpoint-owned alias with a user-registered custom sitemap', () => {
    const dist = join(OWNED, 'dist');

    expect(existsSync(join(dist, 'custom-index.xml'))).toBe(true);
    expect(existsSync(join(dist, 'custom-0.xml'))).toBe(true);
    expect(existsSync(join(dist, 'sitemap-index.xml'))).toBe(false);
    expect(readFileSync(join(dist, 'sitemap.xml'), 'utf8')).toBe('<owned-sitemap/>');
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain(
      'Sitemap: https://owned.example.com/custom-index.xml',
    );
  });

  test('does not advertise a sitemap when generation filters out every page', () => {
    const dist = join(FILTERED, 'dist');

    expect(existsSync(join(dist, 'sitemap-index.xml'))).toBe(false);
    expect(existsSync(join(dist, 'sitemap.xml'))).toBe(false);
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).not.toContain('Sitemap:');
  });
});
