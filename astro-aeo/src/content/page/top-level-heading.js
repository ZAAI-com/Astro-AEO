// @ts-check

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Whether Markdown has a `# ` heading outside fenced code, read as the `markdown-no-h1` audit
 * rule reads it. A plugin that frames a page with `# title` leaves the title out when this holds,
 * so the companion keeps one top-level heading.
 * @param {string} markdown
 */
export function hasTopLevelHeading(markdown) {
  let fence = '';
  for (const line of markdown.split('\n')) {
    const match = FENCE.exec(line);
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length && match[2].trim() === '') fence = '';
    } else if (match && !(match[1][0] === '`' && match[2].includes('`'))) fence = match[1];
    else if (/^#[ \t]+\S/.test(line)) return true;
  }
  return false;
}
