// @ts-check
/** Positions refer only to audited bytes, never inferred Astro/MDX source.
 * One-based UTF-16 columns; end columns are exclusive.
 * @param {string} text */
export function regionLocator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r') {
      if (text[i + 1] === '\n') i++;
      starts.push(i + 1);
    } else if (text[i] === '\n') starts.push(i + 1);
  }
  const position = (/** @type {number} */ offset) => {
    let low = 0,
      high = starts.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (starts[mid] <= offset) low = mid;
      else high = mid;
    }
    return { line: low + 1, column: offset - starts[low] + 1 };
  };
  /** @param {number} start @param {number} end */
  return (start, end) => {
    const a = position(start),
      b = position(end);
    return { line: a.line, column: a.column, endLine: b.line, endColumn: b.column };
  };
}
/** Minimal quote-aware source scanner. Comments and raw/RCDATA element content
 * cannot create fake attribute locations. Ambiguous/malformed tags are omitted.
 * @param {string} html */
export function htmlRegions(html) {
  const locate = regionLocator(html);
  /** @type {Array<{tag:string;attrs:Record<string,string>;location:import('../../entries/index.js').SourceLocation}>} */
  const tags = [];
  const token = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/?([a-z][\w:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (let match; (match = token.exec(html)); ) {
    const tag = match[1]?.toLowerCase();
    if (!tag || match[0].startsWith('</')) continue;
    const attributes = match[0].slice(1 + match[1].length, -1);
    /** @type {Record<string,string>} */
    const attrs = Object.create(null);
    let ambiguous = false;
    for (const attribute of attributes.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)) {
      const key = attribute[1].toLowerCase();
      if (Object.hasOwn(attrs, key)) {
        ambiguous = true;
        break;
      }
      attrs[key] = decodeAttribute(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
    }
    if (!ambiguous) tags.push({ tag, attrs, location: locate(match.index, token.lastIndex) });
    // Template contents are inert, so a finding never points into them.
    if (['script', 'style', 'template', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext'].includes(tag)) {
      if (tag === 'plaintext') break;
      const close = new RegExp('</' + tag + '\\s*>', 'gi');
      close.lastIndex = token.lastIndex;
      const ending = close.exec(html);
      if (!ending) break;
      token.lastIndex = close.lastIndex;
    }
  }
  return tags;
}
/** Decode common/numeric attribute entities. Unknown named entities do not
 * match DOM facts, so no false region is attached.
 * @param {string} value */
function decodeAttribute(value) {
  const named = /** @type {Record<string,string>} */ ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' });
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (all, key) => {
    if (!key.startsWith('#')) return named[key.toLowerCase()] ?? all;
    const code = key[1].toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
  });
}
/** Preserve offsets while ignoring fenced/inline example markup.
 * @param {string} markdown @param {RegExp} pattern */
export function markdownRegion(markdown, pattern) {
  const match = pattern.exec(maskMarkdownCode(markdown));
  return match ? regionLocator(markdown)(match.index, match.index + match[0].length) : undefined;
}

/** The Markdown with its code (see `markdownCodeRanges`) replaced by spaces. Newlines stay, so
 * every offset, line and column still points at the same place in the original.
 * @param {string} markdown */
export function maskMarkdownCode(markdown) {
  let visible = '',
    last = 0;
  for (const [start, end] of markdownCodeRanges(markdown)) {
    visible += markdown.slice(last, start) + markdown.slice(start, end).replace(/[^\r\n]/g, ' ');
    last = end;
  }
  return visible + markdown.slice(last);
}

const LIST_MARKER = /^([-+*]|\d{1,9}[.)])( +|$)/;
const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^( *)(`{3,}|~{3,})[ \t]*$/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;

/** Sorted, non-overlapping `[start, end)` offsets of the code in a Markdown text, read line by
 * line as CommonMark does: fenced blocks (backticks or tildes, indented up to three spaces within
 * their list item, closed by a bare run of the same character at least as long, or open to the end
 * of the item or document) and code spans (a backtick run up to the next run of the same length in
 * the same paragraph, across line breaks). An indented code block without a fence is not code here.
 * @param {string} markdown @returns {Array<[number, number]>} */
export function markdownCodeRanges(markdown) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  /** @type {Array<[number, number]>} Paragraph-like runs of lines where code spans may sit. */
  const segments = [];
  /** @type {number[]} Content columns of the open list items, innermost last. */
  const items = [];
  /** @type {{ char: string; length: number; base: number; start: number; end: number } | null} */
  let fence = null;
  let segmentStart = -1,
    segmentEnd = -1;
  const closeSegment = () => {
    if (segmentStart >= 0) segments.push([segmentStart, segmentEnd]);
    segmentStart = -1;
  };
  for (let start = 0; start <= markdown.length; ) {
    const newline = markdown.indexOf('\n', start);
    const next = newline < 0 ? markdown.length + 1 : newline + 1;
    let end = newline < 0 ? markdown.length : newline;
    if (end > start && markdown[end - 1] === '\r') end--;
    const line = markdown.slice(start, end);
    const indent = /^ */.exec(line)?.[0].length ?? 0;
    const blank = /^[ \t]*$/.test(line);
    const lineStart = start;
    start = next;
    if (fence) {
      // A fence ends with its list item: a non-blank line indented less than the item's content.
      if (blank || indent >= fence.base) {
        fence.end = end;
        const close = FENCE_CLOSE.exec(line);
        if (close && close[2][0] === fence.char && close[2].length >= fence.length && close[1].length - fence.base <= 3) {
          ranges.push([fence.start, end]);
          fence = null;
        }
        continue;
      }
      ranges.push([fence.start, fence.end]);
      fence = null;
    }
    if (blank) {
      closeSegment();
      continue;
    }
    while (items.length && items[items.length - 1] > indent) items.pop();
    let column = indent,
      item = false;
    for (let marker; column - (items[items.length - 1] ?? 0) <= 3 && (marker = LIST_MARKER.exec(line.slice(column))); ) {
      const spaces = marker[2].length;
      items.push(column + marker[1].length + (spaces === 0 || spaces > 4 ? 1 : spaces));
      column += marker[0].length;
      item = true;
      if (!spaces) break;
    }
    const base = items[items.length - 1] ?? 0;
    const open = column - base <= 3 ? FENCE_OPEN.exec(line.slice(column)) : null;
    // A backtick fence's info string has no backtick: ```a``` on one line is a code span.
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      closeSegment();
      fence = { char: open[1][0], length: open[1].length, base, start: item ? lineStart + column : lineStart, end };
      continue;
    }
    // Indented four or more without an open paragraph: an indented code block line. It is not
    // masked (see above), and a backtick run in it pairs only within the line, as before.
    if (column - base >= 4 && segmentStart < 0) {
      segments.push([lineStart, end]);
      continue;
    }
    const heading = HEADING.test(line.slice(column));
    if (item || heading) closeSegment();
    if (segmentStart < 0) segmentStart = lineStart;
    segmentEnd = end;
    if (heading) closeSegment();
  }
  if (fence) ranges.push([fence.start, fence.end]);
  closeSegment();
  for (const [start, end] of segments) codeSpans(markdown, start, end, ranges);
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** Code spans between offsets: each backtick run closes at the next run of exactly its length, and
 * a run without one is literal text.
 * @param {string} text @param {number} start @param {number} end @param {Array<[number, number]>} ranges */
function codeSpans(text, start, end, ranges) {
  /** @type {Array<[number, number]>} */
  const runs = [];
  for (let i = start; i < end; ) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    let j = i;
    while (j < end && text[j] === '`') j++;
    runs.push([i, j - i]);
    i = j;
  }
  /** @type {Map<number, number[]>} Indexes into `runs` by run length. */
  const byLength = new Map();
  runs.forEach(([, length], index) => {
    const list = byLength.get(length);
    if (list) list.push(index);
    else byLength.set(length, [index]);
  });
  /** @type {Map<number, number>} */
  const cursor = new Map();
  for (let index = 0; index < runs.length; index++) {
    const [position, length] = runs[index];
    const list = /** @type {number[]} */ (byLength.get(length));
    let next = cursor.get(length) ?? 0;
    while (next < list.length && list[next] <= index) next++;
    cursor.set(length, next);
    if (next === list.length) continue;
    const closer = list[next];
    ranges.push([position, runs[closer][0] + length]);
    index = closer;
  }
}
