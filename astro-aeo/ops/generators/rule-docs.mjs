import { AUDIT_CATEGORIES, listRules } from '../../src/commands/audit/rules.js';

/**
 * Optional prose under a rule's heading, one paragraph per entry. A rule without
 * an entry shows only its severity line.
 * @type {Readonly<Record<string, string>>}
 */
const DESCRIPTIONS = Object.freeze({
  'audit-loopback-site-allowed':
    'Only with `astro-aeo audit --allow-loopback`, and only when the audited site origin is a loopback origin: `http:` or `https:` on any port, with the host `localhost`, a name ending in `.localhost`, an IPv4 address starting with `127.` (also IPv4-mapped, as `[::ffff:127.0.0.1]`), `[::1]`, or the unspecified `0.0.0.0` or `[::]` (for example `http://localhost:4322`), which marks a development build. The page scan then leaves out each finding of `schema.invalid-validation-url`, `schema.unsafe-url`, `schema.invalid-id`, `schema.invalid-reference` and `schema.relative-url-base-missing` whose only defect is that origin, and this one note reports how many it replaced. A loopback URL on another origin, and a value with any other defect (credentials, an unsafe scheme), still raises its error. Findings read from the build diagnostics manifest are never replaced: they carry no URL to check. Score neutral.',
  'corpus-manifest-no-eligible-pages':
    'With `corpus.manifest` on, the build wrote no `/llms/manifest.json` (or no archive manifest such as `/v1/llms/manifest.json`) because no page in its scope is eligible for the corpus: every page is `noindex`, opted out with `no-llms` or `no-llms-full`, or excluded from the corpus, as on a staging site. It is also raised when a `rag:record` hook drops every record of a RAG file the host manifest needs as a canonical artifact; the archive manifests of versions are cut from the host manifest and are left out with it. One finding lists every manifest left out, across versions. A request for the path answers `404`. Eligibility depends on the page alone: when indexable pages exist but no enabled corpus family produces a canonical artifact for them (Markdown companions off with only `llms.txt` on, for example), the build raises `corpus-manifest-canonical-missing` instead.',
  'schema.property-outside-domain':
    "A property on a schema.org node whose types do not define it, either themselves or through a parent type: `brand` on a `SoftwareApplication`, for example. The message names the property, the node's types and up to five types that declare the property. The audit reads every JSON-LD script of a built page, the managed graph included, and checks each node with an `@type` at any depth when the `@context` in force makes schema.org the vocabulary: `https://schema.org` or `http://schema.org`, with or without a trailing slash, as the context, as `@vocab` or as an entry of a context array. As in JSON-LD, a nested `@context` extends the one in force (its terms and any `@vocab` it sets apply below it) and `null` resets it; any other remote context, or an `@import`, takes what it covers out of the check, since the audit cannot see the terms it defines. It skips a node with a type the vocabulary does not know, keys that start with `@` or contain `:`, terms a context in force defines, the property a Role node qualifies, and `-input` and `-output` constraints on an Action whose base property the Action or the node holding it defines (`query-input` on a `SearchAction`, `mathExpression-input` on a `SolveMathAction` under a `MathSolver`). With several types, a property one of them defines is fine. The vocabulary is generated from the installed `schema-dts` declarations, so it matches what the typed builders accept, pending schema.org terms included.",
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
