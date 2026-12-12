import { beforeAll, describe, expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT, fixture } from '../../../../testing/paths.js';
import { verifyDroppedAdditionalTypes, verifySchemaComponents } from '../../../../testing/contracts/schema-components.js';

const FIXTURE = fixture('sites', 'schema-tools', 'static');

let html;
let output;
beforeAll(() => {
  const build = spawnSync(process.execPath, [ASTRO_BIN, 'build', '--root', FIXTURE], { cwd: PACKAGE_ROOT, encoding: 'utf8' });
  output = build.stdout + build.stderr;
  expect(build.status, output).toBe(0);
  html = readFileSync(join(FIXTURE, 'dist/index.html'), 'utf8');
});
describe('schema component static rendering', () => {
  test('renders typed entities safely without mutating input', () => verifySchemaComponents(html));
  test('ProfilePageJsonLd and ItemListJsonLd drop an additionalTypes they do not take', () => verifyDroppedAdditionalTypes(readFileSync(join(FIXTURE, 'dist/dropped-types/index.html'), 'utf8')));
  test('Google checks explain unsupported profiles without suppressing output', () => {
    expect(output).toContain('info: TechArticle: no Google profile is implemented by this checker');
    expect(output).toContain('info: FAQPage: no Google profile is implemented by this checker');
    expect(html).toContain('Technical');
    expect(html).toContain('FAQPage');
  });
  test('Google checks cover every type an entity with additionalTypes carries', () => {
    expect(output).toContain('warning: Product: review or aggregateRating or offers needs at least one supported entity');
    expect(output).toContain('warning: SoftwareApplication: offers.price is missing');
    expect(output).not.toContain('SoftwareApplication, Product: no Google profile');
    expect(output).toContain('info: NewsArticle: datePublished is missing');
  });
});
