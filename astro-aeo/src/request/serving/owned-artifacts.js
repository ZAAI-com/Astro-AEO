// @ts-check
import { matchesExactPathname } from '../../base/output/artifact-path.js';
import { isPotentialCorpusArtifactPath } from '../../content/corpus/corpus-artifacts.js';
import { isSitemapAliasPathname } from '../../discovery/sitemap/sitemap-alias-name.js';

/**
 * @param {string} pathname
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @returns {boolean}
 */
export function isOwnedArtifactPath(pathname, config) {
  if (isPotentialCorpusArtifactPath(pathname, config)) return true;
  if (pathname === '/robots.txt' && config.discovery.robots.enabled) return true;
  if (pathname === '/.well-known/astro-aeo-indexnow-v1.json' && config.discovery.indexNow.enabled && config.discovery.indexNow.state === 'public') return true;
  if (pathname === '/.well-known/domain-profile.json' && config.site.profile.enabled) return true;
  if (config.schema.corpus.enabled && (matchesExactPathname(pathname, config.schema.corpus.graphPath) || matchesExactPathname(pathname, config.schema.corpus.mapPath))) return true;
  // The alias writer refuses a name that is not a bare filename, so no such path is claimed.
  // A name with a space or a non-ASCII character is matched in its encoded spelling too.
  const aliasName = config.discovery.sitemap.alias.outputFilename;
  if (config.discovery.sitemap.mode !== 'disabled' && config.discovery.sitemap.alias.enabled && isSitemapAliasPathname(pathname, aliasName)) {
    return true;
  }
  return false;
}
