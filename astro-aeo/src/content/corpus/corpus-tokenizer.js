// @ts-check
import { immutableJsonValue } from '../../base/shared/json-value.js';
import { isPlainObject } from '../../base/shared/object.js';

/** The identity recorded for the built-in deterministic approximation. */
export const BUILTIN_TOKENIZER_IDENTITY = Object.freeze({
  name: 'astro-aeo-approx',
  version: '1',
  approximate: true,
});

/**
 * A count the planner takes during one plan attempt. `transient` marks an
 * intermediate decision (a chunk candidate that may never be published) as
 * opposed to the count of a text that is published.
 * @typedef {(text: string, hint?: CountHint) => Promise<number>} CorpusCount
 * @typedef {{ transient?: boolean }} CountHint
 */

/**
 * The build's persistent count cache. `hint` is passed only for the built-in
 * counter: its intermediate counts are cheap to recompute, so the build does not
 * store them (`build/emit-corpus.js`).
 * @typedef {(identity: { name: string; version: string; approximate: boolean }, text: string, options: import('../../entries/index.js').JsonValue | undefined, count: () => Promise<number>, hint?: CountHint) => Promise<number>} CachedTokenCount
 */

/**
 * Frozen probes exercise empty input, decomposed Latin marks, non-Latin text,
 * punctuation, symbols, and fenced Markdown. They are deliberately part of
 * the contract rather than an implementation detail so build and runtime
 * preflight the same module in the same way.
 */
export const CORPUS_TOKENIZER_PROBES = Object.freeze(['', 'Astro AEO_123', 'Cafe\u0301 déjà vu. 東京 مرحبًا، 🌍', '## Heading\n\n```js\nconst answer = 42;\n```']);

const LATIN_RUN_START = /[\p{Script=Latin}0-9_]/u;
const LATIN_RUN_MARK = /\p{Mark}/u;
const COUNTED_NON_LATIN_CODE_POINT = /[\p{Letter}\p{Number}\p{Punctuation}\p{Symbol}]/u;

/** A failure attributable specifically to a tokenizer load, probe, or count. */
export class CorpusTokenizerError extends Error {
  /**
   * @param {string} message
   * @param {{ cause?: unknown }} [options]
   */
  constructor(message, options = {}) {
    super(message, options);
    this.name = 'CorpusTokenizerError';
  }
}

/**
 * Published text uses LF regardless of the source platform.
 * @param {string} text
 */
export function normalizePublishedText(text) {
  // Most text has no CR; skipping the replace then avoids a regex pass and a copy.
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
}

// How `astro-aeo-approx@1` treats one code point, as bits: 1 starts or extends a
// Latin run, 2 is a mark (extends a run already open), 4 is counted on its own.
const LATIN_START_BIT = 1;
const MARK_BIT = 2;
const COUNTED_BIT = 4;
const UNKNOWN_CLASS = 255;
/** @type {Uint8Array | undefined} */
let bmpClasses;
/** @type {Map<number, number>} */
const astralClasses = new Map();

/**
 * The class of one code point, from the same three expressions the algorithm is
 * defined by. Memoized per code point, so the result cannot differ from testing
 * the expressions on every occurrence.
 * @param {string} codePoint one code point, or one lone surrogate
 */
function classify(codePoint) {
  return (LATIN_RUN_START.test(codePoint) ? LATIN_START_BIT : 0) | (LATIN_RUN_MARK.test(codePoint) ? MARK_BIT : 0) | (COUNTED_NON_LATIN_CODE_POINT.test(codePoint) ? COUNTED_BIT : 0);
}

/**
 * Scan `text` from code unit `start` with the running state `[total, latinRun]`
 * and return the state at its end, before the open Latin run is finished.
 * Iterates by code point like `for...of`: a surrogate pair is one code point and
 * a lone surrogate is one code point of its own. With `checkpoints`, it records
 * the state once per `CHECKPOINT_INTERVAL` code units, always on a code point
 * boundary. `text` must already be normalized.
 * @param {string} text
 * @param {number} start
 * @param {number} total
 * @param {number} latinRun
 * @param {Checkpoint[]} [checkpoints]
 * @returns {Checkpoint}
 */
function scanApproximateTokens(text, start, total, latinRun, checkpoints) {
  const classes = (bmpClasses ??= new Uint8Array(0x10000).fill(UNKNOWN_CLASS));
  // Checkpoints sit at fixed positions (the first usable boundary at or after each
  // multiple of the interval), so short scans that each add a few units still leave
  // one behind every interval and a resumed scan never runs much past one interval.
  let nextCheckpoint = checkpoints ? (Math.floor(start / CHECKPOINT_INTERVAL) + 1) * CHECKPOINT_INTERVAL : Number.POSITIVE_INFINITY;
  let index = start;
  while (index < text.length) {
    if (index >= nextCheckpoint && !endsWithHighSurrogate(text, index)) {
      checkpoints?.push({ index, total, latinRun });
      nextCheckpoint = (Math.floor(index / CHECKPOINT_INTERVAL) + 1) * CHECKPOINT_INTERVAL;
    }
    const unit = text.charCodeAt(index);
    let bits;
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < text.length && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) {
      const codePoint = ((unit - 0xd800) << 10) + (text.charCodeAt(index + 1) - 0xdc00) + 0x10000;
      bits = astralClasses.get(codePoint);
      if (bits === undefined) {
        bits = classify(String.fromCodePoint(codePoint));
        astralClasses.set(codePoint, bits);
      }
      index += 2;
    } else {
      bits = classes[unit];
      if (bits === UNKNOWN_CLASS) bits = classes[unit] = classify(String.fromCharCode(unit));
      index++;
    }
    if (bits & LATIN_START_BIT || (latinRun > 0 && bits & MARK_BIT)) {
      latinRun++;
      continue;
    }
    if (latinRun > 0) {
      total += Math.ceil(latinRun / 4);
      latinRun = 0;
    }
    if (bits & COUNTED_BIT) total++;
  }
  return { index, total, latinRun };
}

/** @typedef {{ index: number; total: number; latinRun: number }} Checkpoint */

/**
 * A position right after a high surrogate is a code point boundary only because
 * the next unit is not a low surrogate, which another text sharing the prefix may
 * not repeat. Such a position never becomes a checkpoint.
 * @param {string} text @param {number} index
 */
function endsWithHighSurrogate(text, index) {
  return index > 0 && (text.charCodeAt(index - 1) & 0xfc00) === 0xd800;
}

const CHECKPOINT_INTERVAL = 4096;
const RECENT_TEXTS = 4;

/** @param {Checkpoint} state */
function finishApproximateCount(state) {
  return state.total + (state.latinRun > 0 ? Math.ceil(state.latinRun / 4) : 0);
}

/**
 * Count tokens with the built-in `astro-aeo-approx@1` algorithm: every run of
 * Latin letters, digits, `_` and the marks that follow them counts one token per
 * four code points (rounded up), and every other letter, number, punctuation or
 * symbol counts one. Whitespace and other code points count nothing.
 * @param {string} text
 */
export function countApproximateTokens(text) {
  return finishApproximateCount(scanApproximateTokens(normalizePublishedText(text), 0, 0, 0));
}

/**
 * An exact `astro-aeo-approx@1` counter for one plan attempt that resumes from
 * the longest shared prefix of a recently counted text. The chunk and small
 * corpus planners count complete candidates that grow by one unit at a time, so
 * almost all of each candidate was counted just before.
 *
 * Why the count is exact: the algorithm is a left-to-right scan over code points
 * whose whole state is `(total, latinRun)`, and the count is `total` plus the
 * finished open run. The state after a prefix depends only on the prefix. Two
 * texts that share their first `i` code units, where `i` is a code point boundary
 * of both texts, are therefore in the same state at `i`, and the new text may
 * continue from there. A checkpoint is only recorded on a boundary that does not
 * follow a high surrogate, so it is a boundary of every text that shares the
 * prefix (checked by string equality), and no surrogate pair is split differently.
 * This holds for this algorithm only; a custom counter is opaque and is always
 * called on the complete text.
 * @returns {(text: string) => number}
 */
export function createApproximateTokenCounter() {
  /** @type {Array<{ text: string; checkpoints: Checkpoint[] }>} */
  const recent = [];
  return (input) => {
    const text = normalizePublishedText(input);
    /** @type {Checkpoint} */
    let resume = { index: 0, total: 0, latinRun: 0 };
    /** @type {{ text: string; checkpoints: Checkpoint[] } | undefined} */
    let source;
    let sourceCount = 0;
    for (const entry of recent) {
      // An entry whose last checkpoint is not past the current resume point cannot improve it.
      if ((entry.checkpoints.at(-1)?.index ?? 0) <= resume.index) continue;
      const usable = longestSharedCheckpoint(entry, text);
      if (usable >= 0 && entry.checkpoints[usable].index > resume.index) {
        resume = entry.checkpoints[usable];
        source = entry;
        sourceCount = usable + 1;
      }
    }
    /** @type {Checkpoint[]} */
    const checkpoints = source ? source.checkpoints.slice(0, sourceCount) : [];
    const end = scanApproximateTokens(text, resume.index, resume.total, resume.latinRun, checkpoints);
    if (checkpoints.at(-1)?.index !== end.index && !endsWithHighSurrogate(text, end.index)) checkpoints.push(end);
    recent.unshift({ text, checkpoints });
    if (recent.length > RECENT_TEXTS) recent.pop();
    return finishApproximateCount(end);
  };
}

/**
 * The position of the last checkpoint of `entry` whose prefix `text` shares, or -1.
 * Shared prefixes are monotone, so after the last checkpoint fails this is a
 * binary search.
 * @param {{ text: string; checkpoints: Checkpoint[] }} entry
 * @param {string} text
 */
function longestSharedCheckpoint(entry, text) {
  const shares = (/** @type {number} */ position) => {
    const index = entry.checkpoints[position].index;
    // Equality of two substrings is a flat memory comparison; `startsWith` is several times slower.
    return index <= text.length && text.substring(0, index) === entry.text.substring(0, index);
  };
  let high = entry.checkpoints.length - 1;
  if (high < 0 || shares(high)) return high;
  let low = 0;
  let found = -1;
  high--;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (shares(middle)) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/** @type {Readonly<{ apiVersion: 1; name: string; version: string; approximate: boolean; count: (text: string) => number }>} */
export const BUILTIN_CORPUS_TOKENIZER = Object.freeze({
  apiVersion: 1,
  ...BUILTIN_TOKENIZER_IDENTITY,
  count: countApproximateTokens,
});

/**
 * Validate a tokenizer module without retaining its module namespace.
 * @param {unknown} value
 * @param {string} source
 * @returns {{ apiVersion: 1; name: string; version: string; approximate: boolean; count: (text: string, options?: import('../../entries/index.js').JsonValue) => number | Promise<number> }}
 */
export function validateCorpusTokenizerModule(value, source) {
  if (!isPlainObject(value)) {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must default-export an object.`);
  }
  const module = /** @type {Record<string, unknown>} */ (value);
  if (module.apiVersion !== 1) {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must declare apiVersion: 1.`);
  }
  if (typeof module.name !== 'string' || module.name.trim() === '') {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must have a non-empty name.`);
  }
  if (typeof module.version !== 'string' || module.version.trim() === '') {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must have a non-empty version.`);
  }
  if (typeof module.approximate !== 'boolean') {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must declare approximate as a boolean.`);
  }
  if (typeof module.count !== 'function') {
    throw new CorpusTokenizerError(`Corpus tokenizer "${source}" must provide count().`);
  }
  return Object.freeze({
    apiVersion: /** @type {1} */ (1),
    name: module.name.trim(),
    version: module.version.trim(),
    approximate: module.approximate,
    count: /** @type {(text: string, options?: import('../../entries/index.js').JsonValue) => number | Promise<number>} */ (module.count),
  });
}

/**
 * Clone tokenizer options once and freeze them before extension code receives
 * them. Undefined remains undefined rather than becoming JSON null.
 * @param {unknown} options
 */
export function corpusTokenizerOptions(options) {
  return options === undefined ? undefined : immutableJsonValue(options, 'corpus tokenizer options');
}

/**
 * Count normalized text and enforce the public result contract.
 * @param {{ name: string; count: (text: string, options?: import('../../entries/index.js').JsonValue) => number | Promise<number> }} tokenizer
 * @param {string} text
 * @param {import('../../entries/index.js').JsonValue | undefined} [options]
 */
export async function countCorpusTokens(tokenizer, text, options) {
  let count;
  try {
    count = await tokenizer.count(normalizePublishedText(text), options);
  } catch (cause) {
    throw new CorpusTokenizerError(`Corpus tokenizer "${tokenizer.name}" failed while counting text.`, { cause });
  }
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new CorpusTokenizerError(`Corpus tokenizer "${tokenizer.name}" returned a count that is not a non-negative safe integer.`);
  }
  return count;
}

/**
 * Run the frozen probe set twice and require exact repeatability.
 * @param {{ name: string; count: (text: string, options?: import('../../entries/index.js').JsonValue) => number | Promise<number> }} tokenizer
 * @param {import('../../entries/index.js').JsonValue | undefined} [options]
 */
export async function probeCorpusTokenizer(tokenizer, options) {
  const first = [];
  /** @type {number[]} */
  const second = [];
  for (const text of CORPUS_TOKENIZER_PROBES) {
    first.push(await countCorpusTokens(tokenizer, text, options));
  }
  for (const text of CORPUS_TOKENIZER_PROBES) {
    second.push(await countCorpusTokens(tokenizer, text, options));
  }
  if (first.some((count, index) => count !== second[index])) {
    throw new CorpusTokenizerError(`Corpus tokenizer "${tokenizer.name}" is not deterministic on the contract probes.`);
  }
  return Object.freeze(first);
}

/**
 * Run a complete asynchronous corpus plan with a validated tokenizer. A custom
 * probe or count failure discards the result and repeats the entire callback
 * with the built-in tokenizer. Non-tokenizer exceptions remain visible.
 *
 * Pass `{ skipProbe: true }` when the caller already probed the module (build
 * preflight or the memoized runtime loader) so each request does not re-run
 * the contract probes. Plan-time count failures still fall back.
 *
 * @template T
 * @param {unknown} customModule validated module value, raw module value, or undefined
 * @param {unknown} rawOptions
 * @param {(context: { tokenizer: { name: string; version: string; approximate: boolean }; count: CorpusCount }) => Promise<T>} plan
 * @param {{ skipProbe?: boolean; cachedCount?: CachedTokenCount }} [runOptions]
 * @returns {Promise<{ result: T; tokenizer: { name: string; version: string; approximate: boolean }; fallback?: { name?: string; message: string; reason: 'preflight'|'count' } }>}
 */
export async function runCorpusPlanWithTokenizer(customModule, rawOptions, plan, runOptions = {}) {
  const options = corpusTokenizerOptions(rawOptions);
  let custom;
  if (customModule !== undefined) {
    try {
      custom = validateCorpusTokenizerModule(customModule, 'configured module');
      if (!runOptions.skipProbe) await probeCorpusTokenizer(custom, options);
    } catch (error) {
      if (!(error instanceof CorpusTokenizerError)) throw error;
      const result = await executePlan(BUILTIN_CORPUS_TOKENIZER, undefined, plan, runOptions.cachedCount);
      return {
        result,
        tokenizer: BUILTIN_TOKENIZER_IDENTITY,
        fallback: { ...(custom ? { name: custom.name } : {}), message: error.message, reason: 'preflight' },
      };
    }
  }

  const tokenizer = custom ?? BUILTIN_CORPUS_TOKENIZER;
  try {
    const result = await executePlan(tokenizer, custom ? options : undefined, plan, runOptions.cachedCount);
    return {
      result,
      tokenizer: tokenizerIdentity(tokenizer),
    };
  } catch (error) {
    if (!custom || !(error instanceof CorpusTokenizerError)) throw error;
    const result = await executePlan(BUILTIN_CORPUS_TOKENIZER, undefined, plan, runOptions.cachedCount);
    return {
      result,
      tokenizer: BUILTIN_TOKENIZER_IDENTITY,
      fallback: { name: custom.name, message: error.message, reason: 'count' },
    };
  }
}

/**
 * @template T
 * @param {{ name: string; version: string; approximate: boolean; count: (text: string, options?: import('../../entries/index.js').JsonValue) => number | Promise<number> }} tokenizer
 * @param {import('../../entries/index.js').JsonValue | undefined} options
 * @param {(context: { tokenizer: { name: string; version: string; approximate: boolean }; count: CorpusCount }) => Promise<T>} plan
 * @param {CachedTokenCount} [cachedCount]
 */
async function executePlan(tokenizer, options, plan, cachedCount) {
  // The built-in counter resumes from text it counted earlier in this attempt
  // (see `createApproximateTokenCounter`); a custom counter always sees each complete text.
  const builtin = tokenizer === BUILTIN_CORPUS_TOKENIZER;
  const counter = builtin ? { ...BUILTIN_CORPUS_TOKENIZER, count: createApproximateTokenCounter() } : tokenizer;
  return plan({
    tokenizer: tokenizerIdentity(tokenizer),
    count: (text, hint) => {
      if (!cachedCount) return countCorpusTokens(counter, text, options);
      const compute = () => countCorpusTokens(counter, text, options);
      // A custom counter may be slow, so its intermediate counts stay cacheable.
      return builtin && hint ? cachedCount(tokenizerIdentity(tokenizer), normalizePublishedText(text), options, compute, hint) : cachedCount(tokenizerIdentity(tokenizer), normalizePublishedText(text), options, compute);
    },
  });
}

/** @param {{ name: string; version: string; approximate: boolean }} tokenizer */
function tokenizerIdentity(tokenizer) {
  return Object.freeze({
    name: tokenizer.name,
    version: tokenizer.version,
    approximate: tokenizer.approximate,
  });
}
