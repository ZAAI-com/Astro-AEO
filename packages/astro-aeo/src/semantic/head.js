// @ts-check
// Head enrichment entry: `enrichHtmlHead`, marker reading and stripping, and the effective
// head page. Helpers live in `head-html.js`, `head-metadata.js` and `head-graph.js`.
import {
  authoredCanonical,
  configuredCanonical,
  siteScopeUrl,
  stableCanonical,
} from '../shared/html/canonical.js';
import { serializeGraph, validateGraph } from '../schema.js';
import {
  hasHtmlHead,
  htmlElementRanges,
  removeHtmlElements,
} from '../shared/html/html-head-ranges.js';
import {
  diagnostic,
  HEAD_MARKER_ATTRIBUTE,
  hasBooleanAttribute,
  insertBeforeHeadEnd,
  MANAGED_GRAPH_ATTRIBUTE,
} from './head-html.js';
import {
  applyExplicitMetadata,
  fillMissingMetadata,
  metadataDiagnostics,
} from './head-metadata.js';
import {
  graphFindings,
  graphInputs,
  inferredEntities,
  inspectAuthoredJsonLd,
  isInferenceEntry,
  matchingAuthoredEntity,
  normalizedCandidateId,
  subtractAuthoredFacts,
  withDefaultOrganizationId,
} from './head-graph.js';

export { HEAD_MARKER_MIME, HEAD_MARKER_ATTRIBUTE, MANAGED_GRAPH_ATTRIBUTE } from './head-html.js';

/**
 * Apply explicit AeoHead output or default graph enrichment through targeted
 * ranges. Existing JSON-LD scripts are inspected but never rewritten.
 *
 * @param {object} input
 * @param {string} input.html
 * @param {import('../index.js').AeoPageRecord} input.page
 * @param {import('../index.js').ResolvedAstroAeoConfig} input.config
 * @param {{ siteUrl: string; base: string; trailingSlash: 'always'|'never'|'ignore' }} input.site
 * @param {boolean} [input.allowGlobal]
 * @param {boolean} [input.inspectAuthored]
 * @param {ReadonlyArray<{ name: string; item: string }> | null} [input.breadcrumbTrail]
 * @returns {{ html: string; page: import('../index.js').AeoPageRecord; graph: import('../schema.js').AeoGraph | null; authoredGraph: import('../schema.js').AeoGraph | null; normalizedGraph: import('../schema.js').AeoGraph | null; canonicalUrl?: string; diagnostics: import('../index.js').Diagnostic[]; explicit: boolean }}
 */
export function enrichHtmlHead({
  html,
  page,
  config,
  site,
  allowGlobal = true,
  inspectAuthored = false,
  breadcrumbTrail = null,
}) {
  const diagnostics = [];
  const markers = readHeadMarkers(html);
  const explicit = markers.values.length > 0;
  let output = removeHtmlElements(
    html,
    'script',
    ({ source }) =>
      hasBooleanAttribute(source, HEAD_MARKER_ATTRIBUTE) ||
      hasBooleanAttribute(source, MANAGED_GRAPH_ATTRIBUTE),
  );
  if (markers.invalid) {
    diagnostics.push(
      diagnostic(
        'aeo-head-invalid',
        'error',
        'AeoHead contained an invalid marker and was omitted.',
        page.pathname,
      ),
    );
  }
  if (markers.values.length > 1) {
    diagnostics.push(
      diagnostic(
        'aeo-head-multiple',
        'error',
        'Only one AeoHead may own a page; the first valid instance was used.',
        page.pathname,
      ),
    );
  }
  const head = markers.values[0];
  if (head && /** @type {any} */ (head).author !== undefined) {
    // The singular prop was removed in 2.0. Say so instead of silently dropping the author tags.
    diagnostics.push(
      diagnostic(
        'aeo-head-author-removed',
        'warning',
        'AeoHead `author` was removed in 2.0 and is ignored; use `authors`.',
        page.pathname,
      ),
    );
  }
  const hasHead = hasHtmlHead(output);
  if (!hasHead) {
    if (explicit || (allowGlobal && config.schema.autoInject)) {
      diagnostics.push(
        diagnostic(
          'managed-head-missing',
          'warning',
          'Managed metadata and graph output require a real <head> element.',
          page.pathname,
        ),
      );
    }
    return {
      html: output,
      page,
      graph: null,
      authoredGraph: null,
      normalizedGraph: null,
      diagnostics,
      explicit,
    };
  }

  const configured =
    page.metadata.canonicalSource === 'inferred'
      ? (stableCanonical(page.canonicalUrl) ?? configuredCanonical(site, page.pathname))
      : configuredCanonical(site, page.pathname);
  const authored = authoredCanonical(output, configured ?? stableCanonical(site.siteUrl));
  diagnostics.push(...metadataDiagnostics(output, page.pathname));
  const explicitCanonical =
    head?.canonical === undefined
      ? undefined
      : stableCanonical(head.canonical, configured ?? stableCanonical(site.siteUrl));
  if (head?.canonical !== undefined && !explicitCanonical && (authored.canonical || configured)) {
    diagnostics.push(
      diagnostic(
        'canonical-invalid',
        'warning',
        'AeoHead canonical must resolve to a stable public HTTP(S) URL.',
        page.pathname,
      ),
    );
  }
  if (authored.conflict && !explicitCanonical && configured) {
    diagnostics.push(
      diagnostic(
        'canonical-conflict',
        'warning',
        'Multiple authored canonical URLs conflict; the configured site canonical was used when available.',
        page.pathname,
      ),
    );
  }
  const canonicalUrl = explicitCanonical ?? authored.canonical ?? configured;
  const effectivePage = effectiveHeadPage(page, head, canonicalUrl, {
    authored: Boolean(explicitCanonical || authored.canonical),
    inferred: Boolean(!explicitCanonical && !authored.canonical && configured),
  });

  if (head)
    output = applyExplicitMetadata(output, head, canonicalUrl, site, diagnostics, page.pathname);
  if (config.metadata.fillMissing) {
    output = fillMissingMetadata(
      output,
      head,
      effectivePage,
      canonicalUrl,
      config.metadata.defaults,
      site,
    );
  }

  const globallyEligible = allowGlobal && config.schema.autoInject && page.directives.index;
  const graphRequested = explicit || globallyEligible;
  const corpusRequested = config.schema.corpus.enabled;
  if (!graphRequested && !corpusRequested && !inspectAuthored) {
    return {
      html: output,
      page: effectivePage,
      graph: null,
      authoredGraph: null,
      normalizedGraph: null,
      diagnostics,
      explicit,
      ...(canonicalUrl ? { canonicalUrl } : {}),
    };
  }
  if (!canonicalUrl) {
    diagnostics.push(
      diagnostic(
        'managed-graph-canonical-missing',
        'warning',
        'Astro-AEO skipped the managed graph because no stable canonical exists. Configure Astro site or pass AeoHead canonical.',
        page.pathname,
      ),
    );
    return {
      html: output,
      page: effectivePage,
      graph: null,
      authoredGraph: null,
      normalizedGraph: null,
      diagnostics,
      explicit,
    };
  }

  const validationSiteUrl = siteScopeUrl(site.siteUrl, site.base);
  const authoredGraph = inspectAuthoredJsonLd(output, page.pathname, {
    canonicalUrl,
    siteUrl: validationSiteUrl,
    severity: corpusRequested ? 'error' : 'warning',
  });
  diagnostics.push(...authoredGraph.diagnostics);
  if (!graphRequested && !corpusRequested) {
    return {
      html: output,
      page: effectivePage,
      graph: null,
      authoredGraph: authoredGraph.graph,
      normalizedGraph: authoredGraph.graph.entries.length > 0 ? authoredGraph.graph : null,
      canonicalUrl,
      diagnostics,
      explicit,
    };
  }
  const infer =
    head?.infer === false
      ? []
      : Array.isArray(head?.infer)
        ? head.infer.filter(
            (/** @type {unknown} */ value) =>
              typeof value === 'string' && ['website', 'webpage', 'breadcrumbs'].includes(value),
          )
        : config.schema.infer;
  const candidates = [
    ...graphInputs(head?.graph, { source: 'authored-head', pathname: page.pathname }),
    ...effectivePage.entities.map((entity) => ({
      entity,
      provenance: { source: 'authored-head', pathname: effectivePage.pathname },
    })),
    ...(graphRequested
      ? inferredEntities({
          page: effectivePage,
          html: output,
          config,
          site,
          canonicalUrl,
          infer,
          breadcrumbTrail,
        })
      : []),
  ];
  if (graphRequested && config.site.organization && typeof config.site.organization === 'object') {
    candidates.push({
      entity: withDefaultOrganizationId(config.site.organization, site),
      provenance: { source: 'configuration', pathname: effectivePage.pathname },
    });
  }
  const managed = candidates
    .map((entry) => {
      const entity = entry.entity;
      const byId =
        typeof entity?.['@id'] === 'string'
          ? /** @type {Map<string, Record<string, any>>} */ (authoredGraph.byId).get(
              normalizedCandidateId(entity['@id'], canonicalUrl),
            )
          : undefined;
      const semanticPrior = isInferenceEntry(entry)
        ? matchingAuthoredEntity(
            entity,
            authoredGraph.graph.entries.map((item) => item.entity),
            canonicalUrl,
            site.siteUrl,
          )
        : undefined;
      const prior = byId ?? semanticPrior;
      const candidate =
        semanticPrior && typeof semanticPrior['@id'] === 'string'
          ? { ...entity, '@id': semanticPrior['@id'] }
          : entity;
      const delta = subtractAuthoredFacts(candidate, prior);
      return delta ? { ...entry, entity: delta } : null;
    })
    .filter(Boolean);

  let graph = null;
  /** @type {import('../schema.js').AeoGraph | null} */
  let normalizedGraph = authoredGraph.graph;
  try {
    const managedResult = validateGraph(
      /** @type {import('../schema.js').GraphInput} */ (/** @type {unknown} */ (managed)),
      {
        documentCanonical: canonicalUrl,
        siteUrl: validationSiteUrl,
        strictReferences: false,
      },
    );
    if (!managedResult.valid) {
      diagnostics.push(...graphFindings(managedResult.findings, page.pathname));
      return {
        html: output,
        page: effectivePage,
        graph: null,
        authoredGraph: authoredGraph.graph,
        normalizedGraph,
        canonicalUrl,
        diagnostics,
        explicit,
      };
    }
    const combinedResult = validateGraph(
      [...authoredGraph.graph.entries, ...managedResult.graph.entries],
      {
        conflictPolicy: 'first',
        documentCanonical: canonicalUrl,
        siteUrl: validationSiteUrl,
        strictReferences: config.schema.strictReferences,
      },
    );
    diagnostics.push(...graphFindings(combinedResult.findings, page.pathname));
    if (!combinedResult.valid) {
      return {
        html: output,
        page: effectivePage,
        graph: null,
        authoredGraph: authoredGraph.graph,
        normalizedGraph,
        canonicalUrl,
        diagnostics,
        explicit,
      };
    }
    const managedGraph = managedResult.graph;
    normalizedGraph = combinedResult.graph.entries.length > 0 ? combinedResult.graph : null;
    if (graphRequested) {
      const serialized = serializeGraph(managedGraph, {
        documentCanonical: canonicalUrl,
        siteUrl: validationSiteUrl,
        // The validated combined graph above owns reference integrity. The
        // managed delta can reference unchanged authored nodes on this page.
        strictReferences: false,
      });
      const script = `<script type="application/ld+json" ${MANAGED_GRAPH_ATTRIBUTE}>${serialized}</script>`;
      output = insertBeforeHeadEnd(output, script);
      graph = managedGraph;
    }
  } catch {
    diagnostics.push(
      diagnostic(
        'managed-graph-invalid',
        'error',
        'The managed graph failed validation and was omitted.',
        page.pathname,
      ),
    );
    graph = null;
    normalizedGraph = authoredGraph.graph;
  }

  return {
    html: output,
    page: effectivePage,
    graph,
    authoredGraph: authoredGraph.graph,
    normalizedGraph,
    canonicalUrl,
    diagnostics,
    explicit,
  };
}

/** @param {string} html */
export function stripAeoHeadMarkers(html) {
  return removeHtmlElements(html, 'script', ({ source }) =>
    hasBooleanAttribute(source, HEAD_MARKER_ATTRIBUTE),
  );
}

/**
 * Keep the shared page record aligned with the explicit metadata that owns the
 * rendered head. Flat 1.x mirrors remain synchronized with their nested facts.
 * @param {import('../index.js').AeoPageRecord} page
 * @param {Record<string, any> | undefined} head
 * @param {string | undefined} canonicalUrl
 * @param {{ authored: boolean; inferred: boolean }} source
 */
function effectiveHeadPage(page, head, canonicalUrl, source) {
  const metadata = { ...page.metadata };
  if (typeof head?.title === 'string') metadata.title = head.title;
  if (typeof head?.description === 'string') metadata.description = head.description;
  if (canonicalUrl && source.authored) metadata.canonicalSource = 'authored';
  else if (canonicalUrl && source.inferred) metadata.canonicalSource = 'inferred';
  return {
    ...page,
    ...(canonicalUrl ? { canonicalUrl, url: canonicalUrl } : {}),
    ...(typeof head?.locale === 'string' ? { language: head.locale } : {}),
    metadata,
    title: metadata.title,
    description: metadata.description ?? '',
  };
}

/** @param {string} html */
function readHeadMarkers(html) {
  const values = [];
  let invalid = false;
  const markers = htmlElementRanges(html, 'script').filter(({ source }) =>
    hasBooleanAttribute(source, HEAD_MARKER_ATTRIBUTE),
  );
  for (const marker of markers) {
    try {
      const value = JSON.parse(marker.content);
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid = true;
      else values.push(value);
    } catch {
      invalid = true;
    }
  }
  return { values, invalid };
}
