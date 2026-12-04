import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { EVIDENCE_DIR, releaseEvidenceErrors } from './release-evidence.mjs';

const passed = `# Astro-AEO 1.2.0 semantic validation evidence

| Field | Value |
| --- | --- |
| Release | \`1.2.0\` |
| Overall status | **Passed** |

- [x] The final commit is recorded.
- [X] External validation is complete.
`;

describe('release semantic validation evidence', () => {
  test('accepts a matching passed record with complete sign-off', () => {
    expect(releaseEvidenceErrors(passed, '1.2.0')).toEqual([]);
  });

  test('rejects pending values and incomplete sign-off', () => {
    const pending = passed.replace('**Passed**', '**Pending: required before the tag**').replace('External validation is complete.', 'External validation: Pending.').replace('- [X]', '- [ ]');
    expect(releaseEvidenceErrors(pending, '1.2.0')).toEqual(expect.arrayContaining([expect.stringContaining('not Passed'), expect.stringContaining('Pending'), expect.stringContaining('incomplete')]));
  });

  test('rejects a record for a different package version', () => {
    expect(releaseEvidenceErrors(passed, '1.2.1')).toEqual(expect.arrayContaining([expect.stringContaining('heading'), expect.stringContaining('release')]));
  });
});

describe('the release evidence folder', () => {
  // The folder the metadata check reads and the compatibility report writes: a published
  // release's signed-off record must be found there and still pass.
  test('holds the passed record of the 2.0.1 release', () => {
    expect(releaseEvidenceErrors(readFileSync(join(EVIDENCE_DIR, '2.0.1-semantic-validation.md'), 'utf8'), '2.0.1')).toEqual([]);
  });
});
