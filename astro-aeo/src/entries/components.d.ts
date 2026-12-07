import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import type { GraphInput, SchemaBuilderInput, ExactSchemaType, EntityReference, MultiTypeEntity, SchemaTypeName, SchemaTypeNames } from './schema.js';
import type { Product, SoftwareApplication, Review, ItemList, Dataset, ProfilePage, Service, LocalBusiness, Organization, ImageObject, JsonLdObject } from 'schema-dts';

/**
 * Astro's metadata on a compiled component, without its internal render signature
 * `(result, props, slots)`: a component type that kept that signature would let `astro check`
 * accept any props, because the signature takes `any` where the props go.
 */
type AstroComponentMetadata = Pick<AstroComponentFactory, 'isAstroComponentFactory' | 'moduleId' | 'propagation'>;

/**
 * A component whose props `astro check` checks: the call shape Astro gives a `.astro` file's own
 * default export, plus Astro's component metadata. It is still assignable to `AstroComponentFactory`.
 */
type AstroComponentWithProps<Props> = ((props: Props) => any) & AstroComponentMetadata;

/** Selects checks only, not a guarantee of Google eligibility. Default: schema. */
export type SchemaEligibility = 'schema' | 'google';
export interface SchemaEligibilityProps {
  eligibility?: SchemaEligibility;
}

/**
 * Further Schema.org type names for a component's one entity, written after the component's own
 * type in `@type`, in this order. A name may not repeat, nor repeat the component's own type: `Own`
 * keeps that type out of the list, and a repeat inside the list is a type error when the list is
 * literal, written inline on the component or named as the props' type argument (any other list
 * throws a TypeError when the page renders).
 */
export type AdditionalSchemaTypes<Own extends SchemaTypeName = never> = readonly Exclude<SchemaTypeName, Own>[];

/**
 * The `entity` input of a component whose own type is `Own` (the schema-dts leaf `Leaf`) and whose
 * further types are `Extra`. A literal list such as `['Product']` widens it to the properties any of
 * the types defines, and to `never` when a name repeats; any other list keeps the own type alone.
 */
type AdditionalTypesEntity<Own extends SchemaTypeName, Leaf extends JsonLdObject, Extra extends AdditionalSchemaTypes> = Extra extends readonly [SchemaTypeName, ...SchemaTypeName[]]
  ? number extends Extra['length']
    ? SchemaBuilderInput<Leaf>
    : readonly [Own, ...Extra] extends infer Names extends SchemaTypeNames
      ? SchemaBuilderInput<MultiTypeEntity<Names>>
      : never
  : SchemaBuilderInput<Leaf>;
export interface ProductJsonLdProps<Extra extends AdditionalSchemaTypes<'Product'> = AdditionalSchemaTypes<'Product'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'Product', ExactSchemaType<Product, 'Product'>, Extra>;
  /** Further types after `Product`, in this order. A literal list, inline on the component or named as the type argument of `ProductJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
export interface SoftwareApplicationJsonLdProps<Extra extends AdditionalSchemaTypes<'SoftwareApplication'> = AdditionalSchemaTypes<'SoftwareApplication'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'SoftwareApplication', ExactSchemaType<SoftwareApplication, 'SoftwareApplication'>, Extra>;
  /** Further types after `SoftwareApplication`, in this order. A literal list, inline on the component or named as the type argument of `SoftwareApplicationJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
export interface ReviewJsonLdProps<Extra extends AdditionalSchemaTypes<'Review'> = AdditionalSchemaTypes<'Review'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'Review', ExactSchemaType<Review, 'Review'>, Extra>;
  /** Further types after `Review`, in this order. A literal list, inline on the component or named as the type argument of `ReviewJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
export interface ItemListJsonLdProps extends SchemaEligibilityProps {
  entity: SchemaBuilderInput<ExactSchemaType<ItemList, 'ItemList'>>;
}
export interface DatasetJsonLdProps<Extra extends AdditionalSchemaTypes<'Dataset'> = AdditionalSchemaTypes<'Dataset'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'Dataset', ExactSchemaType<Dataset, 'Dataset'>, Extra>;
  /** Further types after `Dataset`, in this order. A literal list, inline on the component or named as the type argument of `DatasetJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
export interface ProfilePageJsonLdProps extends SchemaEligibilityProps {
  entity: SchemaBuilderInput<ExactSchemaType<ProfilePage, 'ProfilePage'>>;
}
export interface ServiceJsonLdProps<Extra extends AdditionalSchemaTypes<'Service'> = AdditionalSchemaTypes<'Service'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'Service', ExactSchemaType<Service, 'Service'>, Extra>;
  /** Further types after `Service`, in this order. A literal list, inline on the component or named as the type argument of `ServiceJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
export interface LocalBusinessJsonLdProps<Extra extends AdditionalSchemaTypes<'LocalBusiness'> = AdditionalSchemaTypes<'LocalBusiness'>> extends SchemaEligibilityProps {
  entity: AdditionalTypesEntity<'LocalBusiness', ExactSchemaType<LocalBusiness, 'LocalBusiness'>, Extra>;
  /** Further types after `LocalBusiness`, in this order. A literal list, inline on the component or named as the type argument of `LocalBusinessJsonLdProps`, widens `entity` to their properties. */
  additionalTypes?: Extra;
}
/*
 * The components below infer `additionalTypes` as a literal list (the `const` type parameter), so
 * `<SoftwareApplicationJsonLd additionalTypes={['Product']} entity={{ name, brand }} />` passes
 * `astro check` and the same `brand` without the list fails.
 */
export declare const ProductJsonLd: (<const Extra extends AdditionalSchemaTypes<'Product'> = AdditionalSchemaTypes<'Product'>>(props: ProductJsonLdProps<Extra>) => any) & AstroComponentMetadata;
export declare const SoftwareApplicationJsonLd: (<const Extra extends AdditionalSchemaTypes<'SoftwareApplication'> = AdditionalSchemaTypes<'SoftwareApplication'>>(props: SoftwareApplicationJsonLdProps<Extra>) => any) & AstroComponentMetadata;
export declare const ReviewJsonLd: (<const Extra extends AdditionalSchemaTypes<'Review'> = AdditionalSchemaTypes<'Review'>>(props: ReviewJsonLdProps<Extra>) => any) & AstroComponentMetadata;
export declare const ItemListJsonLd: AstroComponentWithProps<ItemListJsonLdProps>;
export declare const DatasetJsonLd: (<const Extra extends AdditionalSchemaTypes<'Dataset'> = AdditionalSchemaTypes<'Dataset'>>(props: DatasetJsonLdProps<Extra>) => any) & AstroComponentMetadata;
export declare const ProfilePageJsonLd: AstroComponentWithProps<ProfilePageJsonLdProps>;
export declare const ServiceJsonLd: (<const Extra extends AdditionalSchemaTypes<'Service'> = AdditionalSchemaTypes<'Service'>>(props: ServiceJsonLdProps<Extra>) => any) & AstroComponentMetadata;
export declare const LocalBusinessJsonLd: (<const Extra extends AdditionalSchemaTypes<'LocalBusiness'> = AdditionalSchemaTypes<'LocalBusiness'>>(props: LocalBusinessJsonLdProps<Extra>) => any) & AstroComponentMetadata;

export type AeoHeadUrl = string | URL;

export interface AeoOpenGraphImage {
  url: AeoHeadUrl;
  secureUrl?: AeoHeadUrl;
  type?: string;
  width?: number;
  height?: number;
  alt?: string;
}

export interface AeoOpenGraphMetadata {
  type?: string;
  title?: string;
  description?: string;
  url?: AeoHeadUrl;
  siteName?: string;
  images?: AeoHeadUrl | AeoOpenGraphImage | readonly (AeoHeadUrl | AeoOpenGraphImage)[];
  localeAlternates?: readonly string[];
}

export interface AeoTwitterMetadata {
  card: 'summary' | 'summary_large_image' | 'player' | 'app';
  site?: string;
  siteId?: string;
  creator?: string;
  creatorId?: string;
  title?: string;
  description?: string;
  image?: AeoHeadUrl;
  imageAlt?: string;
  player?: { url: AeoHeadUrl; width: number; height: number; stream?: AeoHeadUrl };
  apps?: readonly { platform: 'iphone' | 'ipad' | 'googleplay'; name: string; id: string; url?: AeoHeadUrl }[];
}

export interface AeoHeadProps {
  title?: string;
  description?: string;
  canonical?: AeoHeadUrl;
  robots?: string | readonly string[];
  openGraph?: AeoOpenGraphMetadata;
  twitter?: AeoTwitterMetadata;
  locale?: string;
  hreflang?: readonly { lang: string; href: AeoHeadUrl }[];
  feeds?: readonly { href: AeoHeadUrl; type: string; title?: string }[];
  pagination?: { previous?: AeoHeadUrl; next?: AeoHeadUrl };
  markdownAlternate?: AeoHeadUrl | { href: AeoHeadUrl; title?: string };
  themeColor?: string | { color: string; media?: string } | readonly { color: string; media?: string }[];
  /** Preferred plural spelling. */
  authors?: string | { name: string; url?: AeoHeadUrl } | readonly (string | { name: string; url?: AeoHeadUrl })[];
  graph?: GraphInput;
  /** Undefined inherits schema.infer; false disables inference for this page. */
  infer?: false | readonly ('website' | 'webpage' | 'breadcrumbs')[];
}

export declare const AeoHead: AstroComponentWithProps<AeoHeadProps>;

export interface FaqItem {
  question: string;
  answer: string;
}
export interface FaqJsonLdProps extends SchemaEligibilityProps {
  items: FaqItem[];
  /**
   * Stable `@id` for the FAQPage, so the schema graph and map can list it instead
   * of reporting an anonymous entity. A page-relative value such as `'#faq'`
   * resolves against the page URL on the configured `site`. A value that does not
   * parse, or that resolves to the page URL itself, is omitted. Default: none.
   */
  id?: string;
  inLanguage?: string;
}
export declare const FaqJsonLd: AstroComponentWithProps<FaqJsonLdProps>;

export interface HowToStep {
  name: string;
  text: string;
  url?: string;
  image?: string;
}
export interface HowToJsonLdProps extends SchemaEligibilityProps {
  name: string;
  description?: string;
  /** ISO 8601 duration, e.g. "PT5M". */
  totalTime?: string;
  steps: HowToStep[];
  inLanguage?: string;
}
export declare const HowToJsonLd: AstroComponentWithProps<HowToJsonLdProps>;

export interface Crumb {
  name: string;
  url: string;
}
export interface BreadcrumbJsonLdProps extends SchemaEligibilityProps {
  /** Explicit trail. Omit to auto-derive from the current URL. */
  items?: Crumb[];
  /** Override the humanized label for a given path segment. */
  labels?: Record<string, string>;
  /** Include the leading Home crumb. Default: true. */
  includeHome?: boolean;
}
export declare const BreadcrumbJsonLd: AstroComponentWithProps<BreadcrumbJsonLdProps>;

export interface OrganizationJsonLdProps extends SchemaEligibilityProps {
  name: string;
  /** Defaults to the Astro `site` URL. */
  url?: string;
  logo?: string;
  sameAs?: string[];
  contactEmail?: string;
  /** Further types after `Organization`, such as `['Brand']`. */
  additionalTypes?: AdditionalSchemaTypes<'Organization'>;
}
export declare const OrganizationJsonLd: AstroComponentWithProps<OrganizationJsonLdProps>;

export interface SpeakableJsonLdProps extends SchemaEligibilityProps {
  /** CSS selectors for the speakable regions. Default: ['main']. */
  cssSelector?: string | string[];
  /** Canonical URL. Defaults to the current page URL against `site`. */
  url?: string;
}
export declare const SpeakableJsonLd: AstroComponentWithProps<SpeakableJsonLdProps>;

export interface ArticleAuthor {
  name: string;
  url?: string;
  '@type'?: 'Person' | 'Organization';
  '@id'?: string;
  sameAs?: string | readonly string[];
}
export interface ArticleJsonLdProps extends SchemaEligibilityProps {
  headline: string;
  type?: 'Article' | 'BlogPosting' | 'TechArticle';
  /**
   * Google prefers an ISO 8601 datetime with an offset or `Z`. Bare Schema.org dates remain valid
   * but may trigger non-critical Rich Results warnings. Astro-AEO passes the value through unchanged
   * without normalization.
   */
  datePublished?: string;
  /**
   * Google prefers an ISO 8601 datetime with an offset or `Z`. Bare Schema.org dates remain valid
   * but may trigger non-critical Rich Results warnings. Astro-AEO passes the value through unchanged
   * without normalization.
   */
  dateModified?: string;
  /** A string is a Person name. */
  author?: string | ArticleAuthor | EntityReference | readonly (string | ArticleAuthor | EntityReference)[];
  publisher?: Organization | EntityReference;
  image?: string | readonly (string | ImageObject)[];
  keywords?: string | readonly string[];
  inLanguage?: string;
  description?: string;
  url?: string;
  /**
   * Further types after `type`, such as `['NewsArticle']`. Naming `type` itself again is not a type
   * error, because `type` varies: it throws a TypeError when the page renders.
   */
  additionalTypes?: AdditionalSchemaTypes;
}
export declare const ArticleJsonLd: AstroComponentWithProps<ArticleJsonLdProps>;

/**
 * Props for the `AeoPage` marker component. Every field is optional: supplying
 * none is the same as not rendering it. Build one with `defineAeoPage` from
 * `astro-aeo/page` rather than by hand.
 *
 * Note the name is shared with the `AeoPage` *type* exported from `astro-aeo`,
 * which is the page shape passed to section-rule predicates. They are different
 * modules; alias one if you import both in a single file.
 */
export interface AeoPageProps {
  /** Authored Markdown, used instead of extracting from the rendered HTML. */
  markdown?: string;
  title?: string;
  description?: string;
  image?: string;
  language?: string;
  /** Documentation version label, such as `v2`. */
  version?: string;
  versionGroup?: string;
  alternates?: import('./index.js').PageAlternate[];
  /** ISO date. */
  published?: string;
  /** ISO date. */
  lastModified?: string;
  /** Where the content came from, recorded in diagnostics. */
  sourcePath?: string;
  sourceKind?: 'markdown' | 'mdx' | 'astro' | 'cms' | 'rendered' | 'custom';
  authors?: import('./schema.js').EntityReference[];
  entities?: import('./schema.js').SchemaEntity[];
  directives?: Partial<{
    index: boolean;
    includeInLlms: boolean;
    includeInLlmsFull: boolean;
    generateMarkdown: boolean;
  }>;
}
export declare const AeoPage: AstroComponentWithProps<AeoPageProps>;
