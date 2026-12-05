// Characterization tests for `aeo()` in `src/entries/index.js`. They pin what the integration
// does today across its hook lifecycle so that moving the hooks into their own files can
// be shown to change nothing. They describe current behavior, not desired behavior.
import { describe, expect, test, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findNonSerializable } from '../../request/serving/build/serialize.js';
import * as sitemapFinalize from '../../discovery/sitemap/build/sitemap-finalize.js';
import { PACKAGE_ROOT } from '../../../test/setup/paths.js';

vi.mock('../../discovery/sitemap/build/sitemap-finalize.js', { spy: true });

/** @type {Array<() => Record<string, unknown>>} */
const snapshotGetters = [];
vi.mock('../../request/serving/build/virtual-plugin.js', async (importOriginal) => {
  const original = /** @type {typeof import('../../request/serving/build/virtual-plugin.js')} */ (await importOriginal());
  return {
    ...original,
    /** @type {typeof original.aeoRuntimeConfigPlugin} */
    aeoRuntimeConfigPlugin: (getSnapshot, ...rest) => {
      snapshotGetters.push(getSnapshot);
      return original.aeoRuntimeConfigPlugin(getSnapshot, ...rest);
    },
  };
});

const { default: aeo } = await import('../../entries/index.js');

const FALLBACK = fileURLToPath(new URL('../../request/serving/fallback.js', import.meta.url));

function createLogger() {
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const infos = [];
  return {
    warnings,
    infos,
    logger: {
      warn: (/** @type {string} */ message) => warnings.push(message),
      info: (/** @type {string} */ message) => infos.push(message),
      error() {},
      debug() {},
    },
  };
}

/** @param {string} prefix */
function createRoot(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(root, 'public'), { recursive: true });
  mkdirSync(join(root, 'dist'), { recursive: true });
  mkdirSync(join(root, 'src', 'pages'), { recursive: true });
  return root;
}

/**
 * Replace the machine-specific temporary root and package root with placeholders.
 * @param {string} text
 * @param {string} root
 */
function normalize(text, root) {
  const roots = [...new Set([root, realpathSync(root)])].sort((a, b) => b.length - a.length);
  let value = text;
  for (const candidate of roots) value = value.split(candidate).join('<root>');
  return value.split(PACKAGE_ROOT).join('<package>');
}

/** @param {string} root @param {Record<string, any>} [overrides] */
function astroConfigFor(root, overrides = {}) {
  const rootUrl = pathToFileURL(`${root}/`);
  return {
    site: new URL('https://example.test'),
    base: '/',
    trailingSlash: 'ignore',
    build: { format: 'directory' },
    root: rootUrl,
    srcDir: new URL('src/', rootUrl),
    publicDir: new URL('public/', rootUrl),
    output: 'static',
    integrations: [],
    ...overrides,
  };
}

// One fixed route table: concrete pages, a Markdown page, a prerendered dynamic page, an
// extension-bearing dynamic endpoint, an on-demand endpoint, a prerendered custom 404, an
// Astro internal route, and Astro-AEO's own fallback route, which must be skipped.
const ROUTES = [
  { type: 'page', origin: 'project', pathname: '/', entrypoint: 'src/pages/index.astro', pattern: '/', patternRegex: /^\/$/, isPrerendered: true },
  { type: 'page', origin: 'project', pathname: '/guide', entrypoint: 'src/pages/guide.md', pattern: '/guide', patternRegex: /^\/guide\/?$/, isPrerendered: true },
  {
    type: 'page',
    origin: 'project',
    pathname: undefined,
    entrypoint: 'src/pages/products/[slug].astro',
    pattern: '/products/[slug]',
    patternRegex: /^\/products\/([^/]+?)\/?$/,
    params: ['slug'],
    segments: [[{ content: 'products', dynamic: false, spread: false }], [{ content: 'slug', dynamic: true, spread: false }]],
    isPrerendered: true,
  },
  { type: 'endpoint', origin: 'project', pathname: undefined, entrypoint: 'src/pages/feeds/[id].json.js', pattern: '/feeds/[id].json', patternRegex: /^\/feeds\/([^/]+?)\.json$/, isPrerendered: true },
  { type: 'endpoint', origin: 'project', pathname: '/api/live', entrypoint: 'src/pages/api/live.js', pattern: '/api/live', patternRegex: /^\/api\/live\/?$/, isPrerendered: false },
  { type: 'page', origin: 'project', pathname: '/404', entrypoint: 'src/pages/404.astro', pattern: '/404', patternRegex: /^\/404\/?$/, isPrerendered: true },
  { type: 'page', origin: 'internal', pathname: '/_image', entrypoint: 'astro/assets/endpoint', pattern: '/_image', isPrerendered: false },
  { type: 'endpoint', origin: 'external', pathname: '/robots.txt', entrypoint: FALLBACK, pattern: '/robots.txt', isPrerendered: false },
];

/**
 * @param {{ command: 'dev'|'build'|'preview'; configFirst: boolean; hot?: boolean }} options
 */
async function generatedSources({ command, configFirst, hot = false }) {
  const root = createRoot('aeo-lifecycle-snapshot-');
  writeFileSync(join(root, 'catalog.mjs'), 'export default { listPages() { return []; } };\n');
  writeFileSync(join(root, 'public', 'favicon.ico'), '');
  writeFileSync(join(root, 'public', 'sitemap-index.xml'), '<urlset/>');
  try {
    const { logger } = createLogger();
    const integration = aeo({
      discovery: { sitemap: { mode: 'disabled' } },
      pages: {
        catalogs: [{ module: './catalog.mjs', revalidate: 60 }],
        ...(hot ? { devDynamicDiscovery: 'hot' } : {}),
      },
    });
    const hooks = /** @type {any} */ (integration.hooks);
    const config = astroConfigFor(root, { adapter: { name: 'test-adapter' } });
    /** @type {any} */
    let updated;
    snapshotGetters.length = 0;
    await hooks['astro:config:setup']({
      config,
      command,
      addMiddleware() {},
      injectRoute() {},
      updateConfig: (/** @type {any} */ value) => {
        updated = value;
      },
      logger,
    });
    if (command === 'dev') {
      hooks['astro:server:start']({ address: { address: '::', family: 'IPv6', port: 4321 } });
    }
    const finishConfig = () =>
      hooks['astro:config:done']({
        config,
        logger,
        injectTypes() {},
        buildOutput: 'server',
      });
    const resolveRoutes = () => hooks['astro:routes:resolved']({ routes: ROUTES });
    if (configFirst) {
      await finishConfig();
      resolveRoutes();
    } else {
      resolveRoutes();
      await finishConfig();
    }
    const plugin = updated.vite.plugins[0];
    const runtime = plugin.load(plugin.resolveId('astro-aeo:runtime-config'));
    const dynamic = plugin.load(plugin.resolveId('astro-aeo:dynamic-routes'));
    expect(snapshotGetters).toHaveLength(1);
    const snapshot = snapshotGetters[0]();
    return {
      runtime: normalize(runtime, root),
      dynamic: normalize(dynamic, root),
      nonSerializable: findNonSerializable(snapshot),
      snapshotKeys: Object.keys(snapshot),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('hook list', () => {
  // .claude/CLAUDE.md names these five as the complete list. A sixth hook, or a missing one,
  // changes when the integration runs inside Astro, so it should be a deliberate edit here.
  test('aeo() wires exactly five Astro hooks', () => {
    const integration = aeo();
    expect(integration.name).toBe('astro-aeo');
    expect(Object.keys(integration.hooks)).toEqual(['astro:config:setup', 'astro:server:start', 'astro:config:done', 'astro:routes:resolved', 'astro:build:done']);
  });
});

describe('generated virtual modules', () => {
  /**
   * @param {{ command: 'dev'|'build'|'preview'; hot?: boolean }} options
   */
  async function bothOrders(options) {
    const configFirst = await generatedSources({ ...options, configFirst: true });
    const routesFirst = await generatedSources({ ...options, configFirst: false });
    expect(routesFirst).toEqual(configFirst);
    expect(configFirst.nonSerializable).toEqual([]);
    expect(configFirst.snapshotKeys).toEqual(['command', 'config', 'site', 'sitemapAvailable', 'buildOwnsCorpora', 'buildGzipsCorpus', 'dynamicPagesUnreachable', 'staticPaths', 'projectPaths', 'projectPatterns', 'routePatterns', 'standaloneSources', 'pluginManifest']);
    return configFirst;
  }

  test('astro dev with startup discovery', async () => {
    const { runtime, dynamic } = await bothOrders({ command: 'dev' });
    expect(runtime).toMatchInlineSnapshot(`
      "import __astroAeoMarkdown0 from "<root>/src/pages/guide.md?raw";
      export const CATALOG_LOADERS = [];
      export const MARKDOWN_RENDERER_LOADERS = [];
      export const RUNTIME_PLUGIN_LOADERS = [];
      export const CORPUS_TOKENIZER_LOADER = undefined;
      export const DYNAMIC_ROUTE_SOURCE = { mode: "startup", load: () => import("astro-aeo:dynamic-routes") };
      export const DEV_LOOPBACK_SOURCE = { load: () => import("astro-aeo:dev-loopback") };
      const __astroAeoStripFrontmatter = (markdown) => markdown.startsWith('---') ? markdown.replace(/^---[\\t ]*\\r?\\n[\\s\\S]*?\\r?\\n---[\\t ]*(?:\\r?\\n|$)/, '') : markdown;
      export const RUNTIME = { "command": "dev", "config": { "site": { "name": "", "description": "", "profile": { "enabled": false, "name": "", "description": "", "website": "", "email": "", "logo": "", "sameAs": [], "entityType": "Organization", "origins": {  } } }, "pages": { "include": ["**"], "exclude": [], "respectNoindex": true, "stripTitleSuffix": false, "devDynamicDiscovery": "startup", "catalogs": [{ "module": "./catalog.mjs", "revalidate": 60 }] }, "markdown": { "enabled": true, "strategy": "auto", "renderers": [], "alternateLink": "auto", "includeLastModified": true, "frontmatter": false, "negotiation": "off", "extraction": { "selectors": ["article", "main"], "removeSelectors": ["nav", "footer"], "keepSelectors": [] } }, "artifacts": { "replace": [] }, "metadata": { "fillMissing": false, "defaults": {  } }, "schema": { "autoInject": true, "infer": ["website", "webpage", "breadcrumbs"], "strictReferences": true, "corpus": { "enabled": false, "graphPath": "/schema/graph.jsonld", "mapPath": "/schema/schema-map.xml" } }, "validation": { "onBuild": "artifacts", "failOn": "error" }, "i18n": { "indexes": "auto", "unresolvedLanguage": "default" }, "cache": { "enabled": true }, "corpus": { "rag": { "enabled": false, "maxTokens": 512, "publish": false }, "index": { "enabled": true, "sections": [{ "title": "Home", "match": "/" }], "defaultSection": "Pages", "includeDescriptions": true, "showLastModified": false, "includeHtmlOnly": false }, "full": { "enabled": true, "mode": "all" }, "small": { "enabled": false, "maxTokens": 20000 }, "chunks": { "enabled": false, "maxTokensPerFile": 100000, "by": "section" }, "manifest": { "enabled": false }, "compression": { "gzip": false }, "urlMap": { "enabled": false, "outputFilepath": "docs/Url-Map.md" }, "runtime": { "maxPages": 50 } }, "discovery": { "sitemap": { "mode": "disabled", "options": {  }, "alias": { "enabled": true, "sourceFilename": "sitemap-index.xml", "outputFilename": "sitemap.xml" } }, "robots": { "enabled": false, "policy": "custom", "universalAllow": true, "allow": [], "disallow": [], "sitemapPolicy": "never", "includeSitemap": false, "sitemapPath": "/sitemap-index.xml", "includeLlmsTxt": true, "extraLines": [] }, "indexNow": { "enabled": false, "submit": "changed", "state": "public", "strict": false, "key": { "source": "env", "name": "ASTRO_AEO_INDEXNOW_KEY" }, "origins": [] } } }, "site": { "siteUrl": "https://example.test", "base": "", "trailingSlash": "ignore", "buildFormat": "directory", "i18n": { "locales": [], "primaryOrigin": "https://example.test", "origins": ["https://example.test"], "prefixDefaultLocale": false, "manual": false } }, "sitemapAvailable": true, "buildOwnsCorpora": false, "buildGzipsCorpus": false, "dynamicPagesUnreachable": true, "staticPaths": ["/", "/guide"], "projectPaths": ["/", "/guide", "/api/live", "/404", "/favicon.ico", "/sitemap-index.xml"], "projectPatterns": [new RegExp("^\\\\/feeds\\\\/([^/]+?)\\\\.json$", "")], "routePatterns": [{ "pattern": new RegExp("^\\\\/$", ""), "routePattern": "/" }, { "pattern": new RegExp("^\\\\/guide\\\\/?$", ""), "routePattern": "/guide" }, { "pattern": new RegExp("^\\\\/products\\\\/([^/]+?)\\\\/?$", ""), "routePattern": "/products/[slug]" }, { "pattern": new RegExp("^\\\\/404\\\\/?$", ""), "routePattern": "/404" }], "standaloneSources": {  }, "pluginManifest": { "version": 1, "plugins": [] } };
      RUNTIME.standaloneSources = { "/guide": { kind: "markdown", body: __astroAeoStripFrontmatter(__astroAeoMarkdown0), markdown: __astroAeoStripFrontmatter(__astroAeoMarkdown0), path: "src/pages/guide.md" } };
      export default RUNTIME;
      "
    `);
    expect(dynamic).toMatchInlineSnapshot(`
      "const list = () => [{ entrypoint: "src/pages/products/[slug].astro", pattern: "/products/[slug]", params: ["slug"], segments: [[{ "content": "products", "dynamic": false, "spread": false }], [{ "content": "slug", "dynamic": true, "spread": false }]], load: () => import("<root>/src/pages/products/[slug].astro") }];
      Object.defineProperty(list, "astro-aeo:development-dynamic-route-loader", { value: true });
      export { list };
      "
    `);
  });

  test('astro dev with hot discovery', async () => {
    const { runtime, dynamic } = await bothOrders({ command: 'dev', hot: true });
    expect(runtime).toMatchInlineSnapshot(`
      "import __astroAeoMarkdown0 from "<root>/src/pages/guide.md?raw";
      export const CATALOG_LOADERS = [];
      export const MARKDOWN_RENDERER_LOADERS = [];
      export const RUNTIME_PLUGIN_LOADERS = [];
      export const CORPUS_TOKENIZER_LOADER = undefined;
      export const DYNAMIC_ROUTE_SOURCE = { mode: "hot", load: () => import("astro-aeo:dynamic-routes") };
      export const DEV_LOOPBACK_SOURCE = { load: () => import("astro-aeo:dev-loopback") };
      const __astroAeoStripFrontmatter = (markdown) => markdown.startsWith('---') ? markdown.replace(/^---[\\t ]*\\r?\\n[\\s\\S]*?\\r?\\n---[\\t ]*(?:\\r?\\n|$)/, '') : markdown;
      export const RUNTIME = { "command": "dev", "config": { "site": { "name": "", "description": "", "profile": { "enabled": false, "name": "", "description": "", "website": "", "email": "", "logo": "", "sameAs": [], "entityType": "Organization", "origins": {  } } }, "pages": { "include": ["**"], "exclude": [], "respectNoindex": true, "stripTitleSuffix": false, "devDynamicDiscovery": "hot", "catalogs": [{ "module": "./catalog.mjs", "revalidate": 60 }] }, "markdown": { "enabled": true, "strategy": "auto", "renderers": [], "alternateLink": "auto", "includeLastModified": true, "frontmatter": false, "negotiation": "off", "extraction": { "selectors": ["article", "main"], "removeSelectors": ["nav", "footer"], "keepSelectors": [] } }, "artifacts": { "replace": [] }, "metadata": { "fillMissing": false, "defaults": {  } }, "schema": { "autoInject": true, "infer": ["website", "webpage", "breadcrumbs"], "strictReferences": true, "corpus": { "enabled": false, "graphPath": "/schema/graph.jsonld", "mapPath": "/schema/schema-map.xml" } }, "validation": { "onBuild": "artifacts", "failOn": "error" }, "i18n": { "indexes": "auto", "unresolvedLanguage": "default" }, "cache": { "enabled": true }, "corpus": { "rag": { "enabled": false, "maxTokens": 512, "publish": false }, "index": { "enabled": true, "sections": [{ "title": "Home", "match": "/" }], "defaultSection": "Pages", "includeDescriptions": true, "showLastModified": false, "includeHtmlOnly": false }, "full": { "enabled": true, "mode": "all" }, "small": { "enabled": false, "maxTokens": 20000 }, "chunks": { "enabled": false, "maxTokensPerFile": 100000, "by": "section" }, "manifest": { "enabled": false }, "compression": { "gzip": false }, "urlMap": { "enabled": false, "outputFilepath": "docs/Url-Map.md" }, "runtime": { "maxPages": 50 } }, "discovery": { "sitemap": { "mode": "disabled", "options": {  }, "alias": { "enabled": true, "sourceFilename": "sitemap-index.xml", "outputFilename": "sitemap.xml" } }, "robots": { "enabled": false, "policy": "custom", "universalAllow": true, "allow": [], "disallow": [], "sitemapPolicy": "never", "includeSitemap": false, "sitemapPath": "/sitemap-index.xml", "includeLlmsTxt": true, "extraLines": [] }, "indexNow": { "enabled": false, "submit": "changed", "state": "public", "strict": false, "key": { "source": "env", "name": "ASTRO_AEO_INDEXNOW_KEY" }, "origins": [] } } }, "site": { "siteUrl": "https://example.test", "base": "", "trailingSlash": "ignore", "buildFormat": "directory", "i18n": { "locales": [], "primaryOrigin": "https://example.test", "origins": ["https://example.test"], "prefixDefaultLocale": false, "manual": false } }, "sitemapAvailable": true, "buildOwnsCorpora": false, "buildGzipsCorpus": false, "dynamicPagesUnreachable": true, "staticPaths": ["/", "/guide"], "projectPaths": ["/", "/guide", "/api/live", "/404", "/favicon.ico", "/sitemap-index.xml"], "projectPatterns": [new RegExp("^\\\\/feeds\\\\/([^/]+?)\\\\.json$", "")], "routePatterns": [{ "pattern": new RegExp("^\\\\/$", ""), "routePattern": "/" }, { "pattern": new RegExp("^\\\\/guide\\\\/?$", ""), "routePattern": "/guide" }, { "pattern": new RegExp("^\\\\/products\\\\/([^/]+?)\\\\/?$", ""), "routePattern": "/products/[slug]" }, { "pattern": new RegExp("^\\\\/404\\\\/?$", ""), "routePattern": "/404" }], "standaloneSources": {  }, "pluginManifest": { "version": 1, "plugins": [] } };
      RUNTIME.standaloneSources = { "/guide": { kind: "markdown", body: __astroAeoStripFrontmatter(__astroAeoMarkdown0), markdown: __astroAeoStripFrontmatter(__astroAeoMarkdown0), path: "src/pages/guide.md" } };
      export default RUNTIME;
      "
    `);
    expect(dynamic).toMatchInlineSnapshot(`
      "const __astroAeoLoadRoutes = async () => {
        try {
          const value = await import("virtual:astro:routes");
          return value.routes;
        } catch {
          throw new Error("astro-aeo-hot-routes-unavailable");
        }
      };
      const __astroAeoFreshModules = import.meta.glob("/src/pages/**/*", { exhaustive: true });
      const __astroAeoRoot = "<root>";
      const __astroAeoFail = () => { throw new Error("astro-aeo-hot-routes-unavailable"); };
      if (import.meta.hot) {
        import.meta.hot.data.astroAeoModules = __astroAeoFreshModules;
        import.meta.hot.accept();
      }
      const __astroAeoWarnedKey = "astro-aeo:development-on-demand-warning";
      const __astroAeoWarnOnDemand = () => {
        if (!false) return;
        const scope = globalThis;
        if (scope[Symbol.for(__astroAeoWarnedKey)]) return;
        scope[Symbol.for(__astroAeoWarnedKey)] = true;
        console.warn("astro-aeo: on-demand dynamic page routes require pages.catalogs for development corpus enumeration.");
      };
      const __astroAeoEntrypointKey = (value) => {
        if (typeof value !== "string" || value.length === 0) return null;
        let key = value.replace(/\\\\/g, "/").replace(/[?#].*$/, "");
        if (key.startsWith("file://")) {
          try { key = decodeURIComponent(new URL(key).pathname); } catch { return null; }
        }
        if (key === __astroAeoRoot) key = "/";
        else if (key.startsWith(__astroAeoRoot + "/")) key = key.slice(__astroAeoRoot.length);
        if (!key.startsWith("/")) key = "/" + key;
        return key.replace(/\\/{2,}/g, "/");
      };
      const list = async () => {
        const __astroAeoRoutes = await __astroAeoLoadRoutes();
        if (!Array.isArray(__astroAeoRoutes)) return __astroAeoFail();
        const __astroAeoModules = import.meta.hot?.data.astroAeoModules ?? __astroAeoFreshModules;
        const loaders = [];
        for (const value of __astroAeoRoutes) {
          if (!value || typeof value !== "object" || Array.isArray(value)) return __astroAeoFail();
          const wrapped = Object.hasOwn(value, "routeData");
          const route = wrapped ? value.routeData : value;
          if (!route || typeof route !== "object" || Array.isArray(route)) return __astroAeoFail();
          const origin = route.origin;
          const type = route.type;
          const pathname = route.pathname;
          if (!["page", "endpoint", "redirect", "fallback"].includes(type)) return __astroAeoFail();
          if ((origin !== undefined && typeof origin !== "string") || (pathname != null && typeof pathname !== "string")) return __astroAeoFail();
          if ((origin !== undefined && origin !== "project") || type !== "page" || pathname != null) continue;
          const prerendered = route.isPrerendered ?? route.prerender;
          if (typeof prerendered !== "boolean") return __astroAeoFail();
          if (!prerendered) { __astroAeoWarnOnDemand(); continue; }
          const sourceEntrypoint = route.entrypoint ?? route.component;
          const entrypoint = __astroAeoEntrypointKey(sourceEntrypoint);
          const pattern = typeof route.pattern === "string" ? route.pattern : route.route;
          const load = entrypoint ? __astroAeoModules[entrypoint] : undefined;
          if (!entrypoint || typeof pattern !== "string" || !Array.isArray(route.params) || !Array.isArray(route.segments) || typeof load !== "function") return __astroAeoFail();
          loaders.push({ entrypoint, pattern, params: route.params, segments: route.segments, load });
        }
        return loaders;
      };
      Object.defineProperty(list, "astro-aeo:development-dynamic-route-loader", { value: true });
      export { list };
      "
    `);
  });

  test('astro build', async () => {
    const { runtime, dynamic } = await bothOrders({ command: 'build' });
    expect(runtime).toMatchInlineSnapshot(`
      "import __astroAeoMarkdown0 from "<root>/src/pages/guide.md?raw";
      export const CATALOG_LOADERS = [];
      export const MARKDOWN_RENDERER_LOADERS = [];
      export const RUNTIME_PLUGIN_LOADERS = [];
      export const CORPUS_TOKENIZER_LOADER = undefined;
      export const DYNAMIC_ROUTE_SOURCE = null;
      export const DEV_LOOPBACK_SOURCE = null;
      const __astroAeoStripFrontmatter = (markdown) => markdown.startsWith('---') ? markdown.replace(/^---[\\t ]*\\r?\\n[\\s\\S]*?\\r?\\n---[\\t ]*(?:\\r?\\n|$)/, '') : markdown;
      export const RUNTIME = { "command": "build", "config": { "site": { "name": "", "description": "", "profile": { "enabled": false, "name": "", "description": "", "website": "", "email": "", "logo": "", "sameAs": [], "entityType": "Organization", "origins": {  } } }, "pages": { "include": ["**"], "exclude": [], "respectNoindex": true, "stripTitleSuffix": false, "devDynamicDiscovery": "startup", "catalogs": [{ "module": "./catalog.mjs", "revalidate": 60 }] }, "markdown": { "enabled": true, "strategy": "auto", "renderers": [], "alternateLink": "auto", "includeLastModified": true, "frontmatter": false, "negotiation": "off", "extraction": { "selectors": ["article", "main"], "removeSelectors": ["nav", "footer"], "keepSelectors": [] } }, "artifacts": { "replace": [] }, "metadata": { "fillMissing": false, "defaults": {  } }, "schema": { "autoInject": true, "infer": ["website", "webpage", "breadcrumbs"], "strictReferences": true, "corpus": { "enabled": false, "graphPath": "/schema/graph.jsonld", "mapPath": "/schema/schema-map.xml" } }, "validation": { "onBuild": "artifacts", "failOn": "error" }, "i18n": { "indexes": "auto", "unresolvedLanguage": "default" }, "cache": { "enabled": true }, "corpus": { "rag": { "enabled": false, "maxTokens": 512, "publish": false }, "index": { "enabled": true, "sections": [{ "title": "Home", "match": "/" }], "defaultSection": "Pages", "includeDescriptions": true, "showLastModified": false, "includeHtmlOnly": false }, "full": { "enabled": true, "mode": "all" }, "small": { "enabled": false, "maxTokens": 20000 }, "chunks": { "enabled": false, "maxTokensPerFile": 100000, "by": "section" }, "manifest": { "enabled": false }, "compression": { "gzip": false }, "urlMap": { "enabled": false, "outputFilepath": "docs/Url-Map.md" }, "runtime": { "maxPages": 50 } }, "discovery": { "sitemap": { "mode": "disabled", "options": {  }, "alias": { "enabled": true, "sourceFilename": "sitemap-index.xml", "outputFilename": "sitemap.xml" } }, "robots": { "enabled": false, "policy": "custom", "universalAllow": true, "allow": [], "disallow": [], "sitemapPolicy": "never", "includeSitemap": false, "sitemapPath": "/sitemap-index.xml", "includeLlmsTxt": true, "extraLines": [] }, "indexNow": { "enabled": false, "submit": "changed", "state": "public", "strict": false, "key": { "source": "env", "name": "ASTRO_AEO_INDEXNOW_KEY" }, "origins": [] } } }, "site": { "siteUrl": "https://example.test", "base": "", "trailingSlash": "ignore", "buildFormat": "directory", "i18n": { "locales": [], "primaryOrigin": "https://example.test", "origins": ["https://example.test"], "prefixDefaultLocale": false, "manual": false } }, "sitemapAvailable": true, "buildOwnsCorpora": true, "buildGzipsCorpus": false, "dynamicPagesUnreachable": true, "staticPaths": ["/", "/guide"], "projectPaths": ["/", "/guide", "/api/live", "/404", "/favicon.ico", "/sitemap-index.xml"], "projectPatterns": [new RegExp("^\\\\/feeds\\\\/([^/]+?)\\\\.json$", "")], "routePatterns": [{ "pattern": new RegExp("^\\\\/$", ""), "routePattern": "/" }, { "pattern": new RegExp("^\\\\/guide\\\\/?$", ""), "routePattern": "/guide" }, { "pattern": new RegExp("^\\\\/products\\\\/([^/]+?)\\\\/?$", ""), "routePattern": "/products/[slug]" }, { "pattern": new RegExp("^\\\\/404\\\\/?$", ""), "routePattern": "/404" }], "standaloneSources": {  }, "pluginManifest": { "version": 1, "plugins": [] } };
      RUNTIME.standaloneSources = { "/guide": { kind: "markdown", body: __astroAeoStripFrontmatter(__astroAeoMarkdown0), markdown: __astroAeoStripFrontmatter(__astroAeoMarkdown0), path: "src/pages/guide.md" } };
      export default RUNTIME;
      "
    `);
    expect(dynamic).toMatchInlineSnapshot(`
      "export const list = () => [];
      "
    `);
  });

  test('astro preview', async () => {
    const { runtime, dynamic } = await bothOrders({ command: 'preview' });
    expect(runtime).toMatchInlineSnapshot(`
      "import __astroAeoMarkdown0 from "<root>/src/pages/guide.md?raw";
      export const CATALOG_LOADERS = [];
      export const MARKDOWN_RENDERER_LOADERS = [];
      export const RUNTIME_PLUGIN_LOADERS = [];
      export const CORPUS_TOKENIZER_LOADER = undefined;
      export const DYNAMIC_ROUTE_SOURCE = null;
      export const DEV_LOOPBACK_SOURCE = null;
      const __astroAeoStripFrontmatter = (markdown) => markdown.startsWith('---') ? markdown.replace(/^---[\\t ]*\\r?\\n[\\s\\S]*?\\r?\\n---[\\t ]*(?:\\r?\\n|$)/, '') : markdown;
      export const RUNTIME = { "command": "preview", "config": { "site": { "name": "", "description": "", "profile": { "enabled": false, "name": "", "description": "", "website": "", "email": "", "logo": "", "sameAs": [], "entityType": "Organization", "origins": {  } } }, "pages": { "include": ["**"], "exclude": [], "respectNoindex": true, "stripTitleSuffix": false, "devDynamicDiscovery": "startup", "catalogs": [{ "module": "./catalog.mjs", "revalidate": 60 }] }, "markdown": { "enabled": true, "strategy": "auto", "renderers": [], "alternateLink": "auto", "includeLastModified": true, "frontmatter": false, "negotiation": "off", "extraction": { "selectors": ["article", "main"], "removeSelectors": ["nav", "footer"], "keepSelectors": [] } }, "artifacts": { "replace": [] }, "metadata": { "fillMissing": false, "defaults": {  } }, "schema": { "autoInject": true, "infer": ["website", "webpage", "breadcrumbs"], "strictReferences": true, "corpus": { "enabled": false, "graphPath": "/schema/graph.jsonld", "mapPath": "/schema/schema-map.xml" } }, "validation": { "onBuild": "artifacts", "failOn": "error" }, "i18n": { "indexes": "auto", "unresolvedLanguage": "default" }, "cache": { "enabled": true }, "corpus": { "rag": { "enabled": false, "maxTokens": 512, "publish": false }, "index": { "enabled": true, "sections": [{ "title": "Home", "match": "/" }], "defaultSection": "Pages", "includeDescriptions": true, "showLastModified": false, "includeHtmlOnly": false }, "full": { "enabled": true, "mode": "all" }, "small": { "enabled": false, "maxTokens": 20000 }, "chunks": { "enabled": false, "maxTokensPerFile": 100000, "by": "section" }, "manifest": { "enabled": false }, "compression": { "gzip": false }, "urlMap": { "enabled": false, "outputFilepath": "docs/Url-Map.md" }, "runtime": { "maxPages": 50 } }, "discovery": { "sitemap": { "mode": "disabled", "options": {  }, "alias": { "enabled": true, "sourceFilename": "sitemap-index.xml", "outputFilename": "sitemap.xml" } }, "robots": { "enabled": false, "policy": "custom", "universalAllow": true, "allow": [], "disallow": [], "sitemapPolicy": "never", "includeSitemap": false, "sitemapPath": "/sitemap-index.xml", "includeLlmsTxt": true, "extraLines": [] }, "indexNow": { "enabled": false, "submit": "changed", "state": "public", "strict": false, "key": { "source": "env", "name": "ASTRO_AEO_INDEXNOW_KEY" }, "origins": [] } } }, "site": { "siteUrl": "https://example.test", "base": "", "trailingSlash": "ignore", "buildFormat": "directory", "i18n": { "locales": [], "primaryOrigin": "https://example.test", "origins": ["https://example.test"], "prefixDefaultLocale": false, "manual": false } }, "sitemapAvailable": true, "buildOwnsCorpora": true, "buildGzipsCorpus": false, "dynamicPagesUnreachable": true, "staticPaths": ["/", "/guide"], "projectPaths": ["/", "/guide", "/api/live", "/404", "/favicon.ico", "/sitemap-index.xml"], "projectPatterns": [new RegExp("^\\\\/feeds\\\\/([^/]+?)\\\\.json$", "")], "routePatterns": [{ "pattern": new RegExp("^\\\\/$", ""), "routePattern": "/" }, { "pattern": new RegExp("^\\\\/guide\\\\/?$", ""), "routePattern": "/guide" }, { "pattern": new RegExp("^\\\\/products\\\\/([^/]+?)\\\\/?$", ""), "routePattern": "/products/[slug]" }, { "pattern": new RegExp("^\\\\/404\\\\/?$", ""), "routePattern": "/404" }], "standaloneSources": {  }, "pluginManifest": { "version": 1, "plugins": [] } };
      RUNTIME.standaloneSources = { "/guide": { kind: "markdown", body: __astroAeoStripFrontmatter(__astroAeoMarkdown0), markdown: __astroAeoStripFrontmatter(__astroAeoMarkdown0), path: "src/pages/guide.md" } };
      export default RUNTIME;
      "
    `);
    expect(dynamic).toMatchInlineSnapshot(`
      "export const list = () => [];
      "
    `);
  });
});

describe('development loopback address', () => {
  /**
   * @param {{ command?: 'dev'|'build'|'preview'|'sync'; address?: any; resetup?: boolean }} options
   */
  async function loopback({ command = 'dev', address, resetup = false }) {
    const root = createRoot('aeo-lifecycle-loopback-');
    try {
      const { logger } = createLogger();
      const integration = aeo({ discovery: { sitemap: { mode: 'disabled' } } });
      const hooks = /** @type {any} */ (integration.hooks);
      /** @type {any} */
      let updated;
      const setup = () =>
        hooks['astro:config:setup']({
          config: astroConfigFor(root),
          command,
          addMiddleware() {},
          injectRoute() {},
          updateConfig: (/** @type {any} */ value) => {
            updated = value;
          },
          logger,
        });
      await setup();
      const returned = hooks['astro:server:start']({ address });
      if (resetup) await setup();
      const plugin = updated.vite.plugins[0];
      const source = plugin.load(plugin.resolveId('astro-aeo:dev-loopback'));
      const runtime = plugin.load(plugin.resolveId('astro-aeo:runtime-config'));
      const match = /export const LOOPBACK = \{ origin: ("[^"]*"), nonce: ("[^"]*") \};/.exec(source);
      return {
        returned,
        origin: match ? JSON.parse(match[1]) : null,
        nonce: match ? JSON.parse(match[2]) : null,
        source,
        runtimeLoopback: /export const DEV_LOOPBACK_SOURCE = (.*);\n/.exec(runtime)?.[1],
      };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  test.each([
    ['the IPv6 wildcard', { address: '::', family: 'IPv6', port: 4321 }, 'http://[::1]:4321'],
    ['the IPv4 wildcard', { address: '0.0.0.0', family: 'IPv4', port: 4321 }, 'http://127.0.0.1:4321'],
    ['a numeric IPv6 family', { address: '::1', family: 6, port: 3000 }, 'http://[::1]:3000'],
    ['a numeric IPv4 family', { address: '127.0.0.1', family: 4, port: 3000 }, 'http://127.0.0.1:3000'],
    ['an empty address with a numeric IPv6 family', { address: '', family: 6, port: 80 }, 'http://[::1]:80'],
    ['no address and no family', { port: 8080 }, 'http://127.0.0.1:8080'],
    ['a concrete IPv6 address without a family', { address: 'fe80::1', port: 5000 }, 'http://[fe80::1]:5000'],
    ['a concrete host and a missing port', { address: '192.168.1.5', family: 'IPv4' }, 'http://192.168.1.5'],
    ['a zero port', { address: '::', family: 'IPv6', port: 0 }, 'http://[::1]'],
  ])('maps %s to a loopback origin', async (_label, address, origin) => {
    const result = await loopback({ address });
    expect(result.returned).toBeUndefined();
    expect(result.origin).toBe(origin);
    expect(result.nonce).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(result.runtimeLoopback).toBe('{ load: () => import("astro-aeo:dev-loopback") }');
  });

  test.each(['build', 'preview', 'sync'])('records nothing outside astro dev (%s)', async (command) => {
    const result = await loopback({
      command: /** @type {any} */ (command),
      address: { address: '127.0.0.1', family: 'IPv4', port: 4321 },
    });
    expect(result.returned).toBeUndefined();
    expect(result.source).toBe('export const LOOPBACK = null;\n');
    expect(result.runtimeLoopback).toBe('null');
  });

  test('records nothing when astro dev reports no address', async () => {
    const result = await loopback({ address: undefined });
    expect(result.returned).toBeUndefined();
    expect(result.source).toBe('export const LOOPBACK = null;\n');
    expect(result.runtimeLoopback).toBe('null');
  });

  test('a second config:setup forgets the recorded address', async () => {
    const result = await loopback({ address: { address: '::', family: 'IPv6', port: 4321 }, resetup: true });
    expect(result.source).toBe('export const LOOPBACK = null;\n');
    expect(result.runtimeLoopback).toBe('null');
  });
});

describe('astro:config:done without a prior astro:config:setup', () => {
  test('resolves the configuration with its own logger and completes a build', async () => {
    const root = createRoot('aeo-lifecycle-no-setup-');
    try {
      const { logger, warnings, infos } = createLogger();
      const integration = aeo({ discovery: { sitemap: { mode: 'disabled' } }, unknownTopLevelKey: true });
      const hooks = /** @type {any} */ (integration.hooks);
      /** @type {Array<{ filename: string }>} */
      const injected = [];
      await hooks['astro:config:done']({
        config: astroConfigFor(root),
        logger,
        injectTypes: (/** @type {{ filename: string }} */ value) => injected.push(value),
        buildOutput: 'static',
      });
      expect(injected.map(({ filename }) => filename)).toEqual(['astro-aeo.d.ts']);
      const afterConfigDone = [...warnings];
      expect(afterConfigDone.some((message) => message.includes('unknownTopLevelKey'))).toBe(true);
      hooks['astro:routes:resolved']({ routes: [ROUTES[0]] });
      await hooks['astro:build:done']({
        dir: pathToFileURL(`${join(root, 'dist')}/`),
        pages: [],
        assets: new Map(),
        logger,
      });
      const manifest = JSON.parse(readFileSync(join(root, '.astro', 'aeo-cache', 'diagnostics-v1.json'), 'utf8'));
      expect(Array.isArray(manifest.diagnostics)).toBe(true);
      expect(warnings.slice(afterConfigDone.length)).toEqual([]);
      expect(infos.length).toBeGreaterThan(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('config:done after setup keeps the configuration setup resolved', async () => {
    const root = createRoot('aeo-lifecycle-setup-first-');
    try {
      const setupLog = createLogger();
      const doneLog = createLogger();
      const integration = aeo({ discovery: { sitemap: { mode: 'disabled' } }, unknownTopLevelKey: true });
      const hooks = /** @type {any} */ (integration.hooks);
      const config = astroConfigFor(root);
      await hooks['astro:config:setup']({
        config,
        command: 'build',
        addMiddleware() {},
        injectRoute() {},
        updateConfig() {},
        logger: setupLog.logger,
      });
      await hooks['astro:config:done']({ config, logger: doneLog.logger, injectTypes() {}, buildOutput: 'static' });
      expect(setupLog.warnings.filter((message) => message.includes('unknownTopLevelKey'))).toHaveLength(1);
      expect(doneLog.warnings.some((message) => message.includes('unknownTopLevelKey'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('allowed-domains warning latch', () => {
  test('warns in the first lifecycle and stays silent in a second one on the same instance', async () => {
    const root = createRoot('aeo-lifecycle-allowed-');
    try {
      const { logger, warnings } = createLogger();
      const integration = aeo({ discovery: { sitemap: { mode: 'disabled' } } });
      const hooks = /** @type {any} */ (integration.hooks);
      const config = astroConfigFor(root, {
        adapter: { name: '@astrojs/node' },
        output: 'server',
      });
      const onDemand = { type: 'page', origin: 'project', pathname: '/live', entrypoint: 'src/pages/live.astro', pattern: '/live', isPrerendered: false };
      const lifecycle = async () => {
        await hooks['astro:config:setup']({
          config,
          command: 'build',
          addMiddleware() {},
          injectRoute() {},
          updateConfig() {},
          logger,
        });
        hooks['astro:routes:resolved']({ routes: [onDemand] });
        await hooks['astro:config:done']({ config, logger, injectTypes() {}, buildOutput: 'server' });
        hooks['astro:routes:resolved']({ routes: [onDemand] });
      };
      const allowed = () => warnings.filter((message) => message.includes('security.allowedDomains'));
      await lifecycle();
      expect(allowed()).toHaveLength(1);
      await lifecycle();
      // Pinned as it is today: the latch is never reset, so the second lifecycle is silent.
      expect(allowed()).toHaveLength(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('sitemap finalizer', () => {
  /**
   * @param {{ runMainBuild: boolean; sitemapXml?: string; userConfig?: Record<string, unknown>; indexHtml?: string }} options
   */
  async function finalize({ runMainBuild, sitemapXml, userConfig = {}, indexHtml }) {
    const root = createRoot('aeo-lifecycle-finalizer-');
    try {
      const { logger, warnings, infos } = createLogger();
      const integration = aeo({ discovery: { sitemap: { mode: 'external' } }, ...userConfig });
      const hooks = /** @type {any} */ (integration.hooks);
      const config = astroConfigFor(root);
      /** @type {any} */
      let updated;
      await hooks['astro:config:setup']({
        config,
        command: 'build',
        addMiddleware() {},
        injectRoute() {},
        updateConfig: (/** @type {any} */ value) => {
          updated = value;
        },
        logger,
      });
      await hooks['astro:config:done']({ config, logger, injectTypes() {}, buildOutput: 'static' });
      hooks['astro:routes:resolved']({ routes: [ROUTES[0]] });
      const dist = join(root, 'dist');
      if (sitemapXml) writeFileSync(join(dist, 'sitemap-index.xml'), sitemapXml);
      if (indexHtml) writeFileSync(join(dist, 'index.html'), indexHtml);
      const dir = pathToFileURL(`${dist}/`);
      const manifestPath = join(root, '.astro', 'aeo-cache', 'diagnostics-v1.json');
      /** @type {string[]} */
      let codesBeforeFinalizer = [];
      if (runMainBuild) {
        await hooks['astro:build:done']({ dir, pages: indexHtml ? [{ pathname: '/' }] : [], assets: new Map(), logger });
        codesBeforeFinalizer = JSON.parse(readFileSync(manifestPath, 'utf8')).diagnostics.map((/** @type {any} */ d) => d.code);
      }
      const names = updated.integrations.map((/** @type {any} */ value) => value.name);
      expect(names).toEqual(['astro-aeo/sitemap-finalizer']);
      const finalizer = updated.integrations[0];
      /** @type {unknown} */
      let returned;
      /** @type {unknown} */
      let thrown;
      try {
        returned = finalizer.hooks['astro:build:done']({ dir, logger });
      } catch (error) {
        thrown = error;
      }
      const html = indexHtml ? readFileSync(join(dist, 'index.html'), 'utf8') : null;
      const lockHeld = existsSync(join(root, '.astro', 'aeo-cache', 'processing-v1', 'lock'));
      let robots = null;
      try {
        robots = readFileSync(join(dist, 'robots.txt'), 'utf8');
      } catch {
        /* not written */
      }
      let codesAfterFinalizer = null;
      try {
        codesAfterFinalizer = JSON.parse(readFileSync(manifestPath, 'utf8')).diagnostics.map((/** @type {any} */ d) => d.code);
      } catch {
        /* not written */
      }
      return { returned, thrown, html, lockHeld, warnings, infos, robots, codesBeforeFinalizer, codesAfterFinalizer };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  test('creates its own writer when the main build hook never ran', async () => {
    const result = await finalize({
      runMainBuild: false,
      userConfig: { discovery: { sitemap: { mode: 'external' }, robots: { enabled: true } } },
    });
    expect(result.returned).toBeUndefined();
    expect(result.thrown).toBeUndefined();
    expect(result.robots).toMatchInlineSnapshot(`
      "User-agent: *
      Allow: /

      # llms.txt: https://example.test/llms.txt
      "
    `);
    expect(result.infos).toMatchInlineSnapshot(`
      [
        "astro-aeo: emitted /robots.txt",
        "astro-aeo: artifact registry wrote 1 artifact(s): robotsTxt=1",
      ]
    `);
    expect(result.warnings).toEqual([]);
    expect(result.codesAfterFinalizer).toBeNull();
  });

  test('a finalizer diagnostic reaches the build diagnostics manifest', async () => {
    const result = await finalize({
      runMainBuild: true,
      // Keep the finding a diagnostic instead of a blocking validation failure.
      userConfig: { validation: { onBuild: 'off' } },
      sitemapXml: '<?xml version="1.0" encoding="UTF-8"?>\n' + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + '<url><loc>https://elsewhere.test/</loc></url></urlset>\n',
    });
    expect(result.codesBeforeFinalizer).not.toContain('sitemap-url-origin');
    expect(result.codesAfterFinalizer).toContain('sitemap-url-origin');
    expect(result.warnings.filter((message) => message.includes('unexpected origin'))).toHaveLength(1);
  });

  test('a throwing finalizer still strips markers and releases locks', async () => {
    const failure = new Error('sitemap finalize failed');
    vi.mocked(sitemapFinalize.finalizeSitemapOutputs).mockImplementationOnce(() => {
      throw failure;
    });
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>{"markdown":"# Private"}</script>';
    const head = '<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>{"title":"private"}</script>';
    const result = await finalize({
      runMainBuild: true,
      indexHtml: `<!doctype html><html><head><title>Home</title>${head}</head><body>${marker}<main>Home</main></body></html>`,
    });
    expect(result.thrown).toBe(failure);
    expect(result.html).not.toContain('data-astro-aeo-marker');
    expect(result.html).not.toContain('data-astro-aeo-head');
    expect(result.html).toContain('<main>Home</main>');
    expect(result.lockHeld).toBe(false);
    expect(result.robots).toBeNull();
  });
});
