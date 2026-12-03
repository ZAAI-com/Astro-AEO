// @ts-check
// The configuration-only artifacts: which path is an artifact, and robots and the domain profile.
import { isPotentialCorpusArtifactPath } from '../../corpus/corpus-artifacts.js';
import { buildRobotsTxt, rootLlmsAvailable } from '../../discovery/render-robots-txt.js';
import { buildDomainProfile } from '../../discovery/render-domain-profile.js';
import { matchesExactPathname } from '../../output/artifact-path.js';
import { effectiveSiteUrl } from './site.js';

/** @typedef {import('../serve.js').Runtime} Runtime */

/**
 * @param {string} pathname
 * @param {import('../../index.js').ResolvedAstroAeoConfig} config
 * @returns {'robots'|'domain-profile'|'llms'|'llms-full'|'corpus'|'schema-graph'|'schema-map'|null}
 */
export function artifactFor(pathname, config) {
  if (pathname === '/robots.txt' && config.discovery.robots.enabled) return 'robots';
  if (pathname === '/.well-known/domain-profile.json' && config.site.profile.enabled) {
    return 'domain-profile';
  }
  if (pathname === '/llms.txt' && isPotentialCorpusArtifactPath(pathname, config)) return 'llms';
  if (pathname === '/llms-full.txt' && isPotentialCorpusArtifactPath(pathname, config)) return 'llms-full';
  if (pathname.endsWith('.gz')) return null;
  if (isPotentialCorpusArtifactPath(pathname, config)) return 'corpus';
  if (config.schema.corpus.enabled && matchesExactPathname(pathname, config.schema.corpus.graphPath)) {
    return 'schema-graph';
  }
  if (config.schema.corpus.enabled && matchesExactPathname(pathname, config.schema.corpus.mapPath)) {
    return 'schema-map';
  }
  return null;
}

/**
 * @param {'robots'|'domain-profile'} kind
 * @param {Runtime} runtime
 * @param {{ sitemapAvailable?: boolean; origin?: string }} [opts]
 * @returns {{ body: string; contentType: string }}
 */
export function renderStandaloneArtifact(kind, runtime, opts = {}) {
  const { config, site } = runtime;
  const siteUrl = effectiveSiteUrl(runtime, opts.origin);
  if (kind === 'robots') {
    const policy = config.discovery.robots.sitemapPolicy;
    const available = opts.sitemapAvailable ?? policy === 'always';
    return {
      body: buildRobotsTxt(
        config,
        siteUrl,
        site.base,
        available,
        rootLlmsAvailable(config),
      ),
      contentType: 'text/plain; charset=utf-8',
    };
  }
  return {
    body: `${JSON.stringify(buildDomainProfile(config, siteUrl), null, 2)}\n`,
    contentType: 'application/json; charset=utf-8',
  };
}
