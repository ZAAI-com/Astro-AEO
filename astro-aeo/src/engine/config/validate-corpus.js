// @ts-check
// Validators for the `corpus` section: small, chunks, manifest, tokenizer, compression and
// the runtime page limit.
import { isPlainObject } from '../../base/shared/object-path.js';
import { AeoConfigError } from '../../base/shared/errors.js';
import { assertOptionObject, cloneConfigJson, isModuleReference, isRemoteModuleString, resolveBoolean, resolvePositiveSafeInteger } from './primitives.js';

/**
 * @param {import('../../entries/index.js').CorpusSmallOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').CorpusSmallOptions>}
 */
export function validateCorpusSmallOptions(input = {}) {
  assertOptionObject(input, 'corpus.small');
  return {
    enabled: resolveBoolean(input.enabled, 'corpus.small.enabled', false),
    maxTokens: resolvePositiveSafeInteger(input.maxTokens, 'corpus.small.maxTokens', 20_000),
  };
}

/**
 * @param {import('../../entries/index.js').CorpusChunksOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').CorpusChunksOptions>}
 */
export function validateCorpusChunkOptions(input = {}) {
  assertOptionObject(input, 'corpus.chunks');
  if (input.by !== undefined && input.by !== 'section') {
    throw new AeoConfigError('astro-aeo: corpus.chunks.by must be "section".');
  }
  return {
    enabled: resolveBoolean(input.enabled, 'corpus.chunks.enabled', false),
    maxTokensPerFile: resolvePositiveSafeInteger(input.maxTokensPerFile, 'corpus.chunks.maxTokensPerFile', 100_000),
    by: 'section',
  };
}

/**
 * @param {import('../../entries/index.js').CorpusManifestOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').CorpusManifestOptions>}
 */
export function validateCorpusManifestOptions(input = {}) {
  assertOptionObject(input, 'corpus.manifest');
  return { enabled: resolveBoolean(input.enabled, 'corpus.manifest.enabled', false) };
}

/**
 * @param {import('../../entries/index.js').CorpusTokenizerOptions | undefined} input
 * @returns {import('../../entries/index.js').CorpusTokenizerOptions | undefined}
 */
export function validateCorpusTokenizer(input) {
  if (input === undefined) return undefined;
  if (!isPlainObject(input) || !isModuleReference(input.module)) {
    throw new AeoConfigError('astro-aeo: corpus.tokenizer.module must be a non-empty local module specifier or file URL.');
  }
  const module = input.module;
  if (module instanceof URL && module.protocol !== 'file:') {
    throw new AeoConfigError('astro-aeo: corpus.tokenizer.module must be local; remote URL modules are not supported.');
  }
  if (typeof module === 'string' && isRemoteModuleString(module)) {
    throw new AeoConfigError('astro-aeo: corpus.tokenizer.module must be local; remote URL modules are not supported.');
  }
  return {
    module: typeof module === 'string' ? module.trim() : module,
    ...(input.options === undefined ? {} : { options: cloneConfigJson(input.options, 'corpus.tokenizer.options') }),
  };
}

/**
 * @param {import('../../entries/index.js').CorpusCompressionOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').CorpusCompressionOptions>}
 */
export function validateCorpusCompressionOptions(input = {}) {
  assertOptionObject(input, 'corpus.compression');
  return { gzip: resolveBoolean(input.gzip, 'corpus.compression.gzip', false) };
}

/**
 * @param {number | 'unlimited' | undefined} value
 * @returns {number | 'unlimited'}
 */
export function resolveRuntimeMaxPages(value) {
  if (value === undefined) return 50;
  if (value === 'unlimited') return value;
  if (Number.isSafeInteger(value) && value > 0) return value;
  throw new AeoConfigError('astro-aeo: corpus.runtime.maxPages must be a positive integer or "unlimited".');
}
