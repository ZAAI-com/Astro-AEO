// @ts-check
import { describe, expect, it } from 'vitest';
import { extractPageFacts } from './facts.js';
import { auditPages } from './site-rules.js';
import { applyContext, definesProperty, isKnownType, propertiesOutsideDomain, typesDeclaring } from './vocabulary.js';

/** @param {unknown[]} scripts */
function findings(scripts) {
  const html = `<html lang="en"><head><title>Example</title><meta name="description" content="Example">${scripts.map((script) => `<script type="application/ld+json">${JSON.stringify(script)}</script>`).join('')}</head><body></body></html>`;
  const page = extractPageFacts(html, { url: '/', file: '/index.html', documentUrl: 'https://example.com/' });
  return auditPages([page], { siteUrl: 'https://example.com/' }).filter((finding) => finding.ruleId === 'schema.property-outside-domain');
}

const app = (/** @type {unknown} */ type, /** @type {Record<string, unknown>} */ extra = {}) => ({ '@context': 'https://schema.org', '@type': type, name: 'Tool', brand: { '@type': 'Brand', name: 'Acme' }, ...extra });

describe('schema.property-outside-domain', () => {
  it('warns on brand on a SoftwareApplication and names the types that declare it', () => {
    const [finding, ...rest] = findings([app('SoftwareApplication')]);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'warning', category: 'structured-data', url: '/', file: '/index.html', evidence: '/brand', locationSource: 'rendered-html' });
    expect(finding.message).toBe('"brand" is not a property of SoftwareApplication; types that declare it include Organization, Person, Product, Service');
    expect(finding.location?.line).toBe(1);
  });

  it('accepts a property that any of several types defines', () => {
    expect(findings([app(['SoftwareApplication', 'Product'])])).toEqual([]);
  });

  it('checks nested nodes at any depth, inside @graph too', () => {
    const graph = { '@context': 'https://schema.org/', '@graph': [{ '@type': 'WebPage', about: { '@type': 'Person', name: 'Ada', author: { '@type': 'Organization', name: 'Org' } } }] };
    expect(findings([graph]).map((finding) => finding.evidence)).toEqual(['/@graph/0/about/author']);
    expect(propertiesOutsideDomain({ '@context': { '@vocab': 'http://schema.org' }, '@type': 'Thing', offers: [{ '@type': 'Offer', price: 1, brand: 'x' }] })).toEqual([
      { property: 'offers', types: ['Thing'], pointer: '/offers', definedBy: ['AggregateOffer', 'CreativeWork', 'EducationalOccupationalProgram', 'Event', 'MenuItem'] },
      { property: 'brand', types: ['Offer'], pointer: '/offers/0/brand', definedBy: ['Organization', 'Person', 'Product', 'Service'] },
    ]);
  });

  it('skips an unknown type, a foreign or missing context, prefixed keys and context terms', () => {
    expect(propertiesOutsideDomain(app(['SoftwareApplication', 'MadeUpType']))).toEqual([]);
    expect(propertiesOutsideDomain(app('SoftwareApplication', { '@context': 'https://example.org/vocab' }))).toEqual([]);
    expect(propertiesOutsideDomain({ '@type': 'SoftwareApplication', brand: 'x' })).toEqual([]);
    expect(propertiesOutsideDomain({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', 'ex:brand': 'x', 'https://example.org/brand': 'y', '@reverse': {} })).toEqual([]);
    expect(propertiesOutsideDomain({ '@context': { '@vocab': 'https://schema.org/', custom: 'https://example.org/custom' }, '@type': 'Thing', custom: 1 })).toEqual([]);
    // An inner context that is not schema.org takes its subtree out of the check.
    expect(propertiesOutsideDomain({ '@context': 'https://schema.org', '@type': 'Thing', subjectOf: { '@context': 'https://example.org/', '@type': 'Thing', brand: 'x' } })).toEqual([]);
  });

  it('inherits through every parent of a multiple-parent type', () => {
    // LocalBusiness is a Place (geo) and an Organization (founder).
    expect(propertiesOutsideDomain({ '@context': 'https://schema.org', '@type': 'LocalBusiness', geo: { '@type': 'GeoCoordinates', latitude: 1, longitude: 2 }, founder: { '@type': 'Person', name: 'Ada' }, priceRange: '$$' })).toEqual([]);
    expect(definesProperty(['LocalBusiness'], 'geo')).toBe(true);
    expect(definesProperty(['LocalBusiness'], 'founder')).toBe(true);
    expect(definesProperty(['FAQPage'], 'mainEntity')).toBe(true);
  });

  it('allows the property a Role qualifies and Action input and output constraints', () => {
    const role = { '@context': 'https://schema.org', '@type': 'SportsTeam', member: { '@type': 'OrganizationRole', member: { '@type': 'Person', name: 'Ada' }, startDate: '2020' } };
    expect(propertiesOutsideDomain(role)).toEqual([]);
    const search = { '@context': 'https://schema.org', '@type': 'WebSite', potentialAction: { '@type': 'SearchAction', target: 'https://example.com/?q={q}', 'query-input': 'required name=q' } };
    expect(propertiesOutsideDomain(search)).toEqual([]);
    expect(propertiesOutsideDomain({ ...search, potentialAction: { '@type': 'SearchAction', 'brand-input': 'x' } }).map((item) => item.property)).toEqual(['brand-input']);
  });

  it('allows a constraint on the property of the node holding the Action, as in Google math solver markup', () => {
    const action = (/** @type {Record<string, unknown>} */ extra) => ({ '@type': 'SolveMathAction', target: 'https://example.com/solve?q={math_expression_string}', eduQuestionType: 'Polynomial Equation', ...extra });
    const solver = (/** @type {unknown} */ type, /** @type {Record<string, unknown>} */ extra) => ({ '@context': 'https://schema.org', '@type': type, name: 'Solver', potentialAction: [action(extra)] });
    expect(findings([solver(['MathSolver', 'LearningResource'], { 'mathExpression-input': 'required name=math_expression_string' })])).toEqual([]);
    // Neither the Action nor its holder defines brand.
    expect(propertiesOutsideDomain(solver('MathSolver', { 'brand-input': 'x' })).map((item) => item.pointer)).toEqual(['/potentialAction/0/brand-input']);
    // A holder that is not checked (a type the vocabulary does not know) lends nothing.
    expect(propertiesOutsideDomain(solver(['MathSolver', 'MadeUpType'], { 'mathExpression-input': 'x' })).map((item) => item.property)).toEqual(['mathExpression-input']);
    // Only the direct holder counts, not a node further up.
    const nested = { '@context': 'https://schema.org', '@type': 'MathSolver', name: 'Solver', subjectOf: { '@type': 'WebPage', potentialAction: action({ 'mathExpression-input': 'x' }) } };
    expect(propertiesOutsideDomain(nested).map((item) => item.pointer)).toEqual(['/subjectOf/potentialAction/mathExpression-input']);
  });

  it('stops at a nesting depth instead of exhausting the stack', () => {
    const deep = JSON.parse(`{"@context":"https://schema.org","@type":"Thing","subjectOf":${'{"@type":"Thing","subjectOf":'.repeat(3000)}{"@type":"Thing","brand":1}${'}'.repeat(3000)}}`);
    expect(propertiesOutsideDomain(deep)).toEqual([]);
    const shallow = { '@context': 'https://schema.org', '@type': 'Thing', subjectOf: { '@type': 'Thing', brand: 1 } };
    expect(propertiesOutsideDomain(shallow).map((item) => item.pointer)).toEqual(['/subjectOf/brand']);
  });

  it('reads the context forms the rule accepts', () => {
    const none = applyContext(undefined, null);
    for (const context of ['https://schema.org', 'https://schema.org/', 'http://schema.org', 'http://schema.org/', { '@vocab': 'https://schema.org/' }, ['https://schema.org'], ['https://schema.org', { '@language': 'en' }]]) expect(applyContext(none, context)?.schema).toBe(true);
    for (const context of [{ '@vocab': 'https://example.org/' }, ['https://schema.org', { '@vocab': null }], { '@language': 'en' }]) expect(applyContext(none, context)?.schema).toBe(false);
    // A remote context it cannot read, or an import, hides its terms: unknown until a null resets it.
    for (const context of ['https://schema.org/Thing', 'https://www.schema.org', 'https://example.org/context.jsonld', ['https://schema.org', 'https://example.org/context.jsonld'], [['https://schema.org']], { '@import': 'https://example.org/context.jsonld', '@vocab': 'https://schema.org/' }, 1])
      expect(applyContext(none, context)).toBeUndefined();
    expect(applyContext(undefined, 'https://schema.org')).toBeUndefined();
    expect(applyContext(undefined, [null, 'https://schema.org'])?.schema).toBe(true);
  });

  it('reads an array @context, as JSON-LD allows', () => {
    expect(findings([app('SoftwareApplication', { '@context': ['https://schema.org', { '@language': 'en' }] })]).map((finding) => finding.evidence)).toEqual(['/brand']);
    // Terms any entry defines keep their own meaning, whatever the order.
    for (const context of [
      [{ custom: 'https://example.org/custom' }, 'https://schema.org'],
      ['https://schema.org', { custom: 'https://example.org/custom' }],
    ]) {
      expect(propertiesOutsideDomain({ '@context': context, '@type': 'Thing', custom: 1, brand: 'x' }).map((item) => item.property)).toEqual(['brand']);
    }
  });

  it('keeps the outer context in force under a nested @context, as JSON-LD does', () => {
    const outer = { '@vocab': 'https://schema.org/', custom: 'https://example.org/custom' };
    const nested = (/** @type {unknown} */ context) => ({ '@context': outer, '@type': 'Thing', subjectOf: { '@context': context, '@type': 'CreativeWork', custom: 1, brand: 'x' } });
    // The outer term stays defined, and schema.org stays the vocabulary, under each of these.
    for (const context of ['https://schema.org', { '@vocab': 'https://schema.org/' }, { '@language': 'en' }, [{ other: 'https://example.org/other' }]]) {
      expect(propertiesOutsideDomain(nested(context)).map((item) => item.pointer)).toEqual(['/subjectOf/brand']);
    }
    // A nested context can also take its subtree out: null resets, and @vocab can move or clear.
    for (const context of [null, { '@vocab': null }, { '@vocab': 'https://example.org/' }, 'https://example.org/context.jsonld']) expect(propertiesOutsideDomain(nested(context))).toEqual([]);
    // A term defined as null is dropped by JSON-LD, so it is not a schema.org property either.
    expect(propertiesOutsideDomain(nested({ brand: null }))).toEqual([]);
    // A context in force without schema.org lends its terms to a nested one that adds it.
    const late = { '@context': { custom: 'https://example.org/custom' }, '@type': 'Thing', brand: 'x', subjectOf: { '@context': 'https://schema.org', '@type': 'CreativeWork', custom: 1, brand: 'x' } };
    expect(propertiesOutsideDomain(late).map((item) => item.pointer)).toEqual(['/subjectOf/brand']);
  });

  it('extends a context without copying the terms it already holds', () => {
    // Hostile markup can nest many small contexts under a large one: each links to the outer one.
    const outer = applyContext(applyContext(undefined, null), ['https://schema.org', Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`term${index}`, `https://example.org/${index}`]))]);
    const inner = applyContext(outer, [{ local: 'https://example.org/local' }, { second: 'https://example.org/second' }]);
    expect(inner?.outer).toBe(outer);
    expect([...(inner?.terms ?? [])]).toEqual(['local', 'second']);
    expect(propertiesOutsideDomain({ '@context': ['https://schema.org', { term1: 'https://example.org/1' }], '@type': 'Thing', subjectOf: { '@context': { local: 'https://example.org/local' }, '@type': 'Thing', term1: 1, local: 1 } })).toEqual([]);
  });

  it('knows schema.org types only, with sorted declaring types', () => {
    expect(isKnownType('Thing')).toBe(true);
    expect(isKnownType('3DModel')).toBe(true);
    expect(isKnownType('https://www.omg.org/spec/Commons/Classifiers/Classifier')).toBe(false);
    expect(isKnownType('Text')).toBe(false);
    const brand = typesDeclaring('brand');
    expect(brand).toEqual([...brand].sort());
  });
});
