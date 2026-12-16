// @ts-check
// Pure text transforms that turn a README of this repository into a page of the docs site.
// They take and return strings, so every one is tested without a file or a build. The starter
// and the package's README sync each walk Markdown links too; each tool keeps its own small
// walker, because each one is self-contained and rewrites links to a different end.

/**
 * GitHub's anchor for a heading: rendered text, lower-cased, punctuation dropped, each space
 * a hyphen. `seen` counts earlier uses, so a repeat gains `-1`, `-2`, and so on. Starlight
 * names heading anchors the same way, so an anchor that works on GitHub works on the site.
 *
 * @param {string} heading Heading source text, without the leading `#` markers.
 * @param {Map<string, number>} [seen]
 * @returns {string}
 */
export function headingAnchor(heading, seen) {
  const base = headingText(heading)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
  if (!seen) return base;
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

/**
 * The text GitHub builds a heading's anchor from, by the rule of the repository's link check
 * (`astro-aeo/testing/checks/docs-links.test.js`): links and images keep their label, tags
 * and backticks go. For the text a reader sees, use `plainText`.
 *
 * @param {string} heading
 * @returns {string}
 */
function headingText(heading) {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/`/g, '')
    .trim();
}

/**
 * A line of Markdown as the plain text a reader sees: a link or an image keeps its label,
 * tags and emphasis marks go, and a code span keeps what is inside it, tags included, so
 * `<head>` in backticks stays "<head>".
 *
 * @param {string} markdown
 * @returns {string}
 */
export function plainText(markdown) {
  return markdown
    .split(/((`+)(?:(?!\2)[\s\S])*?\2)/)
    .map((part, index) => {
      // split() with two groups yields text, span, inner backticks, text, ...
      if (index % 3 === 2) return '';
      if (index % 3 === 1) return part.replace(/^(`+)([\s\S]*)\1$/, '$2').trim();
      return part
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/(\*\*|__)(.+?)\1/g, '$2');
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The lines of a Markdown text with a flag for the ones inside a fenced code block (the
 * fence lines included). A heading or a link inside a fence is an example, not structure.
 *
 * @param {string} markdown
 * @returns {Array<{ line: string, code: boolean }>}
 */
function scan(markdown) {
  /** @type {string | null} */
  let fence = null;
  return markdown.split('\n').map((line) => {
    if (fence) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      return { line, code: true };
    }
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (open) fence = open[1];
    return { line, code: Boolean(open) };
  });
}

/** @param {string} line */
const headingOf = (line) => /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);

/** @param {string} line An inline code span is not prose: blank it. */
const withoutCodeSpans = (line) => line.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, (span) => ' '.repeat(span.length));

/**
 * Every anchor a Markdown text defines: its headings and its `<a id="...">` elements.
 *
 * @param {string} markdown
 * @returns {Set<string>}
 */
export function anchorsOf(markdown) {
  /** @type {Set<string>} */
  const anchors = new Set();
  const seen = new Map();
  for (const { line, code } of scan(markdown)) {
    if (code) continue;
    const heading = headingOf(line);
    if (heading) anchors.add(headingAnchor(heading[2], seen));
    for (const match of withoutCodeSpans(line).matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  }
  return anchors;
}

/**
 * The index of the first line that is exactly `heading` (a full heading line such as
 * `## Upgrading`) outside a code fence, or -1.
 *
 * @param {ReadonlyArray<{ line: string, code: boolean }>} lines
 * @param {string} heading
 * @returns {number}
 */
function indexOfHeading(lines, heading) {
  return lines.findIndex(({ line, code }) => !code && line.trim() === heading);
}

/**
 * The part of a text from the heading line `from` up to, not including, the heading line
 * `until`. Either may be left out. A heading that is named but missing is an error: the
 * source changed, and a page that silently became the whole file would hide it.
 *
 * @param {string} markdown
 * @param {string} [from]
 * @param {string} [until]
 * @returns {string}
 */
export function sliceSection(markdown, from, until) {
  const lines = scan(markdown);
  const start = from ? indexOfHeading(lines, from) : 0;
  if (start < 0) throw new Error(`No heading "${from}"`);
  const end = until ? indexOfHeading(lines, until) : lines.length;
  if (end < 0) throw new Error(`No heading "${until}"`);
  if (end < start) throw new Error(`"${until}" comes before "${from}"`);
  return lines
    .slice(start, end)
    .map(({ line }) => line)
    .join('\n');
}

/**
 * A feature README up to the heading its maintainer notes start at. A text without that
 * heading comes back whole.
 *
 * @param {string} markdown
 * @param {string} heading
 * @returns {string}
 */
export function withoutMaintainerNotes(markdown, heading) {
  return indexOfHeading(scan(markdown), heading) < 0 ? markdown : sliceSection(markdown, undefined, heading);
}

/**
 * Drops the marker comments around a generated block (`<!-- generated:numbers -->` and
 * `<!-- /generated:numbers -->`, see `astro-aeo/ops/generators/readme-blocks.mjs`), each with
 * the blank line after it. The block's text stays: only the markers mean nothing on a page, and
 * a Markdown copy of the page should not carry them.
 *
 * @param {string} markdown
 * @returns {string}
 */
export function withoutBlockMarkers(markdown) {
  return markdown.replace(/^<!-- \/?generated:[a-z0-9-]+ -->\n(?:\n|$)/gm, '');
}

/**
 * Drops the HTML blocks a text opens with (the centered header image and the badges of the
 * root README), up to the first line of prose.
 *
 * @param {string} markdown
 * @returns {string}
 */
export function withoutLeadingHtml(markdown) {
  const lines = markdown.split('\n');
  let index = 0;
  while (index < lines.length) {
    if (lines[index].trim() === '') index++;
    else if (/^\s*</.test(lines[index])) while (index < lines.length && lines[index].trim() !== '') index++;
    else break;
  }
  return lines.slice(index).join('\n');
}

/**
 * Splits a page's text into its title and its body. Starlight prints the title itself, so
 * the heading a text opens with (the README's own `# Title`, or the heading a part starts
 * at) leaves the body. A title that is given wins over the heading's text. `anchor` is the
 * anchor of the heading that left, `''` when the text opened with none: a link to it now
 * means the top of the page.
 *
 * @param {string} markdown
 * @param {string} [title]
 * @returns {{ title: string, body: string, anchor: string }}
 */
export function takeTitle(markdown, title) {
  const lines = markdown.split('\n');
  const first = lines.findIndex((line) => line.trim() !== '');
  const heading = first < 0 ? null : headingOf(lines[first]);
  const body = (heading ? lines.slice(first + 1) : lines).join('\n').trim();
  const text = title ?? (heading ? plainText(heading[2]) : '');
  if (!text) throw new Error('No title: the text opens with no heading and none was given');
  return { title: text, body: `${body}\n`, anchor: heading ? headingAnchor(heading[2]) : '' };
}

/**
 * The first paragraph of prose as plain text: no heading, list, table, quote, HTML or code.
 *
 * @param {string} markdown
 * @returns {string}
 */
export function firstParagraph(markdown) {
  /** @type {string[]} */
  const paragraph = [];
  for (const { line, code } of scan(markdown)) {
    const prose = !code && line.trim() !== '' && !/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|[|>]|<|!\[|---+\s*$)/.test(line);
    if (prose) paragraph.push(line.trim());
    else if (paragraph.length > 0) break;
  }
  return plainText(paragraph.join(' '));
}

/**
 * A page description of at most `max` characters: whole sentences while they fit, and a
 * first sentence that is too long by itself cut at a word, with three dots.
 *
 * @param {string} text
 * @param {number} [max]
 * @returns {string}
 */
export function describe(text, max = 160) {
  if (text.length <= max) return text;
  // A sentence ends at a mark that a space follows: the dot in `llms.txt` ends nothing.
  let kept = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = kept ? `${kept} ${sentence}` : sentence;
    if (next.length > max) break;
    kept = next;
  }
  if (kept) return kept;
  const cut = text.slice(0, max - 3);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).trimEnd()}...`;
}

/**
 * Whether the `](` at `close` ends the label of an image (`![alt](src)`) and not of a link.
 * The label's opening bracket is found by depth, so the link around a badge,
 * `[![alt](image)](page)`, is told from the image inside it.
 *
 * @param {string} text
 * @param {number} close Index of the `]`.
 * @returns {boolean}
 */
function closesImageLabel(text, close) {
  let depth = 0;
  for (let index = close - 1; index >= 0; index--) {
    if (text[index] === ']') depth++;
    else if (text[index] === '[') {
      if (depth === 0) return text[index - 1] === '!';
      depth--;
    }
  }
  return false;
}

/**
 * @param {string} raw A link target as written, possibly in angle brackets.
 * @param {(target: string) => string} change
 * @returns {string}
 */
function rewrap(raw, change) {
  return raw.startsWith('<') && raw.endsWith('>') ? `<${change(raw.slice(1, -1))}>` : change(raw);
}

/**
 * Passes every link and image target of a Markdown text through `change` and returns the
 * text with the answers: inline links and images, reference definitions, and the `href`,
 * `src` and `srcset` of inline HTML. Code blocks and code spans stay as written.
 *
 * @param {string} markdown
 * @param {(target: string, kind: 'link' | 'image') => string} change
 * @returns {string}
 */
export function rewriteLinks(markdown, change) {
  /** @param {string} target */
  const link = (target) => change(target, 'link');
  /** @param {string} target */
  const image = (target) => change(target, 'image');
  // `srcset` lists candidates, each a source and an optional width or density.
  /** @param {string} value */
  const srcset = (value) =>
    value
      .split(',')
      .map((candidate) => candidate.replace(/^(\s*)(\S+)/, (_match, space, source) => `${space}${image(source)}`))
      .join(',');
  return scan(markdown)
    .map(({ line, code }) => {
      if (code) return line;
      const definition = /^(\s{0,3}\[[^\]]+\]:\s+)(<[^>]*>|\S+)(.*)$/.exec(line);
      if (definition) return `${definition[1]}${rewrap(definition[2], link)}${definition[3]}`;
      return line
        .split(/((`+)(?:(?!\2)[\s\S])*?\2)/)
        .map((part, index) => {
          // split() with two groups yields text, span, inner backticks, text, ...
          if (index % 3 !== 0) return index % 3 === 1 ? part : '';
          return part
            .replace(/(\]\(\s*)(<[^>]*>|[^)\s]+)/g, (_match, head, raw, offset, whole) => `${head}${rewrap(raw, closesImageLabel(whole, offset) ? image : link)}`)
            .replace(/(\b(href|src|srcset)=")([^"]*)(")/g, (_match, head, name, target, tail) => `${head}${name === 'href' ? link(target) : name === 'src' ? image(target) : srcset(target)}${tail}`);
        })
        .join('');
    })
    .join('\n');
}

/**
 * Turns the light and dark image pairs of a README into Starlight's. GitHub picks by the
 * visitor's system setting (`<picture>` with `prefers-color-scheme`); Starlight has its own
 * theme switch, so the site gets both images and hides one by the theme's class.
 *
 * @param {string} markdown
 * @returns {string}
 */
export function themeImages(markdown) {
  return markdown.replace(
    /<picture>\s*<source\s+media="\(prefers-color-scheme:\s*dark\)"\s+srcset="([^"]+)"\s*\/?>\s*<img\s+src="([^"]+)"([^>]*?)\s*\/?>\s*<\/picture>/g,
    (_match, dark, light, rest) => `<img class="light:sl-hidden" src="${dark}"${rest}><img class="dark:sl-hidden" src="${light}"${rest}>`,
  );
}

/**
 * A value as YAML, with every string double-quoted (a JSON string is a YAML string), so no
 * title or description can be read as something else.
 *
 * @param {unknown} value
 * @param {string} [indent]
 * @returns {string}
 */
export function toYaml(value, indent = '') {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        const text = toYaml(item, `${indent}  `);
        return isNested(item) ? `${indent}- ${text.trimStart()}` : `${indent}- ${text}`;
      })
      .join('\n');
  }
  if (isNested(value)) {
    return Object.entries(/** @type {Record<string, unknown>} */ (value))
      .map(([key, item]) => (isNested(item) ? `${indent}${key}:\n${toYaml(item, `${indent}  `)}` : `${indent}${key}: ${toYaml(item)}`))
      .join('\n');
  }
  return JSON.stringify(value);
}

/** @param {unknown} value */
const isNested = (value) => typeof value === 'object' && value !== null;

/**
 * A page file: its frontmatter, then its body.
 *
 * @param {Record<string, unknown>} data
 * @param {string} body
 * @returns {string}
 */
export function pageFile(data, body) {
  return `---\n${toYaml(data)}\n---\n\n${body}`;
}
