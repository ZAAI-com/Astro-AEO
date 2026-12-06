// @ts-check
// String ordering shared across features. Edge-safe: no `node:` imports.

/** Compare strings by UTF-16 code units without locale-sensitive behavior. */
export function compareCodeUnits(/** @type {string} */ left, /** @type {string} */ right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

// The locale is pinned so output order never depends on the language setting of the machine
// that builds or serves: an unpinned `localeCompare` on an Estonian machine sorts `/zebra`
// before `/t`. English reproduces what `localeCompare` did on an English machine, so existing
// output keeps its order (`alpha` before `Zeta`, unlike `compareCodeUnits`).
const english = new Intl.Collator('en');

/**
 * Compare strings with English collation, whatever the machine locale. The collator ties
 * strings that differ (NFC and NFD forms, ignorable code points), so a code-unit comparison
 * breaks those ties and the order is total.
 */
export function compareEnglish(/** @type {string} */ left, /** @type {string} */ right) {
  return english.compare(left, right) || compareCodeUnits(left, right);
}
