// @ts-check
import { runCachedPluginStage } from '../../cache/stage-cache.js';

/** @typedef {import('../build-done.js').BuildEnv} BuildEnv */
/** @typedef {ReturnType<typeof createBuildContext>} BuildContext */

/**
 * The state every build stage shares, created once at the top of
 * `onBuildDoneLocked`. `diagnostics` is the build's one diagnostics array: the
 * same array as `env.diagnostics`, which `onBuildDone` creates when the caller
 * passed none. Stages append to it and never replace it. `trace` is append-only.
 *
 * @param {{
 *   config: import('../../index.js').ResolvedAstroAeoConfig;
 *   env: BuildEnv;
 *   dir: URL;
 *   logger: { info: (m: string) => void; warn: (m: string) => void };
 *   diagnostics: import('../../index.js').Diagnostic[];
 *   processingCache: ReturnType<typeof import('../../cache/processing-cache.js').openProcessingCache>;
 * }} options
 */
export function createBuildContext(options) {
  const { config, env, dir, logger, diagnostics, processingCache } = options;
  /** @type {Array<{ pathname: string; stage: string; outcome: string }>} */
  const processingTrace = [];
  /** @param {string} pathname @param {string} stage @param {string} outcome */
  const observe = (pathname, stage, outcome) => processingTrace.push({ pathname, stage, outcome });
  const runStage = createStageRunner({ config, env, processingCache, observe });
  return {
    config,
    env,
    dir,
    logger,
    diagnostics,
    processingCache,
    trace: processingTrace,
    observe,
    runStage,
  };
}

/**
 * Run one plugin stage through the processing cache and record its outcome and
 * action in the processing trace.
 *
 * @param {{
 *   config: import('../../index.js').ResolvedAstroAeoConfig;
 *   env: BuildEnv;
 *   processingCache: ReturnType<typeof import('../../cache/processing-cache.js').openProcessingCache>;
 *   observe: (pathname: string, stage: string, outcome: string) => unknown;
 * }} options
 */
export function createStageRunner(options) {
  const { config, env, processingCache, observe } = options;
  /** @template T @param {import('../../index.js').AstroAeoPluginStage} stage @param {T} initial
   * @param {{ pathname?: string; mode?: 'build'|'runtime'; validate?: (value: unknown) => boolean }} context */
  const runStage = async (stage, initial, context) => {
    const result = await runCachedPluginStage(
      /** @type {NonNullable<BuildEnv['pluginDispatcher']>} */ (env.pluginDispatcher),
      processingCache,
      stage,
      initial,
      context,
      stage === 'graph:build'
        ? { schema: config.schema, site: config.site, metadata: config.metadata }
        : undefined,
      (outcome) => observe(context.pathname ?? '/', stage, outcome),
    );
    observe(
      context.pathname ?? '/',
      `${stage}:action`,
      result.isolated
        ? 'isolated'
        : result.dropped
          ? 'dropped'
          : JSON.stringify(result.value) === JSON.stringify(initial)
            ? 'kept'
            : 'replaced',
    );
    return result;
  };
  return runStage;
}
