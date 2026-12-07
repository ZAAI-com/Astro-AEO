// @ts-check
// Renders `src/commands/audit/schema-vocabulary.js`, the schema.org type and property table behind
// the audit rule `schema.property-outside-domain`, from the installed `schema-dts` declarations.
// The audit and the typed builders read the same vocabulary, so they agree by construction.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ts from 'typescript-floor';
import { PACKAGE_ROOT } from '../lib/paths.mjs';

export const VOCABULARY_MODULE = 'src/commands/audit/schema-vocabulary.js';

// `formatter.lineWidth` and `indentWidth` in kit/config/biome.base.jsonc: the module is written
// exactly as Biome formats it, so `pnpm run check` and the freshness test agree.
const BIOME_LINE_WIDTH = 300;
const BIOME_INDENT_WIDTH = 2;

const require = createRequire(join(PACKAGE_ROOT, 'package.json'));

/** The installed `schema-dts`: its version and the text of its declarations. */
export function readSchemaDts() {
  const manifest = require.resolve('schema-dts/package.json');
  const { version } = JSON.parse(readFileSync(manifest, 'utf8'));
  const declarations = readFileSync(join(manifest, '..', 'dist', 'schema.d.ts'), 'utf8');
  return { version: String(version), declarations };
}

/**
 * Every schema.org type with its direct parent types and its own properties.
 *
 * `schema-dts` declares `interface XBase extends PBase, QBase { "prop"?: ... }` for a type with
 * own properties, `XLeaf extends XBase { "@type": "X" }` (or a `type XLeaf = Omit<XBase, ...> & {
 * "@type": "X" }` for the Role types) for every type, and lets a type without own properties
 * point its Leaf at its parent's Base (`FAQPageLeaf extends WebPageBase`). Bases from other
 * vocabularies (`www_omg_org_...Base`) declare no properties and are dropped.
 *
 * @param {string} declarations the text of `schema-dts/dist/schema.d.ts`
 * @returns {Map<string, { parents: string[]; properties: string[] }>}
 */
export function extractVocabulary(declarations) {
  const source = ts.createSourceFile('schema.d.ts', declarations, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  /** @type {Map<string, { parents: string[]; properties: string[] }>} */
  const bases = new Map();
  /** @type {{ name: string; type: string; base: string }[]} */
  const leaves = [];
  for (const statement of source.statements) {
    if (ts.isInterfaceDeclaration(statement) && statement.name.text.endsWith('Base')) {
      const parents = (statement.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => type.expression.getText(source))).filter((name) => name.endsWith('Base'));
      const properties = statement.members.flatMap((member) => (ts.isPropertySignature(member) ? [propertyName(member.name)] : [])).filter((name) => name !== undefined && !name.startsWith('@'));
      bases.set(statement.name.text, { parents, properties: /** @type {string[]} */ (properties) });
    } else if (ts.isInterfaceDeclaration(statement) && statement.name.text.endsWith('Leaf')) {
      const base = (statement.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => type.expression.getText(source))).filter((name) => name.endsWith('Base'));
      if (base.length !== 1) throw new Error(`schema-vocabulary: ${statement.name.text} extends ${base.length} bases`);
      leaves.push({ name: statement.name.text.slice(0, -'Leaf'.length), type: typeLiteral(statement.members, statement.name.text), base: base[0] });
    } else if (ts.isTypeAliasDeclaration(statement) && statement.name.text.endsWith('Leaf')) {
      const parts = ts.isIntersectionTypeNode(statement.type) ? statement.type.types : [statement.type];
      /** @type {string[]} */
      const base = [];
      let type;
      for (const part of parts) {
        if (ts.isTypeReferenceNode(part)) {
          const name = part.typeName.getText(source);
          const inner = name === 'Omit' && part.typeArguments?.[0] && ts.isTypeReferenceNode(part.typeArguments[0]) ? part.typeArguments[0].typeName.getText(source) : name;
          if (inner.endsWith('Base')) base.push(inner);
        } else if (ts.isTypeLiteralNode(part) && part.members.some((member) => ts.isPropertySignature(member) && propertyName(member.name) === '@type')) {
          type = typeLiteral(part.members, statement.name.text);
        }
      }
      if (base.length !== 1 || type === undefined) throw new Error(`schema-vocabulary: cannot read ${statement.name.text}`);
      leaves.push({ name: statement.name.text.slice(0, -'Leaf'.length), type, base: base[0] });
    }
  }

  // A Base belongs to the Leaf of the same name; its owner's `@type` names it in the table.
  /** @type {Map<string, string>} */
  const owners = new Map();
  for (const leaf of leaves) if (leaf.base === `${leaf.name}Base`) owners.set(leaf.base, leaf.type);
  const foreign = (/** @type {string} */ type) => type.includes(':');
  for (const [name, base] of bases) {
    const owner = owners.get(name);
    if (owner === undefined) throw new Error(`schema-vocabulary: ${name} has no Leaf`);
    if (foreign(owner) && base.properties.length > 0) throw new Error(`schema-vocabulary: ${name} is outside schema.org but declares properties`);
  }
  // Two parents without own properties can share one Base (`Dentist` reaches `LocalBusinessBase`
  // through `MedicalBusiness` and `LocalBusiness`), so the list is deduplicated.
  const schemaParents = (/** @type {string[]} */ names) => [...new Set(names.map((name) => /** @type {string} */ (owners.get(name))).filter((type) => !foreign(type)))].sort(compare);

  /** @type {Map<string, { parents: string[]; properties: string[] }>} */
  const types = new Map();
  for (const leaf of [...leaves].sort((left, right) => compare(left.type, right.type))) {
    if (foreign(leaf.type)) continue;
    if (types.has(leaf.type)) throw new Error(`schema-vocabulary: ${leaf.type} is declared twice`);
    const base = /** @type {{ parents: string[]; properties: string[] }} */ (bases.get(leaf.base));
    if (!base) throw new Error(`schema-vocabulary: ${leaf.name}Leaf extends the unknown ${leaf.base}`);
    const own = leaf.base === `${leaf.name}Base`;
    types.set(leaf.type, own ? { parents: schemaParents(base.parents), properties: [...new Set(base.properties)].sort(compare) } : { parents: schemaParents([leaf.base]), properties: [] });
  }
  for (const [type, entry] of types) for (const parent of entry.parents) if (!types.has(parent)) throw new Error(`schema-vocabulary: ${type} has the unknown parent ${parent}`);
  return types;
}

/**
 * The module text: one line per type, `Type: 'Parent Parent|property property'`.
 * @param {{ version: string; declarations: string }} [input]
 */
export function renderSchemaVocabulary(input = readSchemaDts()) {
  const types = extractVocabulary(input.declarations);
  const lines = [
    '// @ts-check',
    `// Generated by ops/generators/generate-schema-vocabulary.mjs from schema-dts ${input.version}. Do not edit by hand:`,
    '// run `node ops/generators/generate-schema-vocabulary.mjs` in astro-aeo/ after upgrading schema-dts.',
    '',
    `export const SCHEMA_DTS_VERSION = '${input.version}';`,
    '',
    '/**',
    ' * Every schema.org type `schema-dts` declares: its direct parent types, a `|`, then the',
    ' * properties it declares itself, each list sorted and separated by spaces. Inherited',
    ' * properties come from the parents. Read it through `vocabulary.js`.',
    ' *',
    ' * @type {Readonly<Record<string, string>>}',
    ' */',
    'export const SCHEMA_TYPES = Object.freeze({',
  ];
  for (const [type, entry] of types) {
    const key = /^[A-Za-z_$][\w$]*$/.test(type) ? type : `'${type}'`;
    const value = `'${entry.parents.join(' ')}|${entry.properties.join(' ')}'`;
    // Biome's layout: an entry longer than the line width puts its value on the next line,
    // unless the key is shorter than the indent width plus 3 (Prettier's "short key" rule).
    const line = `  ${key}: ${value},`;
    lines.push(...(line.length > BIOME_LINE_WIDTH && key.length >= BIOME_INDENT_WIDTH + 3 ? [`  ${key}:`, `    ${value},`] : [line]));
  }
  lines.push('});', '');
  return lines.join('\n');
}

/** @param {import('typescript').PropertyName} name */
function propertyName(name) {
  if (ts.isStringLiteral(name) || ts.isIdentifier(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

/** @param {import('typescript').NodeArray<import('typescript').TypeElement>} members @param {string} where */
function typeLiteral(members, where) {
  for (const member of members) {
    if (!ts.isPropertySignature(member) || propertyName(member.name) !== '@type') continue;
    const type = member.type;
    if (type && ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)) return type.literal.text;
  }
  throw new Error(`schema-vocabulary: ${where} has no literal @type`);
}

/** Code-unit order, independent of the locale. @param {string} left @param {string} right */
function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
