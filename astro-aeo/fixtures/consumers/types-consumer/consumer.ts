// Consumer-side type smoke test. This file is never executed: it is typechecked
// against the oldest TypeScript we support (see `pnpm run test:types`) to prove
// the hand-written declarations in `src/index.d.ts` and `components/index.d.ts`
// still parse and resolve for a downstream project on an older toolchain than
// the repo's own. The repo typecheck only ever sees them through the current
// TypeScript, so without this a newer-only type feature would ship unnoticed.
import aeo from 'astro-aeo';
import type { ComponentProps } from 'astro/types';
import type {
  AeoGraph,
  AeoPage,
  AeoPageRecord,
  AeoPageSnapshotV1,
  AeoProcessingTraceV1,
  AuditCategory,
  AuditReportV1,
  Artifact,
  ArtifactOwner,
  ArtifactOwnershipManifestV1,
  AstroAeoPlugin,
  AstroAeoPluginStage,
  AstroAeoConfig,
  CacheDeclaration,
  CanonicalAeoConfig,
  CorpusManifestV1,
  CorpusOptions,
  CorpusTokenizerModule,
  DiagnosticManifestV1,
  DiscoveryOptions,
  EntityId,
  EntityReference,
  EntityType,
  ExtractionOptions,
  Finding,
  ExtractionDiagnostics,
  ExtractedDocument,
  Diagnostic,
  GraphConflict,
  GraphConflictPolicy,
  GraphEntry,
  GraphEntryInput,
  GraphFinding,
  GraphInput,
  GraphMergeOptions,
  GraphProvenance,
  GraphProvenanceSource,
  GraphRole,
  GraphValidationOptions,
  GraphValidationResult,
  ImmutablePluginValue,
  IndexNowKeySource,
  IndexNowStateManifestV1,
  MarkdownRenderer,
  MarkdownRendererDescriptor,
  MarkdownRendererInput,
  MarkdownRendererModule,
  MarkdownRendererResult,
  MarkdownOptions,
  MetadataOptions,
  PageCatalog,
  PageDescriptor,
  PageSource,
  PagesOptions,
  Representation,
  ResolvedAstroAeoConfig,
  RuntimePluginPageHandle,
  SchemaEntity,
  SchemaOptions,
  SchemaValidationResult,
  SectionMatch,
  SectionPage,
  SectionRule,
  SiteOptions,
  SitemapPolicy,
  ValidationOptions,
} from 'astro-aeo';
import { defineAeoPage } from 'astro-aeo/page';
// @ts-expect-error `CatalogPage` was removed in 2.0, use `PageDescriptor`
import type { CatalogPage as RemovedCatalogPage } from 'astro-aeo/page';
// @ts-expect-error `ResolvedAeoConfig` was removed in 2.0, use `ResolvedAstroAeoConfig`
import type { ResolvedAeoConfig as RemovedResolvedAeoConfig } from 'astro-aeo';
import { DEFAULT_EXTRACTION, extractHtml } from 'astro-aeo/extract';
import type { ExtractedDocument as ExtractedDocumentFromSubpath } from 'astro-aeo/extract';
import {
  connect,
  createArticle,
  createBlogPosting,
  createTechArticle,
  createBreadcrumbList,
  createEntity,
  createEvent,
  createFAQPage,
  createGraph,
  createHowTo,
  createId,
  createImageObject,
  createLocalBusiness,
  createOffer,
  createOrganization,
  createPerson,
  createProduct,
  createService,
  createSoftwareApplication,
  createThing,
  createVideoObject,
  createWebPage,
  createWebSite,
  deduplicateGraph,
  mergeGraph,
  ref,
  serializeGraph,
  validateGraph,
} from 'astro-aeo/schema';
import type {
  MultiTypeEntity,
  Person,
  SchemaEntity as SchemaEntityOf,
  SchemaTypeName,
  SchemaTypeNames,
  ThingOf,
  WebPage,
} from 'astro-aeo/schema';
import type {
  AeoPageInput,
  CatalogContext,
  PageDescriptor as PageDescriptorFromSubpath,
} from 'astro-aeo/page';
import mdxRenderer from 'astro-aeo/mdx';
import defuddleRenderer from 'astro-aeo/defuddle';
import type { MdxRendererOptions } from 'astro-aeo/mdx';
import type { DefuddleRendererOptions } from 'astro-aeo/defuddle';
import { AeoHead, ArticleJsonLd, FaqJsonLd, ProductJsonLd, SoftwareApplicationJsonLd, ReviewJsonLd,
  ItemListJsonLd, DatasetJsonLd, ProfilePageJsonLd, ServiceJsonLd, LocalBusinessJsonLd, HowToJsonLd,
  BreadcrumbJsonLd, OrganizationJsonLd, SpeakableJsonLd, AeoPage as AeoPageComponent } from 'astro-aeo/components';
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import type {
  AeoHeadProps,
  AeoPageProps,
  ArticleJsonLdProps,
  BreadcrumbJsonLdProps,
  FaqJsonLdProps,
  HowToJsonLdProps,
  OrganizationJsonLdProps,
  ProductJsonLdProps,
  SoftwareApplicationJsonLdProps,
  SpeakableJsonLdProps,
  AdditionalSchemaTypes,
} from 'astro-aeo/components';

// The integration is callable with no arguments and yields an AstroIntegration.
export const bareName: string = aeo().name;

// Every documented `match` shape resolves.
export const sections: SectionRule[] = [
  { title: 'Home', match: '/' },
  { title: 'Blog', match: ['/blog/**', '/posts/**'] },
  { title: 'Archive', match: /^\/20[0-9]{2}\// },
  { title: 'Detailed', match: (page: AeoPage) => page.description.length > 100 },
  { title: 'English', match: (page) => page.locale === 'en' },
  { title: 'French blog', match: { locale: ['fr'], path: '/blog/**' } },
];
export const localeMatch: SectionMatch = { locale: 'en' };
// @ts-expect-error a match object takes only `locale` and `path`
export const unknownMatchKey: SectionRule = { title: 'Bad', match: { lang: 'en' } };
export const sectionPage: SectionPage = { ...({} as AeoPage), locale: null };

export const rendererDescriptor: MarkdownRendererDescriptor = {
  module: new URL('./renderer.js', import.meta.url),
  options: { flavor: 'commonmark', mappings: ['Callout'] },
};
export const inlineRenderer: MarkdownRenderer = (input: Readonly<MarkdownRendererInput>) => (
  input.pathname === '/empty'
    ? { status: 'rendered', markdown: '' }
    : { status: 'continue', diagnostics: [{ code: 'consumer-renderer', message: 'Use extraction.' }] }
);
export const rendererResult: MarkdownRendererResult = { status: 'fallback-to-html' };
export const rendererModule: MarkdownRendererModule = {
  name: 'consumer-renderer',
  apiVersion: 1,
  cache: { pure: true, version: '1' },
  render: inlineRenderer,
};
export const tokenizerModule: CorpusTokenizerModule = {
  apiVersion: 1,
  name: 'consumer-tokenizer',
  version: '1',
  approximate: false,
  count: (text) => text.length,
};
export const cacheDeclaration: CacheDeclaration = { pure: true, version: '1' };
export const indexNowKeySource: IndexNowKeySource = { source: 'env', name: 'INDEXNOW_KEY' };

interface PluginEnvelope {
  count: number;
  nested: { enabled: boolean };
}

export const plugin: AstroAeoPlugin = {
  name: 'consumer-plugin',
  apiVersion: 1,
  setup(api) {
    const command: 'dev' | 'build' | 'preview' = api.command;
    const options = api.options;
    void command;
    void options;
    api.claimArtifact({ id: 'answers', pathname: '/answers.json', replace: true });
    api.on<PluginEnvelope>('page:transform', async ({ value, mode, pages }) => {
      const stageMode: 'build' | 'runtime' = mode;
      const firstPage: RuntimePluginPageHandle | undefined = pages?.[0];
      const page = await firstPage?.read();
      const pageOrigin: string | undefined = firstPage?.origin;
      const pageLocale: string | undefined = page?.locale;
      void stageMode;
      void pageOrigin;
      void pageLocale;
      void firstPage?.alternates?.[0]?.language;
      void page?.alternates?.[0]?.url;
      void page?.representations.markdown;
      // @ts-expect-error hook inputs are deeply immutable
      value.nested.enabled = false;
      return {
        action: 'replace',
        value: { count: value.count + 1, nested: { enabled: value.nested.enabled } },
        diagnostics: [{ code: 'consumer-transform', message: 'Transformed.', recoverable: true }],
      };
    }, { cache: cacheDeclaration });
    // @ts-expect-error artifact stages cannot declare reusable cache behavior
    api.on<PluginEnvelope>('artifact:generate', () => undefined, { cache: cacheDeclaration });
  },
  runtime: { entrypoint: './consumer-plugin-runtime.js', options: { format: 'json' } },
};
export const pluginStage: AstroAeoPluginStage = 'build:complete';

// A config touching every top-level option group.
export const config: AstroAeoConfig = {
  pages: {
    include: ['**'],
    exclude: ['/private/**'],
    respectNoindex: true,
    stripTitleSuffix: ' | Example',
  },
  site: {
    name: 'Example',
    description: 'An example site.',
    defaultLocale: 'en',
    organization: { '@type': 'Organization', name: 'Example' },
    profile: { enabled: true, name: 'Example', entityType: 'Organization' },
  },
  artifacts: { replace: ['/llms.txt'] },
  metadata: {
    fillMissing: true,
    defaults: {
      title: 'Example',
      description: 'An example site.',
      robots: ['index', 'follow'],
      openGraph: { type: 'website', images: [{ url: '/cover.jpg', alt: 'Cover' }] },
      twitter: { card: 'summary_large_image' },
      locale: 'en_US',
      themeColor: [{ color: '#fff', media: '(prefers-color-scheme: light)' }],
      author: [{ name: 'Ada', url: 'https://example.com/ada' }],
    },
  },
  schema: {
    autoInject: true,
    infer: ['website', 'webpage', 'breadcrumbs'],
    strictReferences: true,
    corpus: {
      enabled: true,
      graphPath: '/schema/graph.jsonld',
      mapPath: '/schema/schema-map.xml',
    },
  },
  validation: { onBuild: 'artifacts', failOn: 'error' },
  plugins: [plugin],
  i18n: { indexes: 'both', unresolvedLanguage: 'default' },
  cache: { enabled: true },
  markdown: {
    enabled: true,
    alternateLink: 'auto',
    includeLastModified: true,
    frontmatter: true,
    strategy: 'auto',
    renderers: [rendererDescriptor, inlineRenderer],
  },
  corpus: {
    index: { enabled: true, sections, defaultSection: 'Pages', includeDescriptions: true },
    full: { enabled: true, mode: 'index' },
    urlMap: { enabled: false, outputFilepath: 'docs/Url-Map.md' },
    small: { enabled: true, maxTokens: 20_000 },
    chunks: { enabled: true, maxTokensPerFile: 100_000, by: 'section' },
    manifest: { enabled: true },
    tokenizer: { module: './tokenizer.js', options: { encoding: 'example' } },
    compression: { gzip: true },
  },
  discovery: {
    sitemap: {
      mode: 'auto',
      options: { filenameBase: 'sitemap' },
      alias: { enabled: true, outputFilename: 'sitemap.xml' },
    },
    robots: {
      enabled: true,
      allow: ['GPTBot'],
      disallow: ['CCBot'],
      extraLines: ['# hi'],
      policy: 'search-open-training-closed',
      contentSignals: { search: true, aiInput: false, aiTrain: false },
    },
    indexNow: {
      enabled: true,
      submit: 'changed',
      state: 'public',
      key: indexNowKeySource,
      origins: [{ origin: 'https://docs.example.com', key: { source: 'file', path: '/run/secrets/key' } }],
    },
  },
};

export const integrationName: string = aeo(config).name;

// The resolved type is hand-written, and `src/index.d.ts` is only ever compiled
// with `skipLibCheck` (Astro's own declarations do not typecheck without it), so
// an assertion written there would never be evaluated. These reads are the actual
// drift guard: they run in a real .ts consumer, on the oldest supported compiler.
declare const resolvedCanonical: ResolvedAstroAeoConfig;
export const rAlternateLink: 'auto' | 'always' | 'never' = resolvedCanonical.markdown.alternateLink;
export const rNegotiation: 'off' | 'response' | 'redirect' = resolvedCanonical.markdown.negotiation;
export const rSelectors: string[] = resolvedCanonical.markdown.extraction.selectors;
export const rKeep: string[] = resolvedCanonical.markdown.extraction.keepSelectors;
export const rMode: 'all' | 'index' | 'first-page-only' = resolvedCanonical.corpus.full.mode;
export const rRuntimePages: number | 'unlimited' = resolvedCanonical.corpus.runtime.maxPages;
export const rSmallTokens: number = resolvedCanonical.corpus.small.maxTokens;
export const rChunkBy: 'section' = resolvedCanonical.corpus.chunks.by;
export const rManifestEnabled: boolean = resolvedCanonical.corpus.manifest.enabled;
export const rTokenizer = resolvedCanonical.corpus.tokenizer;
export const rGzip: boolean = resolvedCanonical.corpus.compression.gzip;
export const rIndexes: 'auto' | 'global' | 'locale' | 'both' = resolvedCanonical.i18n.indexes;
export const rCacheEnabled: boolean = resolvedCanonical.cache.enabled;
export const rIndexNowState: 'public' | 'private' | 'stateless' = resolvedCanonical.discovery.indexNow.state;
export const rEntity: EntityType = resolvedCanonical.site.profile.entityType;
export const rSections: SectionRule[] = resolvedCanonical.corpus.index.sections;
export const rDefaultSection: string | false = resolvedCanonical.corpus.index.defaultSection;
export const rStrip: string | string[] | RegExp | false = resolvedCanonical.pages.stripTitleSuffix;
export const rInclude: string[] = resolvedCanonical.pages.include;
export const rDevDynamicDiscovery: 'startup' | 'hot' | false =
  resolvedCanonical.pages.devDynamicDiscovery;
// A free-form passthrough must stay assignable to Record<string, unknown>. The
// derived type this replaced collapsed it to Record<string, {}>, which forced a
// cast at the one place that builds it.
export const rSitemapOptions: Record<string, unknown> = resolvedCanonical.discovery.sitemap.options;
// A resolved-only field with no public counterpart. A type derived from the public
// shape could not express this, which is why the resolved config is hand-written.
export const rPolicy: SitemapPolicy = resolvedCanonical.discovery.robots.sitemapPolicy;
export const rMode2: 'auto' | 'external' | 'disabled' = resolvedCanonical.discovery.sitemap.mode;
export const rLocale: string | undefined = resolvedCanonical.site.defaultLocale;
export const rOrganization: SchemaEntity | EntityReference | undefined = resolvedCanonical.site.organization;
export const rStrategy: 'auto' = resolvedCanonical.markdown.strategy;
export const rRenderers: (MarkdownRendererDescriptor | MarkdownRenderer)[] = resolvedCanonical.markdown.renderers;
export const rReplacements: string[] = resolvedCanonical.artifacts.replace;
export const rFillMissing: boolean = resolvedCanonical.metadata.fillMissing;
export const rMetadataDefaults = resolvedCanonical.metadata.defaults;
export const rAutoInject: boolean = resolvedCanonical.schema.autoInject;
export const rSchemaPaths: [string, string] = [
  resolvedCanonical.schema.corpus.graphPath,
  resolvedCanonical.schema.corpus.mapPath,
];
export const rValidation: ['artifacts' | 'recommended' | 'off', 'error' | 'warning'] = [
  resolvedCanonical.validation.onBuild,
  resolvedCanonical.validation.failOn,
];
export const rPlugins: AstroAeoPlugin[] = resolvedCanonical.plugins;

// The canonical and legacy halves compose into the public type.
export const canonicalOnly: CanonicalAeoConfig = { site: { name: 'Example' } };
export const siteOpts: SiteOptions = {
  name: 'Example',
  description: 'An example site.',
  defaultLocale: 'en',
  organization: { '@type': 'Organization', name: 'Example' },
};
export const pageOpts: PagesOptions = { include: ['**'], exclude: ['/private/**'], respectNoindex: true };
export const startupDynamicDiscovery: PagesOptions = { devDynamicDiscovery: 'startup' };
export const hotDynamicDiscovery: PagesOptions = { devDynamicDiscovery: 'hot' };
export const disabledDynamicDiscovery: PagesOptions = { devDynamicDiscovery: false };
export const mdOpts: MarkdownOptions = {
  enabled: true,
  strategy: 'auto',
  renderers: [rendererDescriptor, inlineRenderer],
  alternateLink: 'auto',
  frontmatter: true,
  negotiation: 'response',
  extraction: { selectors: ['article', 'main'], removeSelectors: ['nav'], keepSelectors: [] },
};
export const extractionOpts: ExtractionOptions = { selectors: ['main'] };
export const discoveryOpts: DiscoveryOptions = {
  sitemap: { mode: 'external', options: { filenameBase: 'sitemap' }, alias: { enabled: true } },
  robots: {
    enabled: true,
    policy: 'open',
    allow: ['GPTBot'],
    includeSitemap: true,
    contentSignals: { search: true, aiInput: true, aiTrain: false },
  },
  indexNow: { key: { source: 'file', path: '/run/secrets/indexnow' }, state: 'private' },
};
export const corpusOpts: CorpusOptions = {
  index: { sections, defaultSection: 'Pages', showLastModified: true, includeHtmlOnly: false },
  full: { mode: 'index' },
  small: { enabled: true, maxTokens: 20_000 },
  chunks: { enabled: true, maxTokensPerFile: 100_000, by: 'section' },
  manifest: { enabled: true },
  tokenizer: { module: new URL('./tokenizer.js', import.meta.url) },
  compression: { gzip: true },
  urlMap: { enabled: false, outputFilepath: 'docs/Url-Map.md' },
  runtime: { maxPages: 50 },
};
export const metadataOpts: MetadataOptions = {
  fillMissing: false,
  defaults: { locale: 'en_US', openGraph: { type: 'website' } },
};
export const schemaOpts: SchemaOptions = {
  autoInject: false,
  infer: ['website'],
  strictReferences: false,
  corpus: { enabled: false, graphPath: '/schema/site.jsonld', mapPath: '/schema/site.xml' },
};
export const validationOpts: ValidationOptions = { onBuild: 'recommended', failOn: 'warning' };

// 2.0 removed every 1.0 spelling: each is an unknown key now.
// @ts-expect-error removed in 2.0, use pages.include
export const removedInclude: AstroAeoConfig = { include: ['**'] };
// @ts-expect-error removed in 2.0, use pages.exclude
export const removedExclude: AstroAeoConfig = { exclude: ['/private/**'] };
// @ts-expect-error removed in 2.0, use pages.respectNoindex
export const removedRespectNoindex: AstroAeoConfig = { respectNoindex: true };
// @ts-expect-error removed in 2.0, use pages.stripTitleSuffix
export const removedStripTitleSuffix: AstroAeoConfig = { stripTitleSuffix: ' | Example' };
// @ts-expect-error removed in 2.0, use markdown
export const removedDotmd: AstroAeoConfig = { dotmd: { frontmatter: true } };
// @ts-expect-error removed in 2.0, use corpus.index
export const removedLlmsTxt: AstroAeoConfig = { llmsTxt: { enabled: true } };
// @ts-expect-error removed in 2.0, use corpus.full
export const removedLlmsFullTxt: AstroAeoConfig = { llmsFullTxt: { enabled: true } };
// @ts-expect-error removed in 2.0, use corpus.urlMap
export const removedUrlMap: AstroAeoConfig = { urlMap: { enabled: true } };
// @ts-expect-error removed in 2.0, use discovery.robots
export const removedRobotsTxt: AstroAeoConfig = { robotsTxt: { enabled: true } };
// @ts-expect-error removed in 2.0, use discovery.sitemap
export const removedSitemap: AstroAeoConfig = { sitemap: { enabled: false } };
// @ts-expect-error removed in 2.0, use discovery.sitemap.alias
export const removedSitemapAlias: AstroAeoConfig = { sitemapAlias: { enabled: true } };
// @ts-expect-error removed in 2.0, use site.profile
export const removedDomainProfile: AstroAeoConfig = { domainProfile: { enabled: true } };
export const profileOrigins: AstroAeoConfig = {
  site: { profile: { name: 'Example', entityType: 'Organization',
    origins: { 'https://fr.example.test': { name: 'Exemple', entityType: 'Organization', sameAs: [] } },
  } },
};

// Component prop types are exported and structurally usable.
export const faq: FaqJsonLdProps = { items: [{ question: 'Q?', answer: 'A.' }] };
export const faqWithId: FaqJsonLdProps = { items: [{ question: 'Q?', answer: 'A.' }], id: '#faq' };
export const faqInLanguage: FaqJsonLdProps = { items: [{ question: 'Q?', answer: 'A.' }], inLanguage: 'de-DE' };
export const howTo: HowToJsonLdProps = {
  name: 'Bake bread',
  totalTime: 'PT5M',
  steps: [{ name: 'Mix', text: 'Mix the dough.' }],
};
export const howToInLanguage: HowToJsonLdProps = { name: 'Brot backen', steps: [{ name: 'Mischen', text: 'Den Teig mischen.' }], inLanguage: 'de-DE' };
export const crumbs: BreadcrumbJsonLdProps = { includeHome: true, labels: { blog: 'Blog' } };
export const org: OrganizationJsonLdProps = { name: 'Example', sameAs: ['https://example.com'] };
export const speakable: SpeakableJsonLdProps = { cssSelector: ['main'] };
export const article: ArticleJsonLdProps = { headline: 'Hello', author: { name: 'Ada' } };
ArticleJsonLd({ headline: 'Blog', type: 'BlogPosting', eligibility: 'google',
  author: [{ '@type': 'Organization', name: 'Editors' }, { '@id': '#ada' }],
  publisher: { '@type': 'Organization', name: 'Publisher' }, image: ['https://example.com/image'],
  keywords: ['astro', 'schema'], inLanguage: 'de-DE' });
ArticleJsonLd({ headline: 'Technical', type: 'TechArticle', author: { '@id': '#author' } });
ArticleJsonLd({ headline: 'Named', author: ['Field Notes', { name: 'Ada' }] });
FaqJsonLd({ items: [{ question: 'Why?', answer: 'Because.' }], eligibility: 'google' });
ProductJsonLd({ entity: { name: 'Tool', offers: { '@type': 'Offer', price: 10 } }, eligibility: 'google' });
SoftwareApplicationJsonLd({ entity: { name: 'App', operatingSystem: 'Web' } });
ReviewJsonLd({ entity: { itemReviewed: { '@id': '#product' }, reviewRating: { '@type': 'Rating', ratingValue: 4 } } });
ItemListJsonLd({ entity: { itemListElement: [{ '@type': 'ListItem', position: 1, name: 'First' }] } });
DatasetJsonLd({ entity: { name: 'Measurements', description: 'Collected observations' } });
ProfilePageJsonLd({ entity: { mainEntity: { '@type': 'Person', name: 'Ada' } } });
ServiceJsonLd({ entity: { name: 'Consulting', provider: { '@id': '#business' } } });
LocalBusinessJsonLd({ entity: { name: 'Shop', address: { '@type': 'PostalAddress', addressLocality: 'Berlin' } } });
// @ts-expect-error The entity bag is required.
ProductJsonLd({});
// @ts-expect-error The component supplies the fixed type.
ProductJsonLd({ entity: { '@type': 'Product', name: 'Tool' } });
// @ts-expect-error The component supplies the context.
DatasetJsonLd({ entity: { '@context': 'https://schema.org', name: 'Data' } });
// @ts-expect-error Entity fields use the Schema.org vocabulary.
SoftwareApplicationJsonLd({ entity: { inventedProperty: true } });
// @ts-expect-error Offers are typed entities, not numbers.
ProductJsonLd({ entity: { offers: 12 } });
// @ts-expect-error Author types are Person or Organization.
ArticleJsonLd({ headline: 'Invalid', author: { '@type': 'Product', name: 'Tool' } });
// @ts-expect-error Only supported Article variants can be selected.
ArticleJsonLd({ headline: 'Invalid', type: 'NewsArticle' });
// @ts-expect-error Eligibility selects one of two check targets.
FaqJsonLd({ items: [], eligibility: 'bing' });
// @ts-expect-error inLanguage is one language tag string.
FaqJsonLd({ items: [], inLanguage: ['de-DE'] });
// A one-entity component adds types after its own; naming the list in the props type widens entity.
export const appAndProduct: SoftwareApplicationJsonLdProps<['Product']> = {
  additionalTypes: ['Product'],
  entity: { name: 'Powerbeat', operatingSystem: 'iOS', brand: { '@id': 'https://example.com/#organization' } },
};
SoftwareApplicationJsonLd(appAndProduct);
export const appAndProductProps: SoftwareApplicationJsonLdProps = appAndProduct;
export const extraTypes: AdditionalSchemaTypes = ['Product', 'Brand'];
SoftwareApplicationJsonLd({ entity: { name: 'App' }, additionalTypes: ['Product'] });
ProductJsonLd({ entity: { name: 'Tool' }, additionalTypes: [] });
ArticleJsonLd({ headline: 'News', type: 'BlogPosting', additionalTypes: ['NewsArticle'] });
export const orgAndBrand: OrganizationJsonLdProps = { name: 'Example', additionalTypes: ['Brand'] };
export const productProps: ProductJsonLdProps = { entity: { name: 'Tool' } };
// @ts-expect-error Neither SoftwareApplication nor Product defines notAProperty.
export const appAndProductInvalid: SoftwareApplicationJsonLdProps<['Product']> = { additionalTypes: ['Product'], entity: { name: 'Powerbeat', notAProperty: 1 } };
// @ts-expect-error The own type is not listed again.
export const appTwice: SoftwareApplicationJsonLdProps<['SoftwareApplication']> = { additionalTypes: ['SoftwareApplication'], entity: { name: 'Powerbeat' } };
// @ts-expect-error A further type is listed once.
export const productTwice: SoftwareApplicationJsonLdProps<['Product', 'Product']> = { additionalTypes: ['Product', 'Product'], entity: { name: 'Powerbeat' } };
// @ts-expect-error An unnamed list does not repeat the own type either.
SoftwareApplicationJsonLd({ entity: { name: 'App' }, additionalTypes: ['SoftwareApplication'] });
// @ts-expect-error An unnamed list does not repeat the own type either.
ProductJsonLd({ entity: { name: 'Tool' }, additionalTypes: ['Brand', 'Product'] });
// @ts-expect-error Organization is the component's own type.
export const orgTwice: OrganizationJsonLdProps = { name: 'Example', additionalTypes: ['Organization', 'Brand'] };
// @ts-expect-error Every further type is a Schema.org type.
SoftwareApplicationJsonLd({ entity: { name: 'App' }, additionalTypes: ['Spaceship'] });
// An inline literal list widens entity too: the component infers it as a tuple, in a template as well.
SoftwareApplicationJsonLd({ entity: { name: 'App', brand: { '@id': '#brand' } }, additionalTypes: ['Product'] });
ProductJsonLd({ entity: { name: 'Tool', operatingSystem: 'iOS' }, additionalTypes: ['SoftwareApplication'] });
LocalBusinessJsonLd({ entity: { name: 'Trattoria', servesCuisine: 'Italian' }, additionalTypes: ['Restaurant'] });
// @ts-expect-error Without the list, entity keeps the component's own type.
SoftwareApplicationJsonLd({ entity: { name: 'App', brand: { '@id': '#brand' } } });
// @ts-expect-error A non-literal list keeps the component's own type.
SoftwareApplicationJsonLd({ entity: { name: 'App', brand: { '@id': '#brand' } }, additionalTypes: extraTypes as AdditionalSchemaTypes<'SoftwareApplication'> });
// @ts-expect-error An inline list names a further type once.
SoftwareApplicationJsonLd({ entity: { name: 'App' }, additionalTypes: ['Product', 'Product'] });
// @ts-expect-error Neither SoftwareApplication nor Product defines notAProperty.
SoftwareApplicationJsonLd({ entity: { name: 'App', notAProperty: 1 }, additionalTypes: ['Product'] });

// Every component has one call signature, which takes its props: `astro check` checks a template's
// attributes against it. A signature taking `any` there (Astro's internal render call) would let
// any props through, so a component must not accept a props object it does not declare.
type AcceptsUndeclaredProps<Component> = Component extends (props: { notAProp: 1 }, ...rest: any[]) => any ? true : false;
export const componentsCheckProps: false[] = [
  false as AcceptsUndeclaredProps<typeof AeoHead>,
  false as AcceptsUndeclaredProps<typeof AeoPageComponent>,
  false as AcceptsUndeclaredProps<typeof ArticleJsonLd>,
  false as AcceptsUndeclaredProps<typeof BreadcrumbJsonLd>,
  false as AcceptsUndeclaredProps<typeof DatasetJsonLd>,
  false as AcceptsUndeclaredProps<typeof FaqJsonLd>,
  false as AcceptsUndeclaredProps<typeof HowToJsonLd>,
  false as AcceptsUndeclaredProps<typeof ItemListJsonLd>,
  false as AcceptsUndeclaredProps<typeof LocalBusinessJsonLd>,
  false as AcceptsUndeclaredProps<typeof OrganizationJsonLd>,
  false as AcceptsUndeclaredProps<typeof ProductJsonLd>,
  false as AcceptsUndeclaredProps<typeof ProfilePageJsonLd>,
  false as AcceptsUndeclaredProps<typeof ReviewJsonLd>,
  false as AcceptsUndeclaredProps<typeof ServiceJsonLd>,
  false as AcceptsUndeclaredProps<typeof SoftwareApplicationJsonLd>,
  false as AcceptsUndeclaredProps<typeof SpeakableJsonLd>,
];
// @ts-expect-error The internal render call `(result, props, slots)` is not part of a component's type.
ProductJsonLd({}, { entity: { name: 'Tool' } }, {});
// A component is still an Astro component factory, for APIs that take one (the Container API).
export const factories: AstroComponentFactory[] = [AeoHead, AeoPageComponent, ProductJsonLd, SoftwareApplicationJsonLd, FaqJsonLd];
export const isFactory: boolean | undefined = AeoHead.isAstroComponentFactory;
AeoPageComponent({ markdown: '# Hello', title: 'Hello' });
BreadcrumbJsonLd({});
HowToJsonLd({ name: 'Publish', steps: [{ name: 'Build', text: 'Run the build.' }] });
OrganizationJsonLd({ name: 'Acme', additionalTypes: ['Brand'] });
SpeakableJsonLd({ cssSelector: ['main'] });
// @ts-expect-error A misspelled prop is refused.
AeoHead({ title: 'Hello', canonicalUrl: 'https://example.com/' });
// @ts-expect-error The removed singular author prop is refused on the component too.
AeoHead({ author: 'Ada' });
// @ts-expect-error AeoPage props are checked like every other component's.
AeoPageComponent({ markdown: 1 });
// @ts-expect-error A misspelled prop is refused.
OrganizationJsonLd({ name: 'Acme', description: 'Not a prop' });
// @ts-expect-error A misspelled prop is refused.
BreadcrumbJsonLd({ include_home: false });
// @ts-expect-error A mistyped prop is refused.
SpeakableJsonLd({ cssSelector: 1 });
// @ts-expect-error A mistyped prop is refused.
HowToJsonLd({ name: 'Publish', steps: [], totalTime: 5 });
export const head: AeoHeadProps = {
  title: 'Hello',
  description: 'A page.',
  canonical: new URL('https://example.com/hello'),
  robots: ['index', 'follow'],
  openGraph: {
    type: 'article',
    title: 'Hello',
    description: 'A page.',
    url: '/hello',
    siteName: 'Example',
    images: [
      '/cover.jpg',
      { url: new URL('https://example.com/cover-wide.jpg'), secureUrl: '/cover-secure.jpg', width: 1200, height: 630, alt: 'Cover' },
    ],
    localeAlternates: ['de_DE'],
  },
  twitter: {
    card: 'player',
    site: '@example',
    creator: '@ada',
    title: 'Hello',
    description: 'A page.',
    image: '/cover.jpg',
    imageAlt: 'Cover',
    player: { url: '/player', width: 1280, height: 720, stream: '/stream.mp4' },
    apps: [{ platform: 'iphone', name: 'Example', id: '123', url: 'example://hello' }],
  },
  locale: 'en_US',
  hreflang: [{ lang: 'de', href: '/de/hello' }],
  feeds: [{ href: '/feed.xml', type: 'application/atom+xml', title: 'News' }],
  pagination: { previous: '/page/1', next: '/page/3' },
  markdownAlternate: { href: '/hello.md', title: 'Markdown' },
  themeColor: [{ color: '#fff', media: '(prefers-color-scheme: light)' }],
  authors: [{ name: 'Ada', url: '/people/ada' }],
  graph: { '@type': 'WebPage', '@id': 'https://example.com/hello#webpage', name: 'Hello' },
  infer: ['website', 'webpage'],
};
export const explicitHeadWithoutInference: AeoHeadProps = { graph: createGraph([]), infer: false };
// @ts-expect-error `author` was removed in 2.0, use `authors`
export const removedHeadAuthor: AeoHeadProps = { author: 'Ada' };
export const inferredHeadProps: ComponentProps<typeof AeoHead> = head;

export const mdxOptions: MdxRendererOptions = {
  components: {
    Callout: { action: 'unwrap' },
    Tracking: { action: 'omit' },
    Figure: { action: 'element', name: 'figure' },
  },
};
export const defuddleOptions: DefuddleRendererOptions = {
  removeHiddenElements: true,
  contentSelector: 'main',
  includeReplies: 'extractors',
};
export const mdxModule: MarkdownRendererModule = mdxRenderer;
export const defuddleModule: MarkdownRendererModule = defuddleRenderer;

// The source marker: `defineAeoPage` produces exactly the component's props.
export const markerInput: AeoPageInput = {
  markdown: '# X',
  version: 'v2',
  versionGroup: 'logical-x',
  alternates: [{ kind: 'version', version: 'v1', url: 'https://example.com/v1/x/' }],
  title: 'X',
  description: 'Page X.',
  image: '/x.jpg',
  language: 'en',
  published: '2026-01-01',
  lastModified: new Date(),
  sourcePath: 'src/pages/x.mdx',
  sourceKind: 'mdx',
  authors: [],
  entities: [{ '@type': 'WebPage', name: 'X' }],
  directives: { index: true, includeInLlms: true, includeInLlmsFull: false, generateMarkdown: true },
};
export const markerProps: AeoPageProps = defineAeoPage(markerInput);
export const inferredMarkerProps: ComponentProps<typeof AeoPageComponent> = markerProps;
AeoPageComponent(defineAeoPage(markerInput));
export const source: PageSource = { kind: 'mdx', path: 'src/pages/blog/hello.mdx', body: '# Hello', hash: 'sha256:value' };
export const descriptor: PageDescriptor = {
  pathname: '/blog/hello',
  version: 'v2',
  versionGroup: 'blog-hello',
  origin: 'https://example.com',
  locale: 'en',
  routePattern: '/blog/[slug]',
  rendering: 'on-demand',
  title: 'Hello',
  description: 'A post.',
  image: '/hello.jpg',
  language: 'en',
  alternates: [{ language: 'de', url: 'https://example.com/de/blog/hello' }],
  markdown: '# Hello',
  dates: { published: '2026-01-01T00:00:00.000Z', modified: '2026-01-02T00:00:00.000Z' },
  authors: [],
  entities: [{ '@type': 'BlogPosting', headline: 'Hello' }],
  directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
  lastModified: '2026-01-02T00:00:00.000Z',
  sourcePath: 'src/pages/blog/hello.mdx',
  source,
  extraction: { strategy: 'mdx', selectedNodes: 1, inputCharacters: 7, outputCharacters: 7, removedNodes: 0 },
};
export const descriptorFromSubpath: PageDescriptorFromSubpath = descriptor;
export const catalog: PageCatalog = {
  name: 'blog',
  listPages(context: CatalogContext): PageDescriptorFromSubpath[] {
    void context.siteUrl;
    return [{ pathname: '/blog/hello', lastModified: '2026-01-01T00:00:00.000Z' }];
  },
};
export const record: AeoPageRecord = {
  id: '/blog/hello',
  pathname: '/blog/hello',
  origin: 'https://example.com',
  locale: 'en',
  routePattern: '/blog/[slug]',
  rendering: 'on-demand',
  url: 'https://runtime.example/blog/hello',
  canonicalUrl: 'https://example.com/blog/hello',
  markdownUrl: 'https://example.com/blog/hello.md',
  language: 'en',
  alternates: [
    { language: 'de', url: 'https://example.com/de/blog/hello' },
    { language: 'x-default', url: 'https://example.com/blog/hello' },
  ],
  metadata: {
    title: 'Hello',
    description: 'A post.',
    image: 'https://example.com/hello.jpg',
    canonicalSource: 'authored',
  },
  representations: { html: '<main>Hello</main>', markdown: '# Hello', plainText: 'Hello' },
  dates: { published: '2026-01-01T00:00:00.000Z', modified: '2026-01-02T00:00:00.000Z' },
  authors: [],
  entities: [{ '@type': 'BlogPosting', headline: 'Hello' }],
  directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
  mdHref: '/blog/hello.md',
  title: 'Hello',
  description: 'A post.',
  markdown: '# Hello',
  lastModified: '2026-01-02T00:00:00.000Z',
  aeoTokens: [],
  source: { kind: 'mdx', strategy: 'marker', path: 'src/pages/blog/hello.mdx', body: '# Hello', hash: 'sha256:value' },
  extraction: { strategy: 'mdx', selectedNodes: 1, inputCharacters: 7, outputCharacters: 7, removedNodes: 0 },
  diagnostics: [],
};
const { canonicalUrl: omittedCanonical, ...recordWithoutStableCanonical } = record;
void omittedCanonical;
export const recordWithOptionalCanonical: AeoPageRecord = {
  ...recordWithoutStableCanonical,
  metadata: { title: 'Hello' },
};
export const recordTokens: string[] = record.aeoTokens;
export const recordRendering: 'prerendered' | 'on-demand' = record.rendering;
export const recordDate: string | undefined = record.lastModified;
export const recordOrigin: string | undefined = record.origin;
export const recordLocale: string | undefined = record.locale;
export const fallbackRequestedLanguage: string | undefined = record.localeFallback?.requested;
export const includeKnownVersionLinks: boolean | undefined = record.versionLinks;
export const recordAlternateLanguage: string | undefined = record.alternates?.[0]?.language;
export const extraction: ExtractionDiagnostics | undefined = record.extraction;
export const auditCategory: AuditCategory = 'structured-data';
export const finding: Finding = {
  version: 1,
  ruleId: 'schema.invalid-id',
  severity: 'error',
  category: auditCategory,
  message: 'Example',
  file: 'index.html',
  location: { line: 1, column: 1 },
  deduction: 15,
};
export const auditReport: AuditReportV1 = {
  version: 1,
  tool: { name: 'astro-aeo', version: '1.4.0' },
  target: { kind: 'dist', value: 'dist' },
  summary: { errors: 1, warnings: 0, infos: 0, pagesChecked: 1 },
  scores: { rubric: 'astro-aeo-readiness-v1', overall: 97.86, categories: [{ category: auditCategory, score: 85, findings: 1 }] },
  findings: [finding],
};
export const auditRuleId: string = auditReport.findings[0].ruleId;
export const diagnostic: Diagnostic = { version: 1, code: 'example', severity: 'info', message: 'Example' };
export const extractionDefaults: string[] = DEFAULT_EXTRACTION.selectors;
export const extractedPromise: Promise<ExtractedDocument> = extractHtml('<main>Hello</main>');
export const extractedFromSubpath: Promise<ExtractedDocumentFromSubpath> = extractedPromise;
export const representation: Representation = { body: 'Answers\n', contentType: 'text/plain; charset=utf-8' };
export const artifact: Artifact = { claim: { id: 'answers', pathname: '/answers.txt', replace: true }, representation };
export const artifactOwner: ArtifactOwner = { kind: 'plugin', name: 'consumer-plugin', claimId: 'answers' };

export const diagnosticsManifest: DiagnosticManifestV1 = {
  version: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  pages: [{ pathname: '/blog/hello', source: 'marker', sourcePath: 'src/pages/blog/hello.mdx', diagnostics: [] }],
  diagnostics: [diagnostic],
};
export const corpusManifest: CorpusManifestV1 = {
  tokenizerFallback: { reason: 'count' },
  version: 1,
  origin: 'https://example.com',
  base: '/',
  tokenizer: { name: 'astro-aeo-approx', version: '1', approximate: true },
  locales: [{ origin: 'https://example.com', locale: 'en', language: 'en', canonicalArtifact: '/en/llms.txt' }],
  pages: [{
    origin: 'https://example.com',
    id: '/blog/hello',
    canonicalUrl: 'https://example.com/blog/hello',
    markdownUrl: 'https://example.com/blog/hello.md',
    locale: 'en',
    language: 'en',
    section: 'Blog',
    tokenCount: 3,
    hash: 'sha256:page',
    sourceStrategy: 'marker',
    chunks: ['/en/llms/blog-0001.txt'],
  }, {
    // A page with no Markdown companion. The manifest emits null here, so the
    // declaration has to let a consumer read it back.
    origin: 'https://example.com',
    id: '/blog/no-companion',
    canonicalUrl: 'https://example.com/blog/no-companion',
    markdownUrl: null,
    locale: 'en',
    language: 'en',
    section: 'Blog',
    tokenCount: null,
    hash: null,
    sourceStrategy: 'rendered',
    chunks: [],
  }],
  artifacts: [{
    origin: 'https://example.com',
    pathname: '/en/llms.txt',
    kind: 'index',
    locale: 'en',
    section: null,
    part: null,
    tokenCount: 3,
    hash: 'sha256:artifact',
    encoding: 'identity',
    sourcePathname: null,
  }],
};
export const indexNowStateManifest: IndexNowStateManifestV1 = {
  version: 1,
  origin: 'https://example.com',
  current: { digest: 'sha256:current', urls: [{ url: 'https://example.com/blog/hello', fingerprint: 'sha256:page' }] },
  acknowledged: { digest: 'sha256:acknowledged', urls: [] },
  digest: 'sha256:state',
};
export const ownershipManifest: ArtifactOwnershipManifestV1 = {
  version: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  base: '/',
  outputRootId: 'sha256:output',
  artifacts: [
    {
      pathname: '/answers.txt',
      status: 'emitted',
      owner: { kind: 'plugin', name: 'consumer-plugin', claimId: 'answers' },
      outputPath: 'answers.txt',
      representation: { contentType: 'text/plain; charset=utf-8', byteLength: 8, etag: '"hash"' },
      replacedOwners: [{ kind: 'public-file' }],
    },
    {
      pathname: '/llms.txt',
      status: 'preserved',
      owner: { kind: 'core', name: 'llmsTxt' },
      blockingOwners: [{ kind: 'project-route', rendering: 'on-demand', routePattern: '/llms.txt' }],
    },
    {
      pathname: '/llms-full.txt',
      status: 'runtime',
      owner: { kind: 'core', name: 'llmsFullTxt' },
      replacedOwners: [{ kind: 'public-file' }],
    },
    {
      pathname: '/collision.txt',
      status: 'conflict',
      claimants: [{ owner: { kind: 'plugin', name: 'one' }, count: 2 }],
    },
    {
      pathname: '/schema/graph.jsonld',
      status: 'group-skipped',
      owner: { kind: 'core', name: 'schemaGraph' },
      group: 'schema-corpus',
      causedBy: ['/schema/schema-map.xml'],
    },
  ],
  groups: [{
    id: 'schema-corpus',
    mode: 'all-or-none',
    pathnames: ['/schema/graph.jsonld', '/schema/schema-map.xml'],
    status: 'skipped',
  }],
};

// The edge-safe schema subpath accepts schema-dts entities and preserves typed IDs.
type PersonEntity = Extract<Person, { '@type': 'Person' }>;
type WebPageEntity = Extract<WebPage, { '@type': 'WebPage' }>;
export const schemaPersonId = createId<PersonEntity>('https://example.com/#ada');
export const schemaPerson = createPerson({ '@id': schemaPersonId, name: 'Ada' });
export const schemaPersonRef: EntityReference<PersonEntity> = ref(schemaPerson);
export const relativeSchemaPerson = createPerson({ '@id': '#relative-person', name: 'Relative' });
export const relativeSchemaPersonRef: EntityReference<PersonEntity> = ref('#relative-person');
// @ts-expect-error Entity construction does not brand a relative or otherwise unvalidated ID.
export const unvalidatedSchemaPersonId: EntityId<PersonEntity> = relativeSchemaPerson['@id'];
export const schemaPageId = createId<WebPageEntity>('https://example.com/#page');
export const schemaPage = connect(
  createWebPage({ '@id': schemaPageId, name: 'Page' }),
  'author',
  schemaPersonRef,
);
export const schemaDataset: SchemaEntity = createEntity({ '@type': 'Dataset', name: 'Evidence' });
export const genericSchemaEntity: SchemaEntity = {
  '@type': 'Dataset',
  '@id': createId('https://example.com/#dataset'),
  name: 'Evidence',
};
export const genericSchemaReference: EntityReference = ref(genericSchemaEntity);
export const schemaGraph: AeoGraph = createGraph([schemaPage, schemaPerson, schemaDataset]);
export const schemaJson: string = serializeGraph(schemaGraph);
export const schemaId: EntityId = createId('https://example.com/#thing');
export const graphRole: GraphRole = 'mainEntity';
export const provenanceSource: GraphProvenanceSource = 'plugin';
export const graphProvenance: GraphProvenance = {
  source: provenanceSource,
  pointer: '/name',
  pathname: '/blog/hello',
  plugin: 'consumer-plugin',
};
export const graphEntryInput: GraphEntryInput = {
  entity: schemaPage,
  roles: ['page', graphRole],
  provenance: graphProvenance,
};
export const graphInput: GraphInput = graphEntryInput;
export const mergeOptions: GraphMergeOptions = { conflictPolicy: 'first' };
export const conflictPolicy: GraphConflictPolicy = 'error';
export const mergedGraph: AeoGraph = mergeGraph([schemaGraph, graphInput], mergeOptions);
export const deduplicatedGraph: AeoGraph = deduplicateGraph(mergedGraph, { conflictPolicy: 'last' });
export const validationOptions: GraphValidationOptions = {
  documentCanonical: 'https://example.com/blog/hello',
  siteUrl: new URL('https://example.com/'),
  knownEntityIds: ['https://example.com/#ada'],
  strictReferences: true,
};
export const validationResult: GraphValidationResult = validateGraph(deduplicatedGraph, validationOptions);
export const schemaValidationResult: SchemaValidationResult = validationResult;
export const graphEntry: GraphEntry = validationResult.graph.entries[0];
export const graphConflict: GraphConflict = {
  entityId: schemaId,
  pointer: '/name',
  policy: conflictPolicy,
  resolution: 'unresolved',
  first: [graphProvenance],
  incoming: [{ source: 'configuration' }],
};
export const graphFinding: GraphFinding = {
  version: 1,
  code: 'example-finding',
  severity: 'warning',
  message: 'Example finding.',
  entityId: schemaId,
};

// Every P0 builder is reachable from the published schema subpath.
export const p0Entities: SchemaEntity[] = [
  createWebSite({ name: 'Example' }),
  createWebPage({ name: 'Page' }),
  createPerson({ name: 'Ada' }),
  createOrganization({ name: 'Example' }),
  createArticle({ headline: 'Article' }),
  createBlogPosting({ headline: 'Post' }),
  createTechArticle({ headline: 'Install', proficiencyLevel: 'Beginner' }),
  createBreadcrumbList({ name: 'Breadcrumbs' }),
  createImageObject({ name: 'Image' }),
  createVideoObject({ name: 'Video' }),
  createProduct({ name: 'Product' }),
  createSoftwareApplication({ name: 'Application' }),
  createService({ name: 'Service' }),
  createOffer({ name: 'Offer' }),
  createFAQPage({ name: 'FAQ' }),
  createHowTo({ name: 'How to' }),
  createEvent({ name: 'Event' }),
  createLocalBusiness({ name: 'Business' }),
];

// createThing types any Schema.org type the way the named builders type theirs.
export const schemaBrand = createThing('Brand', { name: 'Example', logo: 'https://example.com/logo.png' });
export const schemaBrandName: SchemaEntity['name'] = schemaBrand.name;
export const thingEntities: SchemaEntity[] = [
  schemaBrand,
  createThing('SoftwareApplication', { name: 'App', applicationCategory: 'BusinessApplication' }),
  createThing('Organization', { name: 'Publisher', brand: { '@type': 'Brand', name: 'Example' } }),
];
// @ts-expect-error Brand defines no applicationCategory.
createThing('Brand', { name: 'Example', applicationCategory: 'BusinessApplication' });
// @ts-expect-error SoftwareApplication defines no brand.
createThing('SoftwareApplication', { name: 'App', brand: { '@type': 'Brand', name: 'Example' } });
// @ts-expect-error createThing owns @type.
createThing('Brand', { '@type': 'Organization', name: 'Example' });
// @ts-expect-error createThing owns no @context either.
createThing('Brand', { '@context': 'https://schema.org', name: 'Example' });
// @ts-expect-error Spaceship is no Schema.org type.
createThing('Spaceship', { name: 'Example' });
// A list of two or more types takes a property any of them defines, and keeps the caller's order.
export const powerbeat = createThing(['SoftwareApplication', 'Product'], {
  name: 'Powerbeat',
  operatingSystem: 'iOS',
  brand: ref(createOrganization({ '@id': 'https://example.com/#organization', name: 'Example' })),
});
export const powerbeatTypes: readonly ['SoftwareApplication', 'Product'] = powerbeat['@type'];
export const thingWithTypes: SchemaEntity = powerbeat;
export const typeNames: SchemaTypeNames = ['LocalBusiness', 'Organization'];
export const typeName: SchemaTypeName = 'Brand';
export const businessAndOrganization: SchemaEntityOf<ThingOf<['LocalBusiness', 'Organization']>> = createThing(['LocalBusiness', 'Organization'], { name: 'Shop', brand: { '@type': 'Brand', name: 'Example' } });
export const threeTypes: SchemaEntityOf<MultiTypeEntity<['SoftwareApplication', 'Product', 'CreativeWork']>> = createThing(['SoftwareApplication', 'Product', 'CreativeWork'], { name: 'Powerbeat', abstract: 'Training app' });
// @ts-expect-error Neither SoftwareApplication nor Product defines notAProperty.
createThing(['SoftwareApplication', 'Product'], { name: 'Powerbeat', notAProperty: 1 });
// @ts-expect-error A list names one type at most once.
createThing(['Product', 'Product'], { name: 'Powerbeat' });
// @ts-expect-error A list of one name is no list of types; pass the name itself.
createThing(['Product'], { name: 'Powerbeat' });
// @ts-expect-error Every name in the list is a Schema.org type.
createThing(['Product', 'Spaceship'], { name: 'Powerbeat' });
// @ts-expect-error The builder owns @type for a list too.
createThing(['SoftwareApplication', 'Product'], { '@type': 'Product', name: 'Powerbeat' });
// @ts-expect-error A named builder checks its properties too.
createPerson({ name: 'Ada', applicationCategory: 'BusinessApplication' });

export const frozenPluginValue: ImmutablePluginValue<PluginEnvelope> = {
  count: 1,
  nested: { enabled: true },
};

// Negative assertions: these must stay errors, or the types have gone loose.
export const unknownOption: AstroAeoConfig = {
  // @ts-expect-error not a real option
  notAnOption: true,
};
// @ts-expect-error entityType is a closed union
export const badEntity: EntityType = 'Spaceship';
// @ts-expect-error site.profile.entityType is a closed union
export const badProfileEntity: AstroAeoConfig = { site: { profile: { entityType: 'Spaceship' } } };
// @ts-expect-error `contact` was not carried into the canonical profile, only `email`
export const noProfileContact: AstroAeoConfig = { site: { profile: { contact: 'hi@x.com' } } };
// @ts-expect-error pages.include is a string array, not a single glob
export const badInclude: AstroAeoConfig = { pages: { include: '/blog/**' } };
// @ts-expect-error pages.devDynamicDiscovery is a closed union
export const badDynamicDiscovery: AstroAeoConfig = { pages: { devDynamicDiscovery: 'reload' } };
// @ts-expect-error markdown.alternateLink is a closed union
export const badAlternate: AstroAeoConfig = { markdown: { alternateLink: 'sometimes' } };
// @ts-expect-error markdown.negotiation is a closed union
export const badNegotiation: AstroAeoConfig = { markdown: { negotiation: 'maybe' } };
// @ts-expect-error extraction selectors are an array of strings, not one string
export const badSelectors: AstroAeoConfig = { markdown: { extraction: { selectors: 'main' } } };
// @ts-expect-error `linkTag` was renamed to `alternateLink` in the canonical block
export const noMarkdownLinkTag: AstroAeoConfig = { markdown: { linkTag: 'auto' } };
// @ts-expect-error corpus.full.mode is a closed union
export const badCorpusMode: AstroAeoConfig = { corpus: { full: { mode: 'everything' } } };
// @ts-expect-error `showLastmod` was renamed to `showLastModified` in the canonical block
export const noShowLastmod: AstroAeoConfig = { corpus: { index: { showLastmod: true } } };
// @ts-expect-error runtime maxPages is a number or the explicit unlimited sentinel
export const badRuntimePages: AstroAeoConfig = { corpus: { runtime: { maxPages: 'many' } } };
// @ts-expect-error discovery.sitemap.mode is a closed union
export const badSitemapMode: AstroAeoConfig = { discovery: { sitemap: { mode: 'on' } } };
// @ts-expect-error schema builders own their exact @type
export const badPerson = createPerson({ '@type': 'Organization', name: 'Wrong' });
// @ts-expect-error sitemapPolicy is resolved-only and has no public counterpart
export const noPublicPolicy: AstroAeoConfig = { discovery: { robots: { sitemapPolicy: 'auto' } } };
// @ts-expect-error i18n.indexes is a closed topology union
export const badI18nIndexes: AstroAeoConfig = { i18n: { indexes: 'everywhere' } };
// @ts-expect-error chunking supports the section strategy only
export const badChunkStrategy: AstroAeoConfig = { corpus: { chunks: { by: 'page' } } };
// @ts-expect-error literal IndexNow keys are not accepted
export const literalIndexNowKey: AstroAeoConfig = { discovery: { indexNow: { key: { source: 'literal', value: 'secret' } } } };
// @ts-expect-error Content Signals require all three booleans
export const incompleteSignals: AstroAeoConfig = { discovery: { robots: { contentSignals: { search: true, aiInput: false } } } };
// @ts-expect-error analytics cannot collect or hash IP addresses
export const noIdentifyingAnalytics: AstroAeoConfig = { analytics: { privacy: { ip: 'hash' } } };
// @ts-expect-error artifact replacements are exact pathname arrays, never globs as a scalar
export const badReplacementType: AstroAeoConfig = { artifacts: { replace: '/**' } };
// @ts-expect-error schema.infer is a closed 1.2 role union
export const badInference: AstroAeoConfig = { schema: { infer: ['organization'] } };
// @ts-expect-error renderer options must be strict JSON data
export const badRendererOptions: MarkdownRendererDescriptor = { module: './renderer.js', options: new Date() };
// @ts-expect-error plugin API v1 is the only published lifecycle version
export const badPluginVersion: AstroAeoPlugin = { name: 'future', apiVersion: 2, setup() {} };
// @ts-expect-error AeoHead canonicals must be URLs, not numeric request state
export const badHeadCanonical: AeoHeadProps = { canonical: 42 };
// @ts-expect-error AeoHead's component value must retain the same canonical prop contract
export const badInferredHeadCanonical: ComponentProps<typeof AeoHead> = { canonical: 42 };

// The content subpath: helpers return the same props and catalog contracts as `astro-aeo/page`.
import { contentDescriptor, contentPage, defineCmsAdapter, defineContentCatalog } from 'astro-aeo/content';
import type { CmsAdapter, CmsPage, ContentCatalogOptions } from 'astro-aeo/content';

export const contentProps: AeoPageProps = contentPage({ body: '# Hi' }, { version: 'v2' });
export const contentPageDescriptor: PageDescriptor = contentDescriptor({ body: '# Hi' }, { pathname: '/hi', version: 'v2' });
export const contentPageVersion: string | undefined = contentPageDescriptor.version;
const contentOptions: ContentCatalogOptions<{ slug: string }> = {
  entries: () => [{ slug: 'a' }],
  toPage: (entry) => (entry.slug ? { pathname: `/${entry.slug}` } : null),
};
export const contentCatalog: PageCatalog = defineContentCatalog(contentOptions);
const cmsPage: CmsPage = { id: 'record-1', pathname: '/cms/one', version: 'v2' };
const cmsAdapter: CmsAdapter = { name: 'sanity', listPages: async () => [cmsPage] };
export const cmsCatalog: PageCatalog = defineCmsAdapter(cmsAdapter);

// The Starlight subpath types load without Starlight installed.
import starlightAeo from 'astro-aeo/starlight';
import type { StarlightAeoOptions, StarlightAeoPlugin } from 'astro-aeo/starlight';

const starlightOptions: StarlightAeoOptions = {
  aeo: { markdown: { negotiation: 'response' } },
  links: { pagination: true, edit: false, source: { baseUrl: 'https://example.com/blob/main/' }, versions: true },
  versions: { current: 'v2', archived: ['v1', { version: 'v0', prefix: '0.9' }] },
  techArticle: true,
};
export const starlightPlugin: StarlightAeoPlugin = starlightAeo(starlightOptions);
export const starlightPluginName: string = starlightPlugin.name;

// The EmDash subpath types load without EmDash installed.
import emdashAeo, { emdashDefaults } from 'astro-aeo/emdash';
import type { EmDashAeoOptions } from 'astro-aeo/emdash';
import type { AstroIntegration } from 'astro';

const emdashOptions: EmDashAeoOptions = {
  aeo: { pages: { exclude: ['/search'] } },
  collections: {
    posts: { section: 'Blog' },
    customers: { section: { title: 'Customers', match: ['/customers/**'] } },
    legal: false,
  },
  taxonomies: { category: '/category/{slug}' },
  revalidate: 10,
  maxEntries: 1000,
};
export const emdashIntegration: AstroIntegration = emdashAeo(emdashOptions);
export const emdashConfig: AstroAeoConfig = emdashDefaults({ revalidate: false });
// @ts-expect-error revalidate is seconds or false.
emdashAeo({ revalidate: true });
// @ts-expect-error a collection is false or an options object.
emdashAeo({ collections: { posts: true } });

// Catalogs accept a request-time revalidate window.
export const revalidatingCatalogs: AstroAeoConfig = {
  pages: { catalogs: [{ module: './cms.js', revalidate: 10 }, { module: './fixed.js', revalidate: false }] },
};
export const resolvedRevalidate: number | false | undefined = resolvedCanonical.pages.catalogs[0]?.revalidate;

// The edge subpaths share one declaration file.
import { decideEdgeRepresentation, readEdgeManifest } from 'astro-aeo/edge';
import type { EdgeDecision, StaticEdgeManifestV1 } from 'astro-aeo/edge';
import { cloudflareEdge, createCloudflareHandler } from 'astro-aeo/edge/cloudflare';
import { createNetlifyHandler, netlifyEdge } from 'astro-aeo/edge/netlify';
import { createVercelHandler, vercelEdge } from 'astro-aeo/edge/vercel';
// @ts-expect-error Provider factories are not exported from the shared edge entry.
import { cloudflareEdge as absentFromBase } from 'astro-aeo/edge';
// @ts-expect-error Each provider subpath exposes only its own handler and plugin.
import { netlifyEdge as absentFromCloudflare } from 'astro-aeo/edge/cloudflare';

export const edgeManifest: StaticEdgeManifestV1 = {
  version: 1,
  provider: 'cloudflare',
  mode: 'response',
  base: '/',
  cacheControl: 'public, max-age=60',
  routes: [{ html: '/', markdown: '/index.md' }],
};
export const edgeDecision: EdgeDecision = decideEdgeRepresentation(
  new Request('https://example.com/'),
  readEdgeManifest(edgeManifest),
);
export const edgePlugins: AstroAeoPlugin[] = [cloudflareEdge(), netlifyEdge(), vercelEdge()];
export const edgeConfig: AstroAeoConfig = { markdown: { negotiation: 'response' }, plugins: [cloudflareEdge()] };
export const cloudflareOnRequest = createCloudflareHandler({ base: '/docs', assetsBinding: 'ASSETS' }).onRequest;
export const netlifyHandler: (request: Request, context: { next(request?: Request): Promise<Response> }) => Promise<Response> =
  createNetlifyHandler();
export const vercelMiddleware: (request: Request) => Promise<Response> = createVercelHandler({
  next: () => new Response(null),
  rewrite: () => new Response(null),
});

// 1.6 configuration contracts remain consumable on TypeScript 5.5.
export const featureConfiguration: AstroAeoConfig = {
  markdown: { cacheControl: 'public, max-age=60' },
  corpus: { versions: { current: 'v2', order: ['v1'] }, rag: { enabled: true, maxTokens: 512, publish: false } },
  analytics: { enabled: true, scope: 'agents', sampleRate: 0.5, strict: false,
    privacy: { ip: 'omit', query: 'omit', referrer: 'omit' },
    adapter: { type: 'webhook', url: 'https://events.example.com/', headers: { Authorization: { env: 'AEO_TOKEN', prefix: 'Bearer ' } } },
  },
};
export const recoveryPlugin: AstroAeoPlugin = {
  name: 'recoverable', apiVersion: 1, setup(api) {
    api.on('page:metadata', () => undefined, { recoverable: true, cache: { pure: true, version: '1' } });
    api.on('artifact:generate', () => undefined, { recoverable: true });
    api.on('rag:record', () => ({ action: 'drop' }));
  },
};
export function consumeFeatureConfiguration(config: ResolvedAstroAeoConfig) {
  const cacheControl: string | undefined = config.markdown.cacheControl;
  const version: string | undefined = config.corpus.versions?.current;
  const maxTokens: number = config.corpus.rag.maxTokens;
  const sampleRate: number = config.analytics.sampleRate;
  return { cacheControl, version, maxTokens, sampleRate };
}

export const privateSnapshot: AeoPageSnapshotV1 = {
  version: 1, buildDigest: 'sha256:example', inventoryComplete: true,
  pages: [{ pathname: '/guide', routePattern: '/[slug]', locale: 'en', version: null,
    components: { source: null, html: 'hash', markdown: 'hash', metadata: 'hash', graph: 'hash', directives: 'hash' } }],
  artifacts: [{ pathname: '/guide.md', status: 'emitted', owner: 'dotmd', etag: 'etag', byteLength: 12 }],
};
export const privateTrace: AeoProcessingTraceV1 = {
  version: 1, buildDigest: privateSnapshot.buildDigest, inventoryComplete: true, stages: [],
  pages: [{ pathname: '/guide', source: 'rendered', renderer: null, graphEntities: 0,
    graphProvenance: {}, htmlTransforms: [], diagnostics: {} }],
  artifacts: [], diagnostics: {}, cacheReasons: {},
};

// @ts-expect-error Profile override enablement is shared, never per-origin.
export const badOriginProfile: AstroAeoConfig = { site: { profile: { origins: { 'https://example.test': { enabled: true } } } } };

export const versionAlternate: import('astro-aeo').VersionPageAlternate = { kind: 'version', version: 'v1', url: 'https://example.com/v1/guide/' };
export const languageAlternate: import('astro-aeo').LanguagePageAlternate = { language: 'fr', url: 'https://example.com/fr/guide/' };
// @ts-expect-error Version alternatives cannot carry hreflang language identities.
export const mixedVersionAlternate: import('astro-aeo').PageAlternate = { kind: 'version', version: 'v1', language: 'en', url: 'https://example.com/v1/' };
export const contentVersionGroup: string | undefined = contentDescriptor({ body: '# Doc', data: { versionGroup: 'doc' } }, { pathname: '/doc' }).versionGroup;

import { createAnalytics, createWebhookSink, createOpenTelemetrySink } from 'astro-aeo/analytics';
import type { AnalyticsEventV1, AnalyticsAdapterModule } from 'astro-aeo/analytics';
export const analyticsObserver = createAnalytics({ enabled: true, base: '/docs', inventory: ['/docs/guide'],
  patterns: [{ pattern: /^\/docs\/users\/[^/]+$/, routePattern: '/docs/users/[id]' }],
  sink(event: Readonly<AnalyticsEventV1>) { const method: 'GET' | 'HEAD' = event.method; void method; },
});
export const runtimeWebhook = createWebhookSink({ url: 'https://events.example.test',
  headers: { Authorization: { env: 'EVENT_TOKEN', prefix: 'Bearer ' } }, secret: (name) => name === 'EVENT_TOKEN' ? 'runtime-only' : undefined });
export const otlpCounter = createOpenTelemetrySink({ endpoint: 'https://otel.example.test/v1/metrics' });
export const eventModule: AnalyticsAdapterModule = { apiVersion: 1, createSink(options) { void options; return (event) => { void event.pathKind; }; } };
// @ts-expect-error Observations cannot override privacy to collect IP addresses.
export const identifyingObserver = createAnalytics({ enabled: true, privacy: { ip: 'collect' } });
// @ts-expect-error Request methods remain bounded to observable public reads.
export const invalidEventMethod: AnalyticsEventV1['method'] = 'POST';
export const observedCloudflare = createCloudflareHandler({ analytics: analyticsObserver });
export const observedNetlify = createNetlifyHandler({ analytics: analyticsObserver });
export const observedVercel = createVercelHandler({ analytics: analyticsObserver, next: () => new Response(), rewrite: () => new Response(), waitUntil(work) { void work; } });

// RAG hook values infer the versioned contract without a generic annotation.
import type { RagRecordV1, RagIndexV1 } from 'astro-aeo';
export const ragPlugin: AstroAeoPlugin = { name: 'rag-labels', apiVersion: 1, setup(api) {
  api.on('rag:record', ({ value }) => {
    const tokens: number = value.tokenCount;
    const approximate: boolean = value.tokenizer.approximate;
    return { action: 'replace', value: { ...value, headings: [...value.headings],
      tokenizer: { ...value.tokenizer }, metadata: { ...value.metadata, measured: tokens, approximate } } };
  }, { cache: { pure: true, version: '1' }, recoverable: true });
} };
export function consumeRag(record: RagRecordV1, index: RagIndexV1) {
  const text: string = record.text;
  const incomplete: boolean = index.buildTimeIncomplete;
  // @ts-expect-error Nested metadata is not a flat RAG value.
  record.metadata.nested = { source: 'private' };
  return { text, incomplete, fallback: record.tokenizerFallback?.reason };
}

// Versioned read-only report contracts are available to downstream tooling.
import type { AnalyticsReportV1, ChangesReportV1, InspectReportV1, GraphReportV1,
  RagReportV1, AeoDataReportV1 } from 'astro-aeo';
declare const trafficV1: AnalyticsReportV1;
const observedTraffic: number = trafficV1.paths[0].observed;
const observedCoverage: 'observable-only' = trafficV1.disclosure.coverage;
declare const changesV1: ChangesReportV1;
const changeStatus: 'added' | 'changed' | 'removed' | 'unconfirmed-addition' | 'unconfirmed-removal' = changesV1.pages[0].status;
declare const inspectV1: InspectReportV1;
const inspectedHash: string = inspectV1.pages[0].snapshot.components.markdown;
declare const graphV1: GraphReportV1;
const graphLabel: string = graphV1.nodes[0].label;
declare const ragExportV1: RagReportV1;
const ragIncomplete: boolean = ragExportV1.buildTimeIncomplete;
const exportedRecordText: string = ragExportV1.records[0].text;
declare const snapshotV1: AeoPageSnapshotV1;
declare const traceV1: AeoProcessingTraceV1;
const evidenceDigests: string[] = [snapshotV1.buildDigest, traceV1.buildDigest];
const allReportsV1: AeoDataReportV1[] = [trafficV1, changesV1, inspectV1, graphV1, ragExportV1];
// @ts-expect-error Observations never expose visitor IP.
trafficV1.ip;
// @ts-expect-error Content-free snapshots do not carry source bodies.
snapshotV1.pages[0].sourceBody;
void [observedTraffic,observedCoverage,changeStatus,inspectedHash,graphLabel,ragIncomplete,exportedRecordText,evidenceDigests,allReportsV1];

// Readiness-v2 preserves the report envelope and makes evidence coverage explicit.
import type { AuditScores, AuditApplicability, AuditCrawlScope } from 'astro-aeo';
declare const readiness: AuditScores;
const readinessOverall: number | null = readiness.overall;
const readinessCoverage: AuditApplicability[] | undefined = readiness.applicability;
declare const auditedFinding: Finding;
const regionSource: 'rendered-html' | 'markdown' | undefined = auditedFinding.locationSource;
const regionEnd: number | undefined = auditedFinding.location?.endColumn;
declare const auditScope: AuditCrawlScope;
const discoveryCoverage: 'complete' | 'partial' | undefined = auditScope.discovery;
void [readinessOverall,readinessCoverage,regionSource,regionEnd,discoveryCoverage];
