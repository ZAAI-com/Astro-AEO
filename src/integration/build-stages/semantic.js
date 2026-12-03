// @ts-check

/**
 * Reapply one already-validated plugin replacement as its smallest contiguous
 * delta. Internal head enrichment is rerun against current bytes first, so the
 * ordinary path remains fully targeted and byte-stable.
 * @param {string} current
 * @param {string} before
 * @param {string} after
 */
export function applyHtmlDelta(current, before, after) {
  if (before === after) return current;
  let prefix = 0;
  const prefixLimit = Math.min(before.length, after.length);
  while (prefix < prefixLimit && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;

  let suffix = 0;
  const suffixLimit = Math.min(before.length - prefix, after.length - prefix);
  while (
    suffix < suffixLimit &&
    before.charCodeAt(before.length - suffix - 1) === after.charCodeAt(after.length - suffix - 1)
  ) suffix++;

  const removed = before.slice(prefix, before.length - suffix);
  const inserted = after.slice(prefix, after.length - suffix);
  if (!removed) {
    const right = before.slice(prefix, prefix + 80);
    if (!right) return `${current}${inserted}`;
    const at = current.indexOf(right);
    if (at === -1 || current.indexOf(right, at + right.length) !== -1) {
      throw new HtmlDeltaConflictError();
    }
    return `${current.slice(0, at)}${inserted}${current.slice(at)}`;
  }
  const first = current.indexOf(removed);
  if (first === -1 || current.indexOf(removed, first + removed.length) !== -1) {
    throw new HtmlDeltaConflictError();
  }
  return `${current.slice(0, first)}${inserted}${current.slice(first + removed.length)}`;
}

export class HtmlDeltaConflictError extends Error {
  constructor() {
    super('astro-aeo: a plugin HTML replacement could not be reapplied safely after the page changed.');
    this.name = 'HtmlDeltaConflictError';
  }
}

export class SemanticTransformConflictError extends Error {
  constructor() {
    super('astro-aeo: a plugin semantic replacement could not be reconciled safely after the page changed.');
    this.name = 'SemanticTransformConflictError';
  }
}
