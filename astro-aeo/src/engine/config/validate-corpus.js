// @ts-check
// Validators for the `corpus` section: section match objects, small, chunks, manifest,
// tokenizer, compression and the runtime page limit.
import { isPlainObject } from '../../base/shared/object-path.js';
import { AeoConfigError } from '../../base/shared/errors.js';
import { assertOptionObject, cloneConfigJson, isModuleReference, isRemoteModuleString, resolveBoolean, resolvePositiveSafeInteger } from './primitives.js';

const SECTION_MATCH_KEYS = ['locale', 'path'];

/**
 * Checks the `{ locale, path }` form of `corpus.index.sections[i].match`. Only a plain object
 * is checked: strings, arrays, regular expressions and functions pass unchanged, as before.
 * A key set to `undefined` counts as absent, like everywhere else in the configuration.
 *
 * @param {unknown} sections
 */
export function validateSectionMatches(sections) {
  if (!Array.isArray(sections)) return;
  sections.forEach((rule, index) => {
    if (!isPlainObject(rule) || !isPlainObject(rule.match)) return;
    const label = `corpus.index.sections[${index}].match`;
    const keys = Object.keys(rule.match).filter((key) => rule.match[key] !== undefined);
    const unknown = keys.find((key) => !SECTION_MATCH_KEYS.includes(key));
    if (unknown !== undefined) {
      throw new AeoConfigError(`astro-aeo: ${label}.${unknown} is not supported; a match object takes only locale and path.`);
    }
    if (keys.length === 0) {
      throw new AeoConfigError(`astro-aeo: ${label} must set locale, path or both.`);
    }
    for (const key of keys) {
      const value = rule.match[key];
      const valid = isNonEmptyString(value) || (Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString));
      if (!valid) throw new AeoConfigError(`astro-aeo: ${label}.${key} must be a non-empty string or a non-empty array of non-empty strings.`);
    }
  });
}

/** @param {unknown} value @returns {value is string} */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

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
