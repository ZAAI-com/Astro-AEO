// @ts-check
// Which files a set of entry modules reaches, read from the source with a real parser.
// The release smoke uses it to derive what the tarball must contain; an architecture
// test can use it to see what a module imports. Nothing here guesses with a regex:
// comments, strings and template literals never produce a specifier.
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript-floor';

/**
 * Specifiers of one file, by how the file refers to them. Each list keeps source order
 * without duplicates.
 *
 * @typedef {object} FileSpecifiers
 * @property {string[]} static `import ... from`, `import '...'` and `export ... from`.
 * @property {string[]} dynamic `import('...')` with a string literal argument.
 * @property {string[]} typeOnly `import type`, `export type`, and `import('...')` in a type
 *   position, JSDoc included. Not loaded at run time.
 * @property {string[]} url First arguments of `new URL('<literal>', import.meta.url)`, and
 *   literal arguments of a local helper that passes its parameter to such a `new URL`.
 * @property {string[]} urlPattern A computed `new URL(<expression>, import.meta.url)` whose
 *   expression starts with a literal, as a pattern: the leading literal, `*` for the computed
 *   part, then the trailing literal (`'../schema/' + name + '.json'` gives `../schema/*.json`).
 * @property {string[]} urlComputed Source text of a computed `new URL(..., import.meta.url)`
 *   argument with no leading literal that is not a helper parameter: unknowable statically.
 */

/** Extensions whose files are parsed for specifiers; anything else is a leaf. */
const PARSED = /\.(?:[cm]?js|[cm]?ts|astro)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/**
 * Frontmatter of an `.astro` file: the script between the leading `---` fences. The
 * markup below it is not module code.
 *
 * @param {string} text
 */
function astroFrontmatter(text) {
  const match = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return match ? match[1] : '';
}

/**
 * @param {ts.Node} node
 * @returns {string | undefined}
 */
function literalText(node) {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : undefined;
}

/**
 * The literal that a computed string expression starts (`side` 0) or ends (`side` 1) with:
 * the outermost operand of a `+` chain on that side, or the head or tail of a template.
 *
 * @param {ts.Node} node
 * @param {0 | 1} side
 * @returns {string | undefined}
 */
function edgeLiteral(node, side) {
  if (ts.isParenthesizedExpression(node)) return edgeLiteral(node.expression, side);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const operand = side === 0 ? node.left : node.right;
    return literalText(operand) ?? edgeLiteral(operand, side);
  }
  if (ts.isTemplateExpression(node)) {
    return side === 0
      ? node.head.text
      : node.templateSpans[node.templateSpans.length - 1].literal.text;
  }
  return undefined;
}

/**
 * Whether `node` is `import.meta.url`.
 *
 * @param {ts.Node | undefined} node
 */
function isImportMetaUrl(node) {
  return (
    node !== undefined &&
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'url' &&
    ts.isMetaProperty(node.expression) &&
    node.expression.keywordToken === ts.SyntaxKind.ImportKeyword
  );
}

/**
 * Name of the function whose parameter `identifier` is, if any: `const local = (path) =>
 * ...` or `function local(path) {...}`.
 *
 * @param {ts.Identifier} identifier
 * @returns {string | undefined}
 */
function helperName(identifier) {
  for (let node = identifier.parent; node; node = node.parent) {
    if (!ts.isFunctionLike(node)) continue;
    const isParameter = node.parameters.some(
      (parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === identifier.text,
    );
    if (!isParameter) return undefined;
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name)
      return node.name.text;
    const holder = node.parent;
    if (holder && ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name))
      return holder.name.text;
    return undefined;
  }
  return undefined;
}

/**
 * Specifiers of a source text. `fileName` selects the dialect: `.astro` parses only its
 * frontmatter, `.ts`/`.d.ts` parse as TypeScript, anything else as JavaScript.
 *
 * @param {string} fileName
 * @param {string} text
 * @returns {FileSpecifiers}
 */
export function sourceSpecifiers(fileName, text) {
  const astro = fileName.endsWith('.astro');
  const typescript = astro || /\.[cm]?ts$/.test(fileName);
  const source = ts.createSourceFile(
    astro ? `${fileName}.ts` : fileName,
    astro ? astroFrontmatter(text) : text,
    ts.ScriptTarget.Latest,
    true,
    typescript ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );
  /** @type {FileSpecifiers} */
  const found = { static: [], dynamic: [], typeOnly: [], url: [], urlPattern: [], urlComputed: [] };
  /** @type {Set<string>} */
  const helpers = new Set();
  /** @type {Array<[string, string]>} */
  const literalCalls = [];

  /** @param {ts.Node} node */
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier && literalText(node.moduleSpecifier);
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.isTypeOnly
        : node.isTypeOnly;
      if (specifier !== undefined) (typeOnly ? found.typeOnly : found.static).push(specifier);
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      if (ts.isLiteralTypeNode(argument)) {
        const specifier = literalText(argument.literal);
        if (specifier !== undefined) found.typeOnly.push(specifier);
      }
    } else if (ts.isCallExpression(node)) {
      const first = node.arguments[0];
      const specifier = first && literalText(first);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (specifier !== undefined) found.dynamic.push(specifier);
      } else if (specifier !== undefined && ts.isIdentifier(node.expression)) {
        literalCalls.push([node.expression.text, specifier]);
      }
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'URL'
    ) {
      const [first, base] = node.arguments ?? [];
      if (first && isImportMetaUrl(base)) {
        const literal = literalText(first);
        const prefix = literal === undefined ? edgeLiteral(first, 0) : undefined;
        const helper = ts.isIdentifier(first) ? helperName(first) : undefined;
        if (literal !== undefined) found.url.push(literal);
        else if (prefix !== undefined)
          found.urlPattern.push(`${prefix}*${edgeLiteral(first, 1) ?? ''}`);
        else if (helper !== undefined) helpers.add(helper);
        else found.urlComputed.push(first.getText(source));
      }
    }
    // JSDoc is not a child of the node it documents; its `import('...')` types are
    // type references, which the ImportTypeNode branch above records as such.
    for (const doc of /** @type {{ jsDoc?: ts.Node[] }} */ (node).jsDoc ?? []) visit(doc);
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const [callee, specifier] of literalCalls)
    if (helpers.has(callee)) found.url.push(specifier);

  return /** @type {FileSpecifiers} */ (
    Object.fromEntries(Object.entries(found).map(([kind, list]) => [kind, [...new Set(list)]]))
  );
}

/**
 * Specifiers of one file on disk. See `sourceSpecifiers`.
 *
 * @param {string} file Absolute path.
 * @returns {FileSpecifiers}
 */
export function importSpecifiers(file) {
  return sourceSpecifiers(file, readFileSync(file, 'utf8'));
}

/**
 * Whether a module specifier is relative (`./`, `../`). Bare names, `node:`, `virtual:`
 * and absolute specifiers are not.
 *
 * @param {string} specifier
 */
export function isRelativeSpecifier(specifier) {
  return specifier.startsWith('./') || specifier.startsWith('../');
}

/**
 * Whether a `new URL(..., import.meta.url)` input is relative to the module: no scheme,
 * not root-absolute, not protocol-relative.
 *
 * @param {string} input
 */
function isRelativeUrl(input) {
  return !/^[a-z][a-z\d+.-]*:/i.test(input) && !input.startsWith('/');
}

/**
 * @param {string} path
 * @returns {'file' | 'directory' | undefined}
 */
function kindOf(path) {
  try {
    const stats = statSync(path);
    return stats.isFile() ? 'file' : stats.isDirectory() ? 'directory' : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @typedef {object} Reach How the closure first reached a file.
 * @property {string} entry The entry file it descends from.
 * @property {string | null} from The file that names it; `null` for an entry.
 * @property {keyof FileSpecifiers | null} kind
 * @property {string | null} specifier As written in `from`.
 */

/**
 * @typedef {object} Closure
 * @property {Map<string, Reach>} files Every reached file, entries included, in visit order.
 * @property {Array<Reach & { from: string, specifier: string }>} unresolved Relative
 *   references that name no file on disk (a missing file or a directory).
 * @property {Array<Reach & { from: string, specifier: string, directory: string, name: RegExp }>} patterns
 *   Computed URL references with a leading literal (`urlPattern`): the directory its
 *   leading literal names, and a pattern for any path below it that the reference can read.
 * @property {Array<Reach & { from: string, specifier: string }>} computed Computed URL
 *   references with no leading literal (`urlComputed`); `specifier` is the expression.
 */

/**
 * Follows relative references from `entries` on disk, exactly as written: the repository
 * always writes the extension and never imports a directory. A declaration file (`.d.ts`)
 * resolves `./x.js` to `./x.d.ts` when that exists, like TypeScript, and follows its type
 * imports. Bare specifiers are never followed. Only parseable sources are read; any other
 * reached file (JSON, Markdown) is a leaf.
 *
 * @param {Iterable<string>} entries Absolute paths.
 * @param {{ follow?: ReadonlyArray<'static' | 'dynamic' | 'typeOnly' | 'url'> }} [options]
 *   Kinds followed from a non-declaration file. Default: what runs, `static`, `dynamic`
 *   and `url`. Declaration files always follow `static`, `dynamic` and `typeOnly`.
 * @returns {Closure}
 */
export function relativeImportClosure(entries, options = {}) {
  const follow = options.follow ?? ['static', 'dynamic', 'url'];
  /** @type {Closure} */
  const closure = { files: new Map(), unresolved: [], patterns: [], computed: [] };
  /** @type {string[]} */
  const queue = [];
  for (const entry of entries) {
    if (closure.files.has(entry)) continue;
    closure.files.set(entry, { entry, from: null, kind: null, specifier: null });
    if (kindOf(entry) === 'file') queue.push(entry);
    else closure.unresolved.push({ entry, from: entry, kind: null, specifier: entry });
  }
  for (let index = 0; index < queue.length; index += 1) {
    const from = queue[index];
    if (!PARSED.test(from)) continue;
    const { entry } = /** @type {Reach} */ (closure.files.get(from));
    const declaration = DECLARATION.test(from);
    const specifiers = importSpecifiers(from);
    const kinds = declaration ? /** @type {const} */ (['static', 'dynamic', 'typeOnly']) : follow;
    for (const kind of kinds) {
      for (const specifier of specifiers[kind]) {
        const relative = kind === 'url' ? isRelativeUrl(specifier) : isRelativeSpecifier(specifier);
        if (!relative) continue;
        const reach = { entry, from, kind, specifier };
        let target = fileURLToPath(new URL(specifier, pathToFileURL(from)));
        if (declaration) {
          const typed = target.replace(/\.([cm]?)js$/, '.d.$1ts');
          if (typed !== target && kindOf(typed) === 'file') target = typed;
        }
        if (kindOf(target) !== 'file') closure.unresolved.push(reach);
        else if (!closure.files.has(target)) {
          closure.files.set(target, reach);
          queue.push(target);
        }
      }
    }
    if (declaration) continue;
    for (const specifier of specifiers.urlPattern) {
      if (!isRelativeUrl(specifier)) continue;
      const cut = specifier.lastIndexOf('/', specifier.indexOf('*')) + 1;
      const directory = fileURLToPath(
        new URL(specifier.slice(0, cut) || './', pathToFileURL(from)),
      );
      const escaped = specifier.slice(cut).replace(/[.+?^${}()|[\]\\]/g, '\\$&');
      const name = new RegExp(`^${escaped.replace('*', '.*')}$`);
      closure.patterns.push({ entry, from, kind: 'urlPattern', specifier, directory, name });
    }
    for (const specifier of specifiers.urlComputed) {
      closure.computed.push({ entry, from, kind: 'urlComputed', specifier });
    }
  }
  return closure;
}
