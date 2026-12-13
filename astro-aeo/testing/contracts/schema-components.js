import { expect } from 'vitest';
import { checkGoogleSchema } from '../../src/graph/schema/schema-google.js';

export function verifySchemaComponents(html) {
  const bodies = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  const entities = bodies.map((body) => JSON.parse(body));
  expect(entities.map((entity) => entity['@type'])).toEqual([
    'Article',
    'BlogPosting',
    'TechArticle',
    'Product',
    'SoftwareApplication',
    'Review',
    'ItemList',
    'Dataset',
    'ProfilePage',
    'Service',
    'LocalBusiness',
    'FAQPage',
    'HowTo',
    'BreadcrumbList',
    'Organization',
    'WebPage',
    undefined,
    'Article',
    'FAQPage',
    'HowTo',
    ['SoftwareApplication', 'Product'],
    ['SoftwareApplication', 'Product'],
    ['Organization', 'Brand'],
    ['BlogPosting', 'NewsArticle'],
  ]);
  expect(bodies[0]).toBe('{"@context":"https://schema.org","@type":"Article","headline":"Legacy","image":"https://example.com/cover.jpg","mainEntityOfPage":"https://example.com/","author":{"@type":"Person","name":"Ada","url":"https://example.com/ada"}}');
  expect(entities[1]).toMatchObject({ publisher: { '@type': 'Organization', name: 'Publisher' }, author: [{ '@type': 'Organization', name: 'Editors' }, { '@id': '#ada' }], image: ['https://example.com/cover.jpg'], keywords: ['astro', 'schema'], inLanguage: 'de-DE' });
  expect(entities[2].author).toEqual({ '@type': 'Person', name: 'Field Notes' });
  expect(bodies[3]).not.toContain('</script>');
  expect(bodies[3]).toContain('\\u003c');
  expect(bodies[3]).toContain('\\u2028');
  expect(bodies[3]).toContain('\\u2029');
  expect(entities[3].name).toContain('</script>');
  expect(entities[3]).not.toHaveProperty('@id');
  expect(html).toContain('Input unchanged');
  expect(entities[17]).not.toHaveProperty('author');
  // inLanguage is omitted by default and appended only when the prop is set.
  expect(bodies[11]).toBe('{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Why?","acceptedAnswer":{"@type":"Answer","text":"Because."}}]}');
  expect(bodies[12]).toBe('{"@context":"https://schema.org","@type":"HowTo","name":"Publish","step":[{"@type":"HowToStep","position":1,"name":"Build","text":"Run the build."}]}');
  expect(bodies[18]).toBe('{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Warum?","acceptedAnswer":{"@type":"Answer","text":"Darum."}}],"inLanguage":"de-DE"}');
  expect(bodies[19]).toBe('{"@context":"https://schema.org","@type":"HowTo","name":"Veröffentlichen","step":[{"@type":"HowToStep","position":1,"name":"Bauen","text":"Den Build starten."}],"inLanguage":"de-DE"}');
  // additionalTypes writes the component's own type first, then the listed ones in their order.
  expect(bodies[20]).toBe(
    '{"@context":"https://schema.org","name":"Powerbeat","operatingSystem":"iOS","brand":{"@type":"Brand","name":"Powerbeat"},"offers":{"@type":"Offer","price":0,"priceCurrency":"EUR"},"aggregateRating":{"@type":"AggregateRating","ratingValue":4,"ratingCount":3},"@type":["SoftwareApplication","Product"]}',
  );
  expect(bodies[21]).toBe('{"@context":"https://schema.org","name":"Powerbeat Lite","brand":{"@type":"Brand","name":"Powerbeat"},"@type":["SoftwareApplication","Product"]}');
  expect(bodies[22]).toBe('{"@context":"https://schema.org","@type":["Organization","Brand"],"name":"Powerbeat","url":"https://example.com/"}');
  expect(bodies[23]).toBe('{"@context":"https://schema.org","@type":["BlogPosting","NewsArticle"],"headline":"Release notes","mainEntityOfPage":"https://example.com/","author":{"@type":"Person","name":"Ada"}}');
  const findings = checkGoogleSchema(entities, { documentUrl: 'https://example.com/' });
  // The only warnings belong to the two-type entity without offers or ratings, for each of its types.
  expect(findings.filter((finding) => finding.severity === 'warning').map((finding) => [finding.evidence, finding.message.split(':')[0]])).toEqual([
    ['/21', 'SoftwareApplication'],
    ['/21', 'SoftwareApplication'],
    ['/21', 'Product'],
  ]);
  expect(findings).toContainEqual(expect.objectContaining({ ruleId: 'google-schema-recommended', severity: 'info' }));
}

/**
 * The page `dropped-types` of the schema-tools fixtures: `ProfilePageJsonLd` and
 * `ItemListJsonLd` take no `additionalTypes`, so one passed anyway is dropped and each
 * writes its own type alone. Kept off the index page, whose bytes are the input recorded
 * for the external validators.
 * @param {string} html
 */
export function verifyDroppedAdditionalTypes(html) {
  const bodies = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  expect(bodies).toEqual(['{"@context":"https://schema.org","mainEntity":{"@type":"Person","name":"Ada"},"@type":"ProfilePage"}', '{"@context":"https://schema.org","itemListElement":[{"@type":"ListItem","position":1,"name":"First"}],"@type":"ItemList"}']);
}
