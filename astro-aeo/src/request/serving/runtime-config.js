// @ts-check

/**
 * The resolved configuration, as seen at request time.
 *
 * `astro-aeo:runtime-config` has no file on disk: it is created by our own Vite
 * plugin (`src/request/serving/build/virtual-plugin.js`) while the consumer's project is built. There
 * is therefore nothing for TypeScript to resolve, and declaring the module
 * ambiently would push that declaration into every consumer's program. So the
 * suppression is confined to this one import and everything downstream gets a
 * properly typed value.
 */

import {
  CATALOG_LOADERS as VIRTUAL_CATALOG_LOADERS,
  CORPUS_TOKENIZER_LOADER as VIRTUAL_CORPUS_TOKENIZER_LOADER,
  DEV_LOOPBACK_SOURCE as VIRTUAL_DEV_LOOPBACK_SOURCE,
  DYNAMIC_ROUTE_SOURCE as VIRTUAL_DYNAMIC_ROUTE_SOURCE,
  MARKDOWN_RENDERER_LOADERS as VIRTUAL_MARKDOWN_RENDERER_LOADERS,
  RUNTIME_PLUGIN_LOADERS as VIRTUAL_RUNTIME_PLUGIN_LOADERS,
  RUNTIME as VIRTUAL,
  // @ts-expect-error resolved at build time by src/request/serving/build/virtual-plugin.js
} from 'astro-aeo:runtime-config';

/** @type {import('./serve.js').Runtime} */
export const RUNTIME = VIRTUAL;

/** @type {{ module: string; load: () => Promise<import('../../entries/page.js').PageCatalog> }[]} */
export const RUNTIME_CATALOG_LOADERS = VIRTUAL_CATALOG_LOADERS;

/** @type {import('../../content/renderers/runtime/load-renderers.js').RuntimeMarkdownRendererLoader[]} */
export const RUNTIME_MARKDOWN_RENDERER_LOADERS = VIRTUAL_MARKDOWN_RENDERER_LOADERS;

/** @type {import('../plugins/runtime/runtime-plugins.js').RuntimePluginLoader[]} */
export const RUNTIME_PLUGIN_LOADERS = VIRTUAL_RUNTIME_PLUGIN_LOADERS;

/** @type {import('../../content/corpus/runtime/load-tokenizer.js').RuntimeCorpusTokenizerLoader | undefined} */
export const RUNTIME_CORPUS_TOKENIZER_LOADER = VIRTUAL_CORPUS_TOKENIZER_LOADER;

/** @type {import('./dynamic-routes.js').RuntimeDynamicRouteSource | null} */
export const RUNTIME_DYNAMIC_ROUTE_SOURCE = VIRTUAL_DYNAMIC_ROUTE_SOURCE;

/**
 * Present only in development builds: the plugin emits `null` everywhere else,
 * so no production or adapter bundle contains the loopback import.
 * @type {{ load: () => Promise<{ LOOPBACK: { origin: string; nonce: string } | null; fetchHtml: (target: string) => Promise<import('./serve.js').HtmlLoad | null> }> } | null}
 */
export const RUNTIME_DEV_LOOPBACK_SOURCE = VIRTUAL_DEV_LOOPBACK_SOURCE;
