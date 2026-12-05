// @ts-check
// Output order must not depend on the language setting of the machine that builds or serves.
// `String.prototype.localeCompare` without a locale uses that machine's default locale (an
// Estonian machine sorts `/zebra` before `/t`), so shipped code compares through
// `compareEnglish` in `src/base/shared/compare.js`, which pins the collation.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PACKAGE_ROOT } from '../setup/paths.js';

/** Production JavaScript under `src/` that Git tracks or would track. */
function productionSources() {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'src'], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js') && existsSync(join(PACKAGE_ROOT, file)));
}

describe('sort locale', () => {
  test('no production file calls localeCompare', () => {
    const files = productionSources();
    expect(files.length).toBeGreaterThan(0);
    const hits = [];
    for (const file of files) {
      const lines = readFileSync(join(PACKAGE_ROOT, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (line.includes('.localeCompare(')) hits.push(`${file}:${index + 1}`);
      });
    }
    expect(hits, 'localeCompare uses the machine locale; use compareEnglish from src/base/shared/compare.js').toEqual([]);
  });
});
