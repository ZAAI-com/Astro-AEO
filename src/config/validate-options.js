// @ts-check
// Validators for development dynamic discovery, catalogs, extraction selectors, renderers,
// replacement paths, metadata defaults, schema, validation and plugins.
import { isPlainObject } from '../shared/object-path.js';
import { AeoConfigError } from '../shared/errors.js';
import { parseDocument } from '../shared/html/html-document.js';
import { assertValidExtractionOptions } from '../extract/extractor.js';
import { assertExactPathname } from '../output/artifact-path.js';
import { cloneConfigJson, isModuleReference } from './primitives.js';

/**
 * @param {unknown} value
 * @returns {'startup'|'hot'|false}
 */
export function resolveDevDynamicDiscovery(value) {
  if (value === undefined) return 'startup';
  if (value === 'startup' || value === 'hot' || value === false) return value;
  throw new AeoConfigError(
    'astro-aeo: pages.devDynamicDiscovery must be "startup", "hot", or false.',
  );
}

/** @param {{ module: string; revalidate?: number | false }[] | undefined} catalogs */
export function validateCatalogs(catalogs) {
  if (catalogs === undefined) return;
  if (!Array.isArray(catalogs)) {
    throw new AeoConfigError('astro-aeo: pages.catalogs must be an array of module descriptors.');
  }
  for (let index = 0; index < catalogs.length; index++) {
    if (
      !isPlainObject(catalogs[index]) ||
      typeof catalogs[index].module !== 'string' ||
      !catalogs[index].module.trim()
    ) {
      throw new AeoConfigError(
        `astro-aeo: pages.catalogs[${index}].module must be a non-empty module specifier.`,
      );
    }
    const { revalidate } = catalogs[index];
    if (
      revalidate !== undefined &&
      revalidate !== false &&
      !(typeof revalidate === 'number' && Number.isFinite(revalidate) && revalidate >= 0)
    ) {
      throw new AeoConfigError(
        `astro-aeo: pages.catalogs[${index}].revalidate must be a non-negative number of seconds or false.`,
      );
    }
  }
}

/** @param {import('../index.js').ExtractionOptions | undefined} extraction */
export function validateExtractionSelectors(extraction) {
  if (!extraction) return;
  assertValidExtractionOptions(parseDocument('<html></html>'), 'markdown.extraction', extraction);
}

/**
 * @param {import('../index.js').MarkdownRendererConfig[] | undefined} renderers
 * @returns {import('../index.js').MarkdownRendererConfig[]}
 */
export function validateRenderers(renderers) {
  if (renderers === undefined) return [];
  if (!Array.isArray(renderers)) {
    throw new AeoConfigError('astro-aeo: markdown.renderers must be an array.');
  }
  let mdx = 0;
  return renderers.map((renderer, index) => {
    if (typeof renderer === 'function') return renderer;
    if (!isPlainObject(renderer)) {
      throw new AeoConfigError(
        `astro-aeo: markdown.renderers[${index}] must be a renderer function or module descriptor.`,
      );
    }
    const module = renderer.module;
    if (!isModuleReference(module)) {
      throw new AeoConfigError(
        `astro-aeo: markdown.renderers[${index}].module must be a non-empty string or URL.`,
      );
    }
    const moduleName = module instanceof URL ? module.href : module.trim();
    if (moduleName === 'astro-aeo/mdx' && ++mdx > 1) {
      throw new AeoConfigError(
        'astro-aeo: markdown.renderers may register astro-aeo/mdx only once.',
      );
    }
    return {
      module,
      ...(renderer.options === undefined
        ? {}
        : { options: cloneConfigJson(renderer.options, `markdown.renderers[${index}].options`) }),
    };
  });
}

/**
 * @param {string[] | undefined} paths
 * @returns {string[]}
 */
export function validateReplacementPaths(paths) {
  if (paths === undefined) return [];
  if (!Array.isArray(paths)) {
    throw new AeoConfigError('astro-aeo: artifacts.replace must be an array of exact pathnames.');
  }
  const normalized = paths.map((path, index) => {
    try {
      return assertExactPathname(path, `artifacts.replace[${index}]`);
    } catch (error) {
      throw new AeoConfigError(
        `astro-aeo: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
  if (new Set(normalized).size !== normalized.length) {
    throw new AeoConfigError('astro-aeo: artifacts.replace must not contain duplicate pathnames.');
  }
  return normalized;
}

/** @param {unknown} defaults @returns {import('../index.js').MetadataDefaults} */
export function validateMetadataDefaults(defaults) {
  if (defaults === undefined) return {};
  if (!isPlainObject(defaults)) {
    throw new AeoConfigError('astro-aeo: metadata.defaults must be an object.');
  }
  const supported = new Set([
    'title',
    'description',
    'robots',
    'openGraph',
    'twitter',
    'locale',
    'themeColor',
    'author',
  ]);
  const unknown = Object.keys(defaults).find((key) => !supported.has(key));
  if (unknown) {
    throw new AeoConfigError(
      `astro-aeo: metadata.defaults.${unknown} is not a supported 1.2 default.`,
    );
  }
  return /** @type {import('../index.js').MetadataDefaults} */ (
    cloneConfigJson(defaults, 'metadata.defaults')
  );
}

/**
 * @param {import('../index.js').SchemaOptions | undefined} input
 * @returns {Required<import('../index.js').SchemaOptions> & { corpus: Required<import('../index.js').SchemaCorpusOptions> }}
 */
export function validateSchemaOptions(input = {}) {
  const infer = input.infer ?? ['website', 'webpage', 'breadcrumbs'];
  if (
    !Array.isArray(infer) ||
    infer.some((value) => !['website', 'webpage', 'breadcrumbs'].includes(value))
  ) {
    throw new AeoConfigError(
      'astro-aeo: schema.infer must contain only "website", "webpage", and "breadcrumbs".',
    );
  }
  if (new Set(infer).size !== infer.length) {
    throw new AeoConfigError('astro-aeo: schema.infer must not contain duplicates.');
  }
  const graphPath = input.corpus?.graphPath ?? '/schema/graph.jsonld';
  const mapPath = input.corpus?.mapPath ?? '/schema/schema-map.xml';
  try {
    assertExactPathname(graphPath, 'schema.corpus.graphPath');
    assertExactPathname(mapPath, 'schema.corpus.mapPath');
  } catch (error) {
    throw new AeoConfigError(
      `astro-aeo: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (graphPath === mapPath) {
    throw new AeoConfigError('astro-aeo: schema corpus graphPath and mapPath must be different.');
  }
  return {
    autoInject: input.autoInject ?? true,
    infer: [...infer],
    strictReferences: input.strictReferences ?? true,
    corpus: { enabled: input.corpus?.enabled ?? false, graphPath, mapPath },
  };
}

/**
 * @param {import('../index.js').ValidationOptions | undefined} input
 * @returns {Required<import('../index.js').ValidationOptions>}
 */
export function validateValidationOptions(input = {}) {
  const onBuild = input.onBuild ?? 'artifacts';
  const failOn = input.failOn ?? 'error';
  if (!['artifacts', 'recommended', 'off'].includes(onBuild)) {
    throw new AeoConfigError(
      'astro-aeo: validation.onBuild must be "artifacts", "recommended", or "off".',
    );
  }
  if (!['error', 'warning'].includes(failOn)) {
    throw new AeoConfigError('astro-aeo: validation.failOn must be "error" or "warning".');
  }
  return /** @type {Required<import('../index.js').ValidationOptions>} */ ({ onBuild, failOn });
}

/**
 * @param {import('../index.js').AstroAeoPlugin[] | undefined} plugins
 * @returns {import('../index.js').AstroAeoPlugin[]}
 */
export function validatePlugins(plugins) {
  if (plugins === undefined) return [];
  if (!Array.isArray(plugins)) throw new AeoConfigError('astro-aeo: plugins must be an array.');
  const names = new Set();
  const resolved = [];
  for (let index = 0; index < plugins.length; index++) {
    const plugin = plugins[index];
    if (!isPlainObject(plugin) || typeof plugin.name !== 'string' || !plugin.name.trim()) {
      throw new AeoConfigError(`astro-aeo: plugins[${index}].name must be a non-empty string.`);
    }
    const name = plugin.name.trim();
    if (name.startsWith('astro-aeo:')) {
      throw new AeoConfigError(`astro-aeo: plugin name "${name}" uses a reserved prefix.`);
    }
    if (names.has(name)) {
      throw new AeoConfigError(`astro-aeo: duplicate plugin name "${name}".`);
    }
    names.add(name);
    if (plugin.apiVersion !== 1) {
      throw new AeoConfigError(`astro-aeo: plugin "${name}" must declare apiVersion: 1.`);
    }
    if (typeof plugin.setup !== 'function') {
      throw new AeoConfigError(`astro-aeo: plugin "${name}" must provide setup(api).`);
    }
    let runtime;
    if (plugin.runtime !== undefined) {
      if (!isPlainObject(plugin.runtime) || !isModuleReference(plugin.runtime.entrypoint)) {
        throw new AeoConfigError(
          `astro-aeo: plugin "${name}" runtime.entrypoint must be a non-empty string or URL.`,
        );
      }
      runtime = {
        ...plugin.runtime,
        ...(plugin.runtime.options === undefined
          ? {}
          : {
              options: cloneConfigJson(plugin.runtime.options, `plugins[${index}].runtime.options`),
            }),
      };
    }
    resolved.push({
      ...plugin,
      name,
      ...(runtime === undefined ? {} : { runtime }),
    });
  }
  return resolved;
}
