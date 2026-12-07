import { AUDIT_CATEGORIES, listRules } from '../../src/commands/audit/rules.js';

/**
 * Optional prose under a rule's heading, one paragraph per entry. A rule without
 * an entry shows only its severity line.
 * @type {Readonly<Record<string, string>>}
 */
const DESCRIPTIONS = Object.freeze({
  'audit-loopback-site-allowed':
    'Only with `astro-aeo audit --allow-loopback`, and only when the audited site origin is a loopback origin (`http://localhost:4322`, `http://127.0.0.1:4321`): a development build. The page scan then leaves out each finding of `schema.invalid-validation-url`, `schema.unsafe-url`, `schema.invalid-id`, `schema.invalid-reference` and `schema.relative-url-base-missing` whose only defect is that origin, and this one note reports how many it replaced. A loopback URL on another origin, and a value with any other defect (credentials, an unsafe scheme), still raises its error. Findings read from the build diagnostics manifest are never replaced: they carry no URL to check. Score neutral.',
});

/** Render `docs/rules.md`, the page every finding's `helpUrl` points into. */
export function renderRuleDocs() {
  const lines = [
    '# Astro-AEO rules',
    '',
    'Generated from `astro-aeo/src/commands/audit/rules.js` by `node astro-aeo/ops/generators/generate-rule-docs.mjs`. Do not edit by hand.',
    '',
    'A rule ID is the `code` of a build diagnostic or validator finding, and the `ruleId` of an audit',
    'finding. The severity shown is the usual one: a few rules are configurable, and a finding always',
    'reports the severity it was actually raised with.',
    '',
  ];
  for (const category of AUDIT_CATEGORIES) {
    const rules = listRules()
      .filter((rule) => rule.category === category)
      .sort((left, right) => (left.ruleId < right.ruleId ? -1 : 1));
    if (rules.length === 0) continue;
    lines.push(`## Category: ${category}`, '');
    for (const rule of rules) {
      lines.push(`### ${rule.ruleId}`, '', `Severity: ${rule.severity}. Raised by: ${rule.applicability.join(', ')}.`, '');
      if (DESCRIPTIONS[rule.ruleId]) lines.push(DESCRIPTIONS[rule.ruleId], '');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
