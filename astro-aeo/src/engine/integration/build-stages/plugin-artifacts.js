// @ts-check
import { isRepresentation } from '../../../request/plugins/plugin-validation.js';

/** @param {unknown} value @param {{ id: string; pathname: string; replace?: boolean }} expected */
function isArtifactEnvelope(value, expected) {
  const candidate = /** @type {any} */ (value);
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      candidate.claim?.id === expected.id &&
      candidate.claim?.pathname === expected.pathname &&
      candidate.claim?.replace === expected.replace &&
      candidate.representation &&
      typeof candidate.representation.body === 'string' &&
      typeof candidate.representation.contentType === 'string',
  );
}

/** @param {{ plugin: string; pathname: string }} claim @returns {import('../../../entries/index.js').Diagnostic} */
function missingRepresentation(claim) {
  return {
    version: 1,
    code: 'plugin-artifact-missing',
    severity: 'error',
    message: `Plugin "${claim.plugin}" did not produce a valid representation for its declared artifact.`,
    pathname: claim.pathname,
  };
}

/**
 * @param {Awaited<ReturnType<typeof import('../../../request/plugins/build/dispatcher.js').createPluginDispatcher>>} dispatcher
 * @param {import('../../../entries/index.js').AeoPageRecord[]} pages
 * @param {ReturnType<typeof import('../../../base/output/build/artifacts.js').createArtifactWriter>} writer
 * @param {import('../../../entries/index.js').Diagnostic[]} diagnostics
 * @param {boolean} runtimeOutput
 */
export async function emitPluginArtifacts(dispatcher, pages, writer, diagnostics, runtimeOutput) {
  const safePages = pages.map((page) => ({ id: page.id, pathname: page.pathname }));
  for (const claim of dispatcher.claims) {
    // A runtime claim is served again per request, which refuses a content type
    // that `isRepresentation` rejects, so the build holds it to the same check.
    const runtimeClaim = runtimeOutput && dispatcher.runtimeManifest.plugins.some((plugin) => plugin.name === claim.plugin && plugin.claims.some((candidate) => candidate.id === claim.id && candidate.pathname === claim.pathname));
    const generated = await dispatcher.run(
      'artifact:generate',
      {
        claim: { id: claim.id, pathname: claim.pathname, ...(claim.replace ? { replace: true } : {}) },
        pages: safePages,
        representation: null,
      },
      {
        mode: 'build',
        pathname: claim.pathname,
        validate: (value) => isArtifactEnvelope(value, claim),
      },
    );
    diagnostics.push(...generated.diagnostics);
    if (generated.isolated) continue;
    const representation = /** @type {any} */ (generated.value).representation;
    if (!representation || typeof representation.body !== 'string' || typeof representation.contentType !== 'string' || (runtimeClaim && !isRepresentation(representation))) {
      diagnostics.push(missingRepresentation(claim));
      continue;
    }
    const validated = await dispatcher.run(
      'artifact:validate',
      {
        claim: {
          id: claim.id,
          pathname: claim.pathname,
          ...(claim.replace ? { replace: true } : {}),
        },
        representation,
      },
      {
        mode: 'build',
        pathname: claim.pathname,
        validate: (value) => isArtifactEnvelope(value, claim),
      },
    );
    diagnostics.push(...validated.diagnostics);
    if (validated.isolated) continue;
    const validatedRepresentation = /** @type {any} */ (validated.value).representation;
    if (runtimeClaim && !isRepresentation(validatedRepresentation)) {
      diagnostics.push(missingRepresentation(claim));
      continue;
    }
    writer.write({
      route: claim.pathname,
      owner: { kind: 'plugin', name: claim.plugin, claimId: claim.id },
      replace: claim.replace,
      representation: validatedRepresentation,
      ...(runtimeClaim ? { runtime: true } : {}),
    });
  }
}

/**
 * Run the final public lifecycle stage after every ordinary artifact candidate
 * and HTML transform has been staged, but before the ownership writer applies
 * the validation threshold and commits any enrichment.
 * @param {Awaited<ReturnType<typeof import('../../../request/plugins/build/dispatcher.js').createPluginDispatcher>>} dispatcher
 * @param {import('../../../entries/index.js').AeoPageRecord[]} pages
 * @param {import('../../../entries/index.js').Diagnostic[]} diagnostics
 */
export async function runBuildComplete(dispatcher, pages, diagnostics) {
  const summary = await dispatcher.run(
    'build:complete',
    {
      pages: pages.length,
      artifactPaths: dispatcher.claims.map((claim) => claim.pathname).sort(),
      diagnostics: {
        error: diagnostics.filter((item) => item.severity === 'error').length,
        warning: diagnostics.filter((item) => item.severity === 'warning').length,
        info: diagnostics.filter((item) => item.severity === 'info').length,
      },
    },
    { mode: 'build' },
  );
  diagnostics.push(...summary.diagnostics);
  if (summary.isolated) {
    diagnostics.push({
      version: 1,
      code: 'plugin-build-complete-isolated',
      severity: 'error',
      message: 'A plugin isolated the pending build during build:complete.',
    });
  }
}
