// @ts-check
import { isAbsolute, resolve, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AeoConfigError } from '../../../base/shared/errors.js';
import { MarkdownRendererShapeError, rendererOptions, validateMarkdownRendererModule } from '../markdown-renderers.js';
import { isPlainObject } from '../../../base/shared/object.js';
import { FILE_URL, URL_SCHEME, isRootedWithoutDrive, portableWindowsFileUrl, splitSpecifierSuffix } from '../../../base/shared/node/module-specifier.js';

const nativeImport = /** @type {(specifier: string) => Promise<any>} */ (new Function('specifier', 'return import(specifier)'));

/**
 * @typedef {object} LoadedMarkdownRenderer
 * @property {string} name
 * @property {string} [module]
 * @property {string} [specifier]
 * @property {boolean} inline
 * @property {import('../../../entries/index.js').JsonValue} [options]
 * @property {import('../../../entries/index.js').CacheDeclaration} [cache]
 * @property {(input: any) => unknown | Promise<unknown>} render
 */

/**
 * Preflight importable renderers before Vite creates the server graph. Failed
 * extensions are omitted so they can never break a consumer's HTML build or
 * request-time server startup.
 *
 * @param {unknown[]} configured
 * @param {string} projectRoot
 * @param {{ warn: (message: string) => void }} logger
 * @param {import('../../../entries/index.js').Diagnostic[]} [diagnostics]
 * @param {(specifier: string) => Promise<any>} [load]
 * @returns {Promise<LoadedMarkdownRenderer[]>}
 */
export async function preloadMarkdownRenderers(configured, projectRoot, logger, diagnostics = [], load = nativeImport) {
  const ordered = orderMarkdownRenderers(configured);
  /** @type {LoadedMarkdownRenderer[]} */
  const loaded = [];
  const names = new Set();

  for (let index = 0; index < ordered.length; index++) {
    const configuredRenderer = ordered[index];
    if (typeof configuredRenderer === 'function') {
      const name = configuredRenderer.name || `inline-${index + 1}`;
      if (names.has(name)) {
        reportRendererFailure(diagnostics, logger, {
          code: 'markdown-renderer-duplicate-name',
          message: `astro-aeo: more than one Markdown renderer is named "${name}"; the later renderer was omitted.`,
        });
        continue;
      }
      names.add(name);
      loaded.push({
        name,
        inline: true,
        render: /** @type {(input: any) => unknown | Promise<unknown>} */ (configuredRenderer),
      });
      continue;
    }

    const descriptor = validateRendererDescriptor(configuredRenderer, index);
    const module = displayModule(descriptor.module);
    const options = rendererOptions(descriptor.options, `astro-aeo: markdown.renderers[${index}].options`);
    /** @type {string | undefined} */
    let specifier;

    try {
      specifier = resolveRendererSpecifier(descriptor.module, projectRoot);
      const namespace = await load(specifier);
      const implementation = validateMarkdownRendererModule(namespace?.default, module);
      if (names.has(implementation.name)) {
        reportRendererFailure(diagnostics, logger, {
          code: 'markdown-renderer-duplicate-name',
          message: `astro-aeo: more than one Markdown renderer is named "${implementation.name}"; ` + `the renderer from "${module}" was omitted.`,
          sourcePath: module,
        });
        continue;
      }
      names.add(implementation.name);
      loaded.push({
        name: implementation.name,
        module,
        specifier,
        inline: false,
        ...(options === undefined ? {} : { options }),
        ...(implementation.cache ? { cache: implementation.cache } : {}),
        render: implementation.render,
      });
    } catch (error) {
      // A specifier error stays a configuration error, except a path that needs a drive
      // letter: it cannot load, and it is reported as the load failure it used to be.
      if (specifier === undefined && !(error instanceof MarkdownRendererShapeError)) throw error;
      // An import failure and a malformed export are both caught here. Only our own
      // shape error carries a message authored in this package, so only that one is safe
      // to surface; an arbitrary import failure can embed paths or secrets and stays
      // suppressed. Build-side only; the runtime path leaks nothing either way.
      const reason = error instanceof MarkdownRendererShapeError ? ` ${error.message}` : '';
      reportRendererFailure(diagnostics, logger, {
        code: 'markdown-renderer-load-failed',
        message: `astro-aeo: Markdown renderer "${module}" failed to load and was omitted;` + `${reason} rendered HTML extraction remains available.`,
        sourcePath: module,
      });
    }
  }

  return loaded;
}

/**
 * The MDX adapter owns a fixed source slot regardless of where it appears in
 * configuration. All remaining renderers retain exact configuration order.
 * @param {unknown[]} configured
 * @returns {unknown[]}
 */
export function orderMarkdownRenderers(configured) {
  const mdx = [];
  const remaining = [];
  for (const renderer of configured) {
    if (isMdxDescriptor(renderer)) mdx.push(renderer);
    else remaining.push(renderer);
  }
  if (mdx.length > 1) {
    throw new AeoConfigError('astro-aeo: markdown.renderers may register "astro-aeo/mdx" only once.');
  }
  return [...mdx, ...remaining];
}

/**
 * Inline functions cannot cross the build/runtime module boundary. Call this
 * after routes resolve, when mixed output is finally known.
 * @param {unknown[]} configured
 * @param {{ command: 'dev'|'build'|'preview'; serverOutput: boolean; hasOnDemandPage: boolean }} environment
 */
export function assertInlineMarkdownRenderersSupported(configured, environment) {
  if (!configured.some((renderer) => typeof renderer === 'function')) return;
  if (environment.command !== 'build' || environment.serverOutput || environment.hasOnDemandPage) {
    throw new AeoConfigError('astro-aeo: inline markdown.renderers are supported only by fully prerendered builds. ' + 'Use an importable { module, options } descriptor for dev, server output, or an on-demand route.');
  }
}

/**
 * Keep only data the virtual module needs for literal runtime imports.
 * @param {LoadedMarkdownRenderer[]} renderers
 */
export function runtimeMarkdownRendererModules(renderers) {
  return renderers.flatMap((renderer) =>
    renderer.inline || !renderer.module || !renderer.specifier
      ? []
      : [
          {
            name: renderer.name,
            module: renderer.module,
            specifier: renderer.specifier,
            ...(renderer.options === undefined ? {} : { options: renderer.options }),
            ...(renderer.cache ? { cache: renderer.cache } : {}),
          },
        ],
  );
}

/** @param {unknown} value @param {number} index */
function validateRendererDescriptor(value, index) {
  if (!isPlainObject(value) || !('module' in value)) {
    throw new AeoConfigError(`astro-aeo: markdown.renderers[${index}] must be a renderer function or a { module, options } descriptor.`);
  }
  const module = value.module;
  if (!(module instanceof URL) && (typeof module !== 'string' || module.trim() === '')) {
    throw new AeoConfigError(`astro-aeo: markdown.renderers[${index}].module must be a non-empty module specifier or file URL.`);
  }
  if (module instanceof URL && module.protocol !== 'file:') {
    throw new AeoConfigError(`astro-aeo: markdown.renderers[${index}].module must be local; remote URL modules are not supported.`);
  }
  try {
    rendererOptions(value.options, `astro-aeo: markdown.renderers[${index}].options`);
  } catch (error) {
    throw new AeoConfigError(errorMessage(error));
  }
  return /** @type {{ module: string | URL; options?: unknown }} */ (value);
}

/**
 * @param {string | URL} module
 * @param {string} projectRoot
 */
export function resolveRendererSpecifier(module, projectRoot) {
  if (module instanceof URL) return module.href;
  const value = module.trim();
  if (FILE_URL.test(value)) {
    try {
      return new URL(value).href;
    } catch {
      return value;
    }
  }
  if (value.startsWith('.') || isAbsolute(value) || win32.isAbsolute(value)) {
    const { pathname, suffix } = splitSpecifierSuffix(value);
    const portable = win32.isAbsolute(pathname) && !isAbsolute(pathname);
    if (portable && isRootedWithoutDrive(pathname)) throw new MarkdownRendererShapeError(`Markdown renderer "${value}" is a Windows path without a drive letter; add the drive, such as C:\\site\\renderer.mjs.`);
    const url = portable ? portableWindowsFileUrl(pathname) : pathToFileURL(resolve(projectRoot, pathname)).href;
    return `${url}${suffix}`;
  }
  if (URL_SCHEME.test(value)) {
    throw new AeoConfigError(`astro-aeo: Markdown renderer "${value}" must be a local file or package module; remote modules are not supported.`);
  }
  return value;
}

/** @param {unknown} value */
function isMdxDescriptor(value) {
  return isPlainObject(value) && typeof value.module === 'string' && value.module.trim() === 'astro-aeo/mdx';
}

/** @param {string | URL} module */
function displayModule(module) {
  return module instanceof URL ? module.href : module.trim();
}

/**
 * @param {import('../../../entries/index.js').Diagnostic[]} diagnostics
 * @param {{ warn: (message: string) => void }} logger
 * @param {{ code: string; message: string; sourcePath?: string }} finding
 */
function reportRendererFailure(diagnostics, logger, finding) {
  logger.warn(finding.message);
  diagnostics.push({ version: 1, severity: 'warning', ...finding });
}

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
