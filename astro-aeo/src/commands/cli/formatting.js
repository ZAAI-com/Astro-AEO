// @ts-check

/** @typedef {import('../../entries/index.js').Finding} Finding */
/** @typedef {'error' | 'warning' | 'none'} FailOn */

/**
 * Whether a finding of this severity fails `--fail-on`. The exit status and the
 * JUnit report both read this, so a passing audit never reports a failed case.
 *
 * @param {Finding['severity']} severity
 * @param {FailOn} failOn
 */
export function failsGate(severity, failOn) {
  if (failOn === 'none') return false;
  return severity === 'error' || (failOn === 'warning' && severity === 'warning');
}

/** Where a finding points, for a human reader. @param {Finding} finding */
export function place(finding) {
  const position = finding.location ? `:${finding.location.line}${finding.location.column ? `:${finding.location.column}` : ''}` : '';
  return finding.file ? `${finding.file}${position}` : (finding.url ?? '');
}

/**
 * Report text reaches terminals and logs. Control characters (including the
 * escape that starts a terminal sequence) are replaced so audited content cannot
 * repaint a screen or forge a log line. Line breaks and tabs become one space.
 *
 * @param {string} value
 */
export function printable(value) {
  let output = '';
  let spaced = false;
  for (const character of value) {
    const code = /** @type {number} */ (character.codePointAt(0));
    if (code === 9 || code === 10 || code === 13) {
      if (!spaced) output += ' ';
      spaced = true;
      continue;
    }
    spaced = false;
    const control = code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029;
    output += control ? '?' : character;
  }
  return output;
}

/**
 * A character outside the XML 1.0 `Char` production: U+FFFE, U+FFFF and a lone
 * surrogate (with the `u` flag a valid surrogate pair is one astral character).
 * Controls are already gone after `printable`.
 */
const NOT_XML_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/**
 * Printable text escaped for XML and HTML. A character XML 1.0 forbids becomes `?`,
 * so a JUnit report stays parseable.
 * @param {string} value
 */
export function escapeXml(value) {
  return printable(value).replace(NOT_XML_CHAR, '?').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
