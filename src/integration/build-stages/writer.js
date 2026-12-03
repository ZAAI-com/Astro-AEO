// @ts-check
import { createArtifactWriter } from '../../output/build/artifacts.js';
import { diagnosticsManifestPath, serializeDiagnosticsManifest } from '../../cache/diagnostics.js';
import { recommendedAuditDiagnostics } from '../../audit/build.js';
import { deploymentFactsPath, serializeDeploymentFacts } from '../../cache/deployment-facts.js';

/** @typedef {import('./context.js').BuildContext} BuildContext */

/**
 * Create the build's one artifact writer and stage the deployment facts and the
 * diagnostics manifest. The writer counts the diagnostics that exist when it is
 * created, so the caller must keep this call at its place in the sequence.
 * `getPages` is read when the writer commits, so it sees the final pages.
 * @param {BuildContext} ctx
 * @param {{
 *   getPages: () => import('./pages.js').BuildPages;
 *   writeManifest: (pages: import('./pages.js').BuildPages) => void;
 *   onSettled: () => void;
 *   staleDeletion: boolean;
 * }} options
 */
export function createBuildWriter(ctx, options) {
  const { config, env, dir, logger } = ctx;
  const { getPages, writeManifest, onSettled, staleDeletion } = options;
  // One writer for the whole build, so it can see every claim and report a
  // collision between two generators, a project route, or a public/ file.
  const writer = createArtifactWriter({
    distDir: dir,
    logger,
    routePaths: env.resolvedRoutePaths,
    routeMatchers: env.resolvedRouteMatchers,
    publicDir: env.publicDir,
    deferred: true,
    projectRoot: env.projectRoot,
    base: env.base,
    replacePaths: config.artifacts?.replace ?? [],
    diagnostics: ctx.diagnostics,
    failOn: config.validation?.failOn ?? 'error',
    validationOnBuild: config.validation?.onBuild ?? 'artifacts',
    // Pulled only under `validation.onBuild: 'recommended'`, after every page is final.
    diagnosticsProvider: () => [
      ...getPages().flatMap((page) => page.diagnostics),
      ...recommendedAuditDiagnostics(getPages()),
    ],
    onDiagnostics: () => writeManifest(getPages()),
    onSettled,
    staleDeletion,
  });
  if (env.projectRoot) {
    /** @type {any} */ (writer).stagePrivateWrite?.(
      deploymentFactsPath(env.projectRoot),
      () =>
        serializeDeploymentFacts({
          output: env.serverOutput ? 'server' : 'static',
          adapter: env.adapterName ?? null,
          base: env.base,
          buildFormat: env.buildFormat,
          trailingSlash: env.trailingSlash,
          negotiation: config.markdown.enabled ? config.markdown.negotiation : 'off',
          edgeProvider: env.edgeProvider ?? null,
          ownership:
            /** @type {any} */ (writer).ledgerArtifacts?.() ??
            /** @type {any} */ (writer).resolve?.().manifestEntries ??
            [],
        }),
      { mode: 0o600, confineTo: env.projectRoot },
    );
  }
  /** @type {any} */ (writer).stagePrivateWrite?.(
    diagnosticsManifestPath(env.projectRoot),
    () => serializeDiagnosticsManifest(getPages(), ctx.diagnostics),
    { mode: 0o600, confineTo: env.projectRoot },
  );
  return writer;
}
