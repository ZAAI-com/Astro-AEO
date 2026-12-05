// @ts-check
import { finalizeSitemapOutputs } from '../../discovery/sitemap/build/sitemap-finalize.js';
import { createArtifactWriter } from '../../base/output/build/artifacts.js';

/**
 * @param {ReturnType<typeof import('../config/config.js').resolveConfig>} config
 * @param {{ expected: boolean; siteUrl: string; base: string }} state
 * @param {() => { routePaths: Set<string>; routeMatchers: { pattern: RegExp; prerendered: boolean }[]; publicDir: URL | undefined; runtimeUrls?: Iterable<string> }} collisionInputs
 * @param {() => ReturnType<typeof createArtifactWriter> | undefined} retainedWriter
 * @param {(diagnostic: import('../../entries/index.js').Diagnostic) => void} [onDiagnostic]
 * @returns {import('astro').AstroIntegration}
 */
export function sitemapFinalizerIntegration(config, state, collisionInputs, retainedWriter, onDiagnostic) {
  return {
    name: 'astro-aeo/sitemap-finalizer',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const retained = retainedWriter();
        try {
          const inputs = collisionInputs();
          const writer =
            retained ??
            createArtifactWriter({
              distDir: dir,
              logger,
              routePaths: inputs.routePaths,
              routeMatchers: inputs.routeMatchers,
              publicDir: inputs.publicDir,
            });
          finalizeSitemapOutputs(dir, config, {
            siteUrl: state.siteUrl,
            base: state.base,
            sitemapExpected: state.expected,
            logger,
            ...inputs,
            writer,
            onDiagnostic,
          });
          writer.report();
        } catch (error) {
          // A throw before the commit leaves the build's markers and locks behind:
          // abort applies the staged redactions and settles. A writer that already
          // committed or failed in report() has settled, so abort changes nothing.
          try {
            retained?.abort?.(error);
          } catch {
            // abort always rethrows; the original error is the one Astro reports.
          }
          throw error;
        }
      },
    },
  };
}
