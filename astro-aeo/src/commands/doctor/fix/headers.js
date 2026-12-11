// @ts-check
import { FixRefusal, MARKDOWN_MIME } from './fix-shared.js';

export const START_MARKER = '# astro-aeo:start markdown-mime';
export const END_MARKER = '# astro-aeo:end markdown-mime';

/**
 * Maintain one managed block in a `_headers` file (Cloudflare Pages, Netlify).
 * Every byte outside the block is preserved, including the file's line endings.
 * Without a block, a hand-written `/*.md` rule that already sets the Markdown type
 * (and no `.md` rule setting another) leaves the file unchanged.
 *
 * @param {string} text Current contents, or `''` for a file that does not exist.
 * @returns {import('./fix-shared.js').FixResult}
 */
export function fixHeadersFile(text) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const starts = lines.flatMap((line, index) => (line.trim() === START_MARKER ? [index] : []));
  const ends = lines.flatMap((line, index) => (line.trim() === END_MARKER ? [index] : []));
  if (starts.length > 1 || ends.length > 1 || starts.length !== ends.length || (starts.length === 1 && ends[0] < starts[0])) {
    throw new FixRefusal('the astro-aeo markers in _headers are duplicated, unpaired or out of order; repair them by hand');
  }
  const block = [START_MARKER, '/*.md', `  Content-Type: ${MARKDOWN_MIME}`, END_MARKER];

  if (starts.length === 1) {
    const next = [...lines.slice(0, starts[0]), ...block, ...lines.slice(ends[0] + 1)].join(newline);
    return next === text ? { status: 'unchanged', text } : { status: 'changed', text: next };
  }

  // A rule for the same path outside the block would fight the managed one, unless
  // the hand-written rules already do exactly what the block would.
  const rules = markdownRules(lines);
  if (rules.some((rule) => rule.path === '/*.md' || rule.types.length > 0)) {
    if (servesMarkdown(rules)) return { status: 'unchanged', text };
    throw new FixRefusal('_headers already sets headers for .md paths outside an astro-aeo block; merge them by hand');
  }
  const body = text === '' || /\r?\n$/.test(text) ? text : `${text}${newline}`;
  const separator = body === '' || /(?:\r?\n){2}$/.test(body) ? '' : newline;
  return { status: 'changed', text: `${body}${separator}${block.join(newline)}${newline}` };
}

/**
 * The rules for `.md` paths, each with the `Content-Type` values it sets. A path is an
 * unindented line; its headers are the indented lines below it. Comments and blank
 * lines belong to no rule.
 * @param {string[]} lines
 * @returns {Array<{ path: string; types: string[] }>}
 */
function markdownRules(lines) {
  /** @type {Array<{ path: string; types: string[] }>} */
  const rules = [];
  /** @type {{ path: string; types: string[] } | undefined} */
  let current;
  for (const line of lines) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = { path: line.trim(), types: [] };
      rules.push(current);
      continue;
    }
    const header = /^\s+([^:]+):(.*)$/.exec(line);
    if (current && header && header[1].trim().toLowerCase() === 'content-type') current.types.push(header[2].trim());
  }
  return rules.filter((rule) => /\.md$/.test(rule.path));
}

/**
 * Hand-written rules already do the job when exactly `/*.md` sets the Markdown type
 * and no `.md` rule sets any other type. Anything else is left to a person.
 * @param {Array<{ path: string; types: string[] }>} rules
 */
function servesMarkdown(rules) {
  const markdown = (/** @type {string} */ type) => type.toLowerCase() === MARKDOWN_MIME.toLowerCase();
  return rules.some((rule) => rule.path === '/*.md' && rule.types.length > 0) && rules.every((rule) => rule.types.every(markdown));
}
