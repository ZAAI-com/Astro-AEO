// @ts-check
// Head graph inputs: AeoHead graph entries, inferred entities, breadcrumbs, inspection of
// authored JSON-LD, and the helpers that match managed entities against authored ones.
import { parseDocument } from '../shared/html/html-document.js';
import { stableCanonical } from '../shared/html/canonical.js';
import { createGraph, createId, validateGraph } from '../schema.js';
import { htmlElementRanges } from '../shared/html/html-head-ranges.js';
import { attr, diagnostic } from './head-html.js';

/** @param {string} value @param {string} canonical */
export function normalizedCandidateId(value, canonical) {
  try {
    return createId(value, canonical);
  } catch {
    return value;
  }
}

/** @param {unknown} input @returns {Record<string, any>[]} */
function graphEntities(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.flatMap(graphEntities);
  if (typeof input !== 'object') return [];
  if (Array.isArray(/** @type {any} */ (input).entries)) {
    return /** @type {any} */ (input).entries
      .map((/** @type {any} */ entry) => entry.entity)
      .filter(Boolean);
  }
  if (Array.isArray(/** @type {any} */ (input)['@graph']))
    return /** @type {any} */ (input)['@graph'];
  if (/** @type {any} */ (input).entity) return [/** @type {any} */ (input).entity];
  return [input];
}

/** Exact JSON pointers for the shapes accepted by graphEntities.
 * @param {any} input @param {string} [pointer]
 * @returns {{ entity: any; pointer: string }[]}
 */
function locatedGraphEntities(input, pointer = '') {
  if (!input || typeof input !== 'object') return [];
  if (Array.isArray(input))
    return input.flatMap((value, index) => locatedGraphEntities(value, `${pointer}/${index}`));
  if (Array.isArray(input.entries))
    return /** @type {any[]} */ (input.entries).flatMap((entry, index) =>
      entry?.entity
        ? [{ entity: entry.entity, pointer: `${pointer}/entries/${index}/entity` }]
        : [],
    );
  if (Array.isArray(input['@graph']))
    return /** @type {any[]} */ (input['@graph']).map((entity, index) => ({
      entity,
      pointer: `${pointer}/@graph/${index}`,
    }));
  return [{ entity: input.entity || input, pointer: input.entity ? `${pointer}/entity` : pointer }];
}

/**
 * Preserve public graph roles and provenance while assigning authored-head
 * provenance to raw entities supplied directly through AeoHead.
 * @param {unknown} input
 * @param {Record<string, any>} provenance
 * @returns {{ entity: Record<string, any>; roles?: unknown; provenance?: unknown }[]}
 */
export function graphInputs(input, provenance) {
  if (!input) return [];
  if (Array.isArray(input)) return input.flatMap((value) => graphInputs(value, provenance));
  if (typeof input !== 'object') return [];
  if (Array.isArray(/** @type {any} */ (input).entries)) {
    const entries = /** @type {any[]} */ (/** @type {any} */ (input).entries);
    return entries.flatMap((entry) =>
      entry?.entity && typeof entry.entity === 'object'
        ? [
            {
              entity: entry.entity,
              ...(entry.roles === undefined ? {} : { roles: entry.roles }),
              provenance: entry.provenance ?? provenance,
            },
          ]
        : [],
    );
  }
  if (Array.isArray(/** @type {any} */ (input)['@graph'])) {
    const entities = /** @type {any[]} */ (/** @type {any} */ (input)['@graph']);
    return entities.flatMap((entity) =>
      entity && typeof entity === 'object' && !Array.isArray(entity)
        ? [{ entity, provenance }]
        : [],
    );
  }
  if (/** @type {any} */ (input).entity) {
    const entry = /** @type {any} */ (input);
    return [
      {
        entity: entry.entity,
        ...(entry.roles === undefined ? {} : { roles: entry.roles }),
        provenance: entry.provenance ?? provenance,
      },
    ];
  }
  return [{ entity: /** @type {Record<string, any>} */ (input), provenance }];
}

/**
 * @param {object} input
 * @param {import('../index.js').AeoPageRecord} input.page
 * @param {string} input.html
 * @param {import('../index.js').ResolvedAstroAeoConfig} input.config
 * @param {{ siteUrl: string }} input.site
 * @param {string} input.canonicalUrl
 * @param {readonly string[]} input.infer
 * @param {ReadonlyArray<{ name: string; item: string }> | null} input.breadcrumbTrail
 */
export function inferredEntities({
  page,
  html,
  config,
  site,
  canonicalUrl,
  infer,
  breadcrumbTrail,
}) {
  const entities = [];
  const siteUrl = stableCanonical(site.siteUrl);
  // biome-ignore format: the formatter would move a JSDoc cast onto a wider expression
  const multilingual = (/** @type {any} */ (site).i18n?.locales?.length ?? 0) > 1;
  if (siteUrl && infer.includes('website')) {
    entities.push({
      entity: {
        '@id': `${siteUrl.replace(/\/$/, '')}/#website`,
        '@type': 'WebSite',
        url: siteUrl,
        ...(config.site.name ? { name: config.site.name } : {}),
        // One WebSite entity is shared by every page. On a multilingual site each page
        // would claim its own language for it, and the merged graph would conflict.
        // The language stays on each WebPage, where it is a fact about that page.
        ...(page.language && !multilingual ? { inLanguage: page.language } : {}),
      },
      roles: 'site',
      provenance: { source: 'inference', pathname: page.pathname },
    });
  }
  if (infer.includes('webpage')) {
    entities.push({
      entity: {
        '@id': `${canonicalUrl}#webpage`,
        '@type': 'WebPage',
        url: canonicalUrl,
        name: page.metadata.title,
        ...(page.metadata.description ? { description: page.metadata.description } : {}),
        ...(page.language ? { inLanguage: page.language } : {}),
      },
      roles: 'page',
      provenance: { source: 'inference', pathname: page.pathname },
    });
  }
  if (infer.includes('breadcrumbs')) {
    const breadcrumbs = breadcrumbEntity(html, canonicalUrl, breadcrumbTrail);
    if (breadcrumbs) {
      entities.push({
        entity: breadcrumbs,
        roles: 'breadcrumbs',
        provenance: { source: 'inference', pathname: page.pathname },
      });
    }
  }
  return entities;
}

/**
 * Linked markup is the stronger page-local evidence and always wins. A catalog
 * trail is considered only when that markup does not describe a complete
 * linked path to the current document.
 * @param {string} html
 * @param {string} canonical
 * @param {ReadonlyArray<{ name: string; item: string }> | null} catalogTrail
 */
function breadcrumbEntity(html, canonical, catalogTrail) {
  const document = parseDocument(html);
  const container = [...document.querySelectorAll('nav,[role="navigation"]')].find((element) =>
    /breadcrumb/i.test(element.getAttribute('aria-label') ?? element.getAttribute('class') ?? ''),
  );
  const links = container
    ? [...container.querySelectorAll('a[href]')]
        .map((linkElement) => ({
          name: (linkElement.textContent ?? '').replace(/\s+/g, ' ').trim(),
          item: stableCanonical(linkElement.getAttribute('href'), canonical),
        }))
        .filter((item) => item.name && item.item)
    : [];
  // A linked trail is complete only when it reaches the current document.
  // Unlinked current-page text and arbitrary ancestor links are not enough
  // evidence to manufacture the missing breadcrumb relationship.
  const finalItem = links.at(-1)?.item;
  if (links.length >= 2 && finalItem && sameDocument(finalItem, canonical)) {
    return breadcrumbList(canonical, /** @type {{ name: string; item: string }[]} */ (links));
  }

  /** @type {{ name: string; item: string }[]} */
  const catalog = [];
  for (const item of catalogTrail ?? []) {
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const canonicalItem = stableCanonical(item.item);
    if (name && canonicalItem) catalog.push({ name, item: canonicalItem });
  }
  const catalogCurrent = catalog.at(-1)?.item;
  if (catalog.length < 2 || !catalogCurrent || !sameDocument(catalogCurrent, canonical))
    return null;
  catalog[catalog.length - 1] = { name: catalog[catalog.length - 1].name, item: canonical };
  return breadcrumbList(canonical, catalog);
}

/** @param {string} canonical @param {{ name: string; item: string }[]} items */
function breadcrumbList(canonical, items) {
  return {
    '@id': `${canonical}#breadcrumbs`,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.item,
    })),
  };
}

/**
 * Parse authored JSON-LD without resolving or fetching contexts. Each valid
 * entity is normalized independently so one invalid third-party node cannot
 * discard the remaining authored graph.
 *
 * @param {string} html
 * @param {string} pathname
 * @param {{ canonicalUrl: string; siteUrl?: string; severity: 'warning'|'error' }} options
 */
export function inspectAuthoredJsonLd(html, pathname, options) {
  const entries = [];
  const diagnostics = [];
  const scripts = htmlElementRanges(html, 'script').filter(
    ({ source }) => attr(source, 'type')?.toLowerCase() === 'application/ld+json',
  );
  for (const script of scripts) {
    try {
      const entities = locatedGraphEntities(JSON.parse(script.content));
      for (const { entity, pointer } of entities) {
        try {
          if (!entity || typeof entity !== 'object' || Array.isArray(entity))
            throw new TypeError('Invalid JSON-LD entity');
          const withoutContext = Object.fromEntries(
            Object.entries(entity).filter(([key]) => key !== '@context'),
          );
          const result = validateGraph(
            [
              {
                entity: /** @type {any} */ (withoutContext),
                provenance: { source: 'authored-jsonld', pathname, pointer },
              },
            ],
            {
              documentCanonical: options.canonicalUrl,
              siteUrl: options.siteUrl,
              strictReferences: false,
            },
          );
          if (!result.valid) throw new TypeError('Invalid JSON-LD entity');
          entries.push(...result.graph.entries);
        } catch {
          diagnostics.push(
            diagnostic(
              'authored-jsonld-invalid',
              options.severity,
              'Invalid authored JSON-LD was omitted from Astro-AEO graph validation.',
              pathname,
            ),
          );
        }
      }
    } catch {
      diagnostics.push(
        diagnostic(
          'authored-jsonld-malformed',
          options.severity,
          'Malformed authored JSON-LD was omitted from Astro-AEO graph validation.',
          pathname,
        ),
      );
    }
  }
  const graph = createGraph(entries, { conflictPolicy: 'first' });
  const byId = new Map(
    graph.entries.flatMap(({ entity }) =>
      typeof entity['@id'] === 'string' ? [[entity['@id'], entity]] : [],
    ),
  );
  return { graph, byId, diagnostics };
}

/** @param {any} entity @param {Record<string, any> | undefined} prior */
export function subtractAuthoredFacts(entity, prior) {
  if (!entity || typeof entity !== 'object') return null;
  if (!prior) return entity;
  /** @type {Record<string, any>} */
  const output = {};
  for (const [key, value] of Object.entries(entity)) {
    // A managed delta still has to be a valid Schema.org node. Keep identity
    // and type while authored scripts continue to own every factual property.
    if (key === '@id' || key === '@type') output[key] = value;
    else if (!Object.prototype.hasOwnProperty.call(prior, key)) output[key] = value;
  }
  return Object.keys(output).some((key) => key !== '@id' && key !== '@type') ? output : null;
}

/** @param {{ provenance?: unknown }} entry */
export function isInferenceEntry(entry) {
  const values = Array.isArray(entry.provenance) ? entry.provenance : [entry.provenance];
  return values.some((value) => value && typeof value === 'object' && value.source === 'inference');
}

/**
 * Match only strong same-page/site evidence. Type alone is never enough for a
 * WebPage or WebSite, and URL segments are never promoted into breadcrumb facts.
 * @param {Record<string, any>} inferred
 * @param {Record<string, any>[]} authored
 * @param {string} canonical
 * @param {string} siteUrl
 */
export function matchingAuthoredEntity(inferred, authored, canonical, siteUrl) {
  const type = Array.isArray(inferred['@type']) ? inferred['@type'][0] : inferred['@type'];
  if (type === 'BreadcrumbList') {
    return authored.find((entity) => entityTypes(entity).includes('BreadcrumbList'));
  }
  if (type !== 'WebPage' && type !== 'WebSite') return undefined;
  const expected = type === 'WebPage' ? canonical : stableCanonical(siteUrl);
  if (!expected) return undefined;
  return authored.find((entity) => {
    if (!entityTypes(entity).includes(type)) return false;
    const authoredUrls = Array.isArray(entity.url) ? entity.url : [entity.url];
    if (
      authoredUrls.some((value) => {
        const authoredUrl = stableCanonical(value, expected);
        return Boolean(authoredUrl && sameDocument(authoredUrl, expected));
      })
    )
      return true;
    const authoredId = stableCanonical(entity['@id'], expected);
    return Boolean(authoredId && sameDocument(authoredId, expected));
  });
}

/** @param {Record<string, any>} entity */
function entityTypes(entity) {
  const values = Array.isArray(entity['@type']) ? entity['@type'] : [entity['@type']];
  return values.filter((value) => typeof value === 'string');
}

/** @param {string} left @param {string} right */
function sameDocument(left, right) {
  const a = new URL(left);
  const b = new URL(right);
  a.hash = '';
  b.hash = '';
  return a.href.replace(/\/$/, '') === b.href.replace(/\/$/, '');
}

/**
 * Preserve actionable graph codes and structural pointers without exposing
 * entity IDs, values, plugin payloads, or thrown objects.
 * @param {readonly import('../schema.js').GraphFinding[]} findings
 * @param {string} pathname
 * @returns {import('../index.js').Diagnostic[]}
 */
export function graphFindings(findings, pathname) {
  return findings.map((finding) => ({
    version: /** @type {const} */ (1),
    code: finding.code,
    severity: finding.severity,
    message: finding.message,
    pathname,
    ...(finding.pointer ? { details: { pointer: finding.pointer } } : {}),
  }));
}

/** @param {any} organization @param {{ siteUrl: string }} site */
export function withDefaultOrganizationId(organization, site) {
  if (organization['@id']) return organization;
  const stableSite = stableCanonical(site.siteUrl);
  return stableSite
    ? { ...organization, '@id': `${stableSite.replace(/\/$/, '')}/#organization` }
    : organization;
}
