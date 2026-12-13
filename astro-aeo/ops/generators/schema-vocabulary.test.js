// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VOCABULARY_MODULE, extractVocabulary, readSchemaDts, renderSchemaVocabulary } from './schema-vocabulary.mjs';
import { PACKAGE_ROOT } from '../../testing/paths.js';

describe('schema vocabulary table', () => {
  it('matches what the generator renders from the installed schema-dts', () => {
    // Stale after a schema-dts upgrade: run `node ops/generators/generate-schema-vocabulary.mjs`.
    expect(readFileSync(join(PACKAGE_ROOT, VOCABULARY_MODULE), 'utf8')).toBe(renderSchemaVocabulary());
  });

  it('reads own, inherited, multiple-parent and property-less types', () => {
    const types = extractVocabulary(readSchemaDts().declarations);
    expect(types.get('Thing')?.parents).toEqual([]);
    expect(types.get('LocalBusiness')?.parents).toEqual(['Organization', 'Place']);
    expect(types.get('FAQPage')).toEqual({ parents: ['WebPage'], properties: [] });
    // DentistBase extends LocalBusinessBase twice (MedicalBusiness has no own Base).
    expect(types.get('Dentist')).toEqual({ parents: ['LocalBusiness', 'MedicalOrganization'], properties: [] });
    expect(types.get('Brand')?.parents).toEqual(['Thing']);
    expect(types.get('Product')?.properties).toContain('brand');
    expect(types.get('EmployeeRole')).toEqual({ parents: ['OrganizationRole'], properties: ['baseSalary', 'salaryCurrency'] });
    expect([...types.keys()].some((type) => type.includes(':'))).toBe(false);
  });

  it('parses a minimal declaration file the way it parses schema-dts', () => {
    const declarations = [
      'interface ThingBase extends Partial<IdReference> { "name"?: string; "@id"?: string; }',
      'export interface ThingLeaf extends ThingBase { "@type": "Thing"; }',
      'interface ForeignBase extends Partial<IdReference> {}',
      'export interface ForeignLeaf extends ForeignBase { "@type": "https://example.org/Foreign"; }',
      'interface PlaceBase extends ThingBase { "geo"?: string; }',
      'export interface PlaceLeaf extends PlaceBase { "@type": "Place"; }',
      'interface ShopBase extends PlaceBase, ThingBase, ForeignBase { "priceRange"?: string; }',
      'export interface ShopLeaf extends ShopBase { "@type": "Shop"; }',
      'export interface KioskLeaf extends ShopBase { "@type": "Kiosk"; }',
      'interface RoleBase extends ThingBase { "roleName"?: string; }',
      'export type RoleLeaf<T, P extends string> = Omit<RoleBase, P> & { "@type": "Role"; } & { [key in P]: T; };',
    ].join('\n');
    expect(Object.fromEntries(extractVocabulary(declarations))).toEqual({
      Kiosk: { parents: ['Shop'], properties: [] },
      Place: { parents: ['Thing'], properties: ['geo'] },
      Role: { parents: ['Thing'], properties: ['roleName'] },
      Shop: { parents: ['Place', 'Thing'], properties: ['priceRange'] },
      Thing: { parents: [], properties: ['name'] },
    });
  });
});
