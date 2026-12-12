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
// A block quote marker and its optional space, which may be a tab. CommonMark counts the rest of a
// tab's width as indentation; here the whole tab is the marker's space, so a fence after it opens.
const QUOTE_MARKER = /^ {0,3}>[ \t]?/;
const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^( *)(`{3,}|~{3,})[ \t]*$/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;
/** @type {Array<[RegExp, RegExp | null]>} The CommonMark HTML blocks that may interrupt a paragraph
 * (types 1 to 6): the start of the line, and what ends the block on that or a later line (type 6
 * ends before a blank line). */
const HTML_BLOCKS = [
  [/^<(?:pre|script|style|textarea)(?:[ \t>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^<!--/, /-->/],
  [/^<\?/, /\?>/],
  [/^<![a-z]/i, />/],
  [/^<!\[CDATA\[/, /\]\]>/],
  [
    /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t>]|\/>|$)/i,
    null,
  ],
];
/** A complete attribute of an HTML tag on one line (CommonMark): spaces or tabs, a name, and an
 * optional value, unquoted or in single or double quotes. */
const TAG_ATTRIBUTE = String.raw`[ \t]+[a-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>\x60]+|'[^']*'|"[^"]*"))?`;
/** @type {[RegExp, null]} CommonMark HTML block type 7: a line holding one complete open or closing
 * tag and then only spaces or tabs. It ends before a blank line and, unlike types 1 to 6, cannot
 * interrupt a paragraph. Types 1 to 6 are tried first, so a tag name of type 1 reaches it only as
 * `</pre>` or `<pre/>`, which micromark reads as type 7 too. */
const HTML_BLOCK_7 = [new RegExp(String.raw`^(?:<[a-z][a-z\d-]*(?:${TAG_ATTRIBUTE})*[ \t]*\/?>|<\/[a-z][a-z\d-]*[ \t]*>)[ \t]*$`, 'i'), null];

/** Sorted, non-overlapping `[start, end)` offsets of the code in a Markdown text, read line by
 * line as CommonMark does: fenced blocks (backticks or tildes, indented up to three spaces within
 * their list item or block quote, closed by a bare run of the same character at least as long, or
 * open to the end of their list item, block quote or document) and code spans (a backtick run up
 * to the next run of the same length in the same paragraph, across line breaks; a run after an
 * escaping backslash opens none). An HTML block (CommonMark types 1 to 7, where type 7, a line
 * holding only one complete tag, starts only where no paragraph is open) ends a paragraph and holds
 * neither. An indented code block without a fence is not code here. Inside a block quote a
 * fence is masked line by line, after the quote markers.
 * @param {string} markdown @returns {Array<[number, number]>} */
export function markdownCodeRanges(markdown) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  /** @type {Array<[number, number]>} Paragraph-like runs of lines where code spans may sit. */
  const segments = [];
  /** @type {Array<{ quote: boolean; column: number }>} The open block quotes and list items
   * (with their content column), outermost first. */
  const containers = [];
  /** @type {{ char: string; length: number; depth: number; quoted: boolean; start: number; end: number } | null} */
  let fence = null;
  /** @type {{ end: RegExp | null; depth: number } | null} */
  let html = null;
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
    const lineStart = start;
    start = next;
    const spaces = (/** @type {number} */ at) => /^ */.exec(line.slice(at))?.[0].length ?? 0;
    // Continue the open containers: a quote needs its marker, a list item enough indentation (or
    // a blank line). `base` is the content column of the innermost one that continues.
    let pos = 0,
      matched = 0,
      base = 0;
    for (const container of containers) {
      if (container.quote) {
        const marker = QUOTE_MARKER.exec(line.slice(pos));
        if (!marker) break;
        pos += marker[0].length;
        base = pos;
      } else {
        const indent = spaces(pos);
        if (pos + indent >= container.column) pos = container.column;
        else if (pos + indent === line.length) pos = line.length;
        else break;
        base = container.column;
      }
      matched++;
    }
    const blank = /^[ \t]*$/.test(line.slice(pos));
    if (fence) {
      // A fence has no lazy continuation: it ends with its list item or block quote.
      if (matched >= fence.depth) {
        fence.end = end;
        if (fence.quoted && lineStart + pos < end) ranges.push([lineStart + pos, end]);
        const close = FENCE_CLOSE.exec(line.slice(pos));
        if (close && close[2][0] === fence.char && close[2].length >= fence.length && close[1].length <= 3) {
          if (!fence.quoted) ranges.push([fence.start, end]);
          fence = null;
        }
        continue;
      }
      if (!fence.quoted) ranges.push([fence.start, fence.end]);
      fence = null;
    }
    if (html) {
      if (matched >= html.depth && !(blank && !html.end)) {
        if (html.end?.test(line.slice(pos))) html = null;
        continue;
      }
      html = null;
    }
    if (blank) {
      containers.length = matched;
      closeSegment();
      continue;
    }
    // New containers on this line, and the first column of its content.
    /** @type {typeof containers} */
    const opened = [];
    let column = pos + spaces(pos);
    while (column - base <= 3) {
      const quote = /^>[ \t]?/.exec(line.slice(column));
      const marker = quote ? null : LIST_MARKER.exec(line.slice(column));
      if (quote) {
        opened.push({ quote: true, column: 0 });
        base = column + quote[0].length;
        column = base + spaces(base);
        continue;
      }
      if (!marker) break;
      const gap = marker[2].length;
      base = column + marker[1].length + (gap === 0 || gap > 4 ? 1 : gap);
      opened.push({ quote: false, column: base });
      column += marker[0].length;
      if (!gap) break;
    }
    const rest = line.slice(column);
    const near = column - base <= 3;
    const open = near ? FENCE_OPEN.exec(rest) : null;
    // A backtick fence's info string has no backtick: ```a``` on one line is a code span.
    const opensFence = open !== null && !(open[1][0] === '`' && open[2].includes('`'));
    // Type 7 starts a block only where no paragraph is open: none was, or a new container
    // on this line ended it. Otherwise its line is paragraph text, lazy or not.
    const paragraphOpen = segmentStart >= 0 && !opened.length;
    const block = near && !opensFence ? (HTML_BLOCKS.find(([pattern]) => pattern.test(rest)) ?? (!paragraphOpen && HTML_BLOCK_7[0].test(rest) ? HTML_BLOCK_7 : undefined)) : undefined;
    const heading = near && HEADING.test(rest);
    // A paragraph's lazy continuation line keeps the containers it does not repeat.
    if (opened.length || segmentStart < 0 || opensFence || block || heading) containers.length = matched;
    containers.push(...opened);
    if (open && opensFence) {
      closeSegment();
      const quoted = containers.some((container) => container.quote);
      fence = { char: open[1][0], length: open[1].length, depth: containers.length, quoted, start: opened.length ? lineStart + column : lineStart, end };
      if (quoted) ranges.push([lineStart + column, end]);
      continue;
    }
    if (block) {
      closeSegment();
      if (!block[1]?.test(rest)) html = { end: block[1], depth: containers.length };
      continue;
    }
    // Indented four or more without an open paragraph: an indented code block line. It is not
    // masked (see above), and a backtick run in it pairs only within the line, as before.
    if (!near && segmentStart < 0) {
      segments.push([lineStart, end]);
      continue;
    }
    if (opened.length || heading) closeSegment();
    if (segmentStart < 0) segmentStart = lineStart;
    segmentEnd = end;
    if (heading) closeSegment();
  }
  if (fence && !fence.quoted) ranges.push([fence.start, fence.end]);
  closeSegment();
  for (const [start, end] of segments) codeSpans(markdown, start, end, ranges);
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** Code spans between offsets: each backtick run closes at the next run of exactly its length, and
 * a run without one is literal text. A backtick after an odd number of backslashes is escaped, so
 * only the rest of its run may open a span; a closing run takes no escape (CommonMark).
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
    let [position, length] = runs[index];
    let backslashes = 0;
    while (position - backslashes > start && text[position - backslashes - 1] === '\\') backslashes++;
    if (backslashes % 2) {
      position++;
      length--;
    }
    const list = byLength.get(length);
    if (!list) continue;
    let next = cursor.get(length) ?? 0;
    while (next < list.length && list[next] <= index) next++;
    cursor.set(length, next);
    if (next === list.length) continue;
    const closer = list[next];
    ranges.push([position, runs[closer][0] + runs[closer][1]]);
    index = closer;
  }
}
