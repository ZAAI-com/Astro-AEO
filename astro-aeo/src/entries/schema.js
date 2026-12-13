// @ts-check
// The public `astro-aeo/schema` entry, typed by the hand-written `schema.d.ts` beside it.
// The code lives in `./schema/`, layered as constants, json, entity, merge and validate;
// internal importers keep using this module so they see the declared types.
export {
  SchemaGraphError,
  createId,
  createEntity,
  ref,
  connect,
} from '../graph/schema/entity.js';
export { createGraph, mergeGraph, deduplicateGraph } from '../graph/schema/merge.js';
export { validateGraph, serializeGraph } from '../graph/schema/validate.js';
export {
  createWebSite,
  createWebPage,
  createPerson,
  createOrganization,
  createArticle,
  createBlogPosting,
  createTechArticle,
  createBreadcrumbList,
  createImageObject,
  createVideoObject,
  createProduct,
  createSoftwareApplication,
  createService,
  createOffer,
  createFAQPage,
  createHowTo,
  createEvent,
  createLocalBusiness,
  createThing,
} from '../graph/schema/entity.js';
