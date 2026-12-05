// @ts-check
import { renderSchemaCorpus, siteFindingLocations, validateCollectedSchemaGraphs } from '../../../graph/semantic/schema-corpus.js';
import { siteScopeUrl, stableCanonical } from '../../../base/shared/html/canonical.js';

/** @typedef {import('./context.js').BuildContext} BuildContext */

/**
 * Validate the collected page graphs across pages and, when the schema corpus
 * is on, write its graph and map (or reserve them for request time).
 * @param {BuildContext} ctx
 * @param {{ page: import('../../../entries/index.js').AeoPageRecord; graph: import('../../../entries/schema.js').AeoGraph }[]} semanticPages
 * @param {ReturnType<typeof import('./writer.js').createBuildWriter>} writer
 */
export function stageSchemaCorpus(ctx, semanticPages, writer) {
  const { config, env } = ctx;
  if (!config.schema.corpus.enabled && semanticPages.length > 0) {
    const stableSite = stableCanonical(env.siteUrl);
    if (stableSite) {
      ctx.diagnostics.push(
        ...validateCollectedSchemaGraphs(semanticPages, {
          siteUrl: siteScopeUrl(stableSite, env.base) ?? stableSite,
          strictReferences: config.schema.strictReferences,
        }),
      );
    }
  }

  if (config.schema.corpus.enabled && !env.runtimeCorpora) {
    const stableSite = stableCanonical(env.siteUrl);
    if (!stableSite) {
      ctx.diagnostics.push({
        version: 1,
        code: 'schema-corpus-canonical-missing',
        severity: 'error',
        message: 'The schema corpus requires a configured stable Astro site URL.',
      });
    } else {
      try {
        const graphPath = `${env.base || ''}${config.schema.corpus.graphPath}`;
        const scopeUrl = siteScopeUrl(stableSite, env.base) ?? stableSite;
        const corpus = renderSchemaCorpus(semanticPages, {
          graphUrl: new URL(graphPath, stableSite).href,
          siteUrl: scopeUrl,
          strictReferences: config.schema.strictReferences,
        });
        ctx.diagnostics.push(...corpus.diagnostics);
        writer.write({
          route: config.schema.corpus.graphPath,
          owner: { kind: 'core', name: 'schemaGraph' },
          representation: corpus.graph,
          group: 'astro-aeo/schema-corpus',
        });
        writer.write({
          route: config.schema.corpus.mapPath,
          owner: { kind: 'core', name: 'schemaMap' },
          representation: corpus.map,
          group: 'astro-aeo/schema-corpus',
        });
      } catch (error) {
        const findings = /** @type {any} */ (error)?.result?.findings;
        if (Array.isArray(findings) && findings.length > 0) {
          // The pointer and the conflicting page, never the entity ID.
          const locations = siteFindingLocations(findings, /** @type {any} */ (error).result.conflicts);
          ctx.diagnostics.push(
            ...findings.map((finding, index) => ({
              version: /** @type {const} */ (1),
              code: typeof finding.code === 'string' ? finding.code : 'schema-corpus-invalid',
              severity: finding.severity === 'warning' || finding.severity === 'info' ? finding.severity : /** @type {const} */ ('error'),
              message: typeof finding.message === 'string' ? finding.message : 'The semantic corpus pair failed cross-page validation and was omitted.',
              ...locations[index],
            })),
          );
        } else {
          ctx.diagnostics.push({
            version: 1,
            code: 'schema-corpus-invalid',
            severity: 'error',
            message: 'The semantic corpus pair failed cross-page validation and was omitted.',
          });
        }
      }
    }
  } else if (config.schema.corpus.enabled) {
    writer.write({
      route: config.schema.corpus.graphPath,
      owner: { kind: 'core', name: 'schemaGraph' },
      runtime: true,
      group: 'astro-aeo/schema-corpus',
    });
    writer.write({
      route: config.schema.corpus.mapPath,
      owner: { kind: 'core', name: 'schemaMap' },
      runtime: true,
      group: 'astro-aeo/schema-corpus',
    });
  }
}
