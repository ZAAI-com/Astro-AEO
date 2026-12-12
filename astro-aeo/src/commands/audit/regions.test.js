// @ts-check
import { describe, it, expect } from 'vitest';
import { htmlRegions, regionLocator, markdownRegion, markdownCodeRanges, maskMarkdownCode } from './regions.js';
import { extractPageFacts } from './facts.js';
import { auditPages } from './site-rules.js';

describe('audited-byte source regions', () => {
  it('uses UTF-16 one-based columns and exclusive ends across newline spellings', () => {
    const locate = regionLocator('😀x\r\na\rb\nc');
    expect(locate(2, 3)).toEqual({ line: 1, column: 3, endLine: 1, endColumn: 4 });
    expect(locate(7, 8)).toEqual({ line: 3, column: 1, endLine: 3, endColumn: 2 });
  });
  it('ignores fake tags in comments, raw text, and ambiguous attributes', () => {
    const regions = htmlRegions('<!-- <a href="fake"> --><script>"<a href=bad>"</script><textarea><a href=bad></textarea><a href=x href=y><a href="/ok?a=1&amp;b=2">');
    expect(regions.filter((tag) => tag.tag === 'a')).toHaveLength(1);
    expect(regions.at(-1)?.attrs.href).toBe('/ok?a=1&b=2');
  });
  it('locates only the actual rendered link and does not invent missing element regions', () => {
    const html = '<html lang="en">\n<body><!--<a href="/missing">-->\n<a href="/missing">broken</a></body></html>';
    const page = extractPageFacts(html, { url: '/', file: '/index.html' });
    const findings = auditPages([page], { links: { resolve: () => ({ key: '/missing', fragment: '' }), lookup: () => undefined } });
    expect(findings.find((item) => item.ruleId === 'link-internal-broken')).toMatchObject({ file: '/index.html', locationSource: 'rendered-html', location: { line: 3, column: 1, endColumn: 20 } });
    const description = findings.find((item) => item.ruleId === 'description-missing');
    expect(description).toBeDefined();
    expect(description?.location).toBeUndefined();
  });
  it('locates companion residue after code examples, not guessed source files', () => {
    const markdown = '# Heading\n\n```html\n<div>example</div>\n```\n\n<div>real</div>';
    expect(markdownRegion(markdown, /<div/i)).toMatchObject({ line: 7, column: 1 });
    const page = extractPageFacts('<main>content</main>', { url: '/', file: '/index.html', markdown, markdownFile: '/index.md' });
    expect(auditPages([page]).find((item) => item.ruleId === 'markdown-html-residue')).toMatchObject({ file: '/index.md', locationSource: 'markdown', location: { line: 7, column: 1 } });
  });
  it('refuses shifted JSON-LD source ordinals when a tag is ambiguous', () => {
    const html = '<script type="application/ld+json" type="application/ld+json">{bad}</script>\n<script type="application/ld+json">{bad}</script>';
    const page = extractPageFacts(html, { url: '/', file: '/index.html' });
    const malformed = auditPages([page]).filter((item) => item.ruleId === 'authored-jsonld-malformed');
    expect(malformed.length).toBeGreaterThan(0);
    expect(malformed.every((item) => !item.location)).toBe(true);
  });
  it('skips inert template markup when locating a rendered link', () => {
    const html = '<html lang="en">\n<body><template><a href="/missing">x</a></template>\n<a href="/missing">broken</a></body></html>';
    const page = extractPageFacts(html, { url: '/', file: '/index.html' });
    const findings = auditPages([page], { links: { resolve: () => ({ key: '/missing', fragment: '' }), lookup: () => undefined } });
    expect(findings.find((item) => item.ruleId === 'link-internal-broken')).toMatchObject({ location: { line: 3, column: 1 } });
  });
  it('masks indented fences and multi-backtick code spans before locating residue', () => {
    expect(markdownRegion('   ```html\n<div>a</div>\n   ```\n\n<div>real</div>', /<div/i)).toMatchObject({ line: 5, column: 1 });
    expect(markdownRegion('Use ``<div>`` here.\n<div>real</div>', /<div/i)).toMatchObject({ line: 2, column: 1 });
    // An unclosed `` run and a lone backtick are literal text, so the markup stays visible.
    expect(markdownRegion('a ``x <div>y</div> ` z', /<div/i)).toMatchObject({ line: 1, column: 7 });
  });
  it.each([
    ['fences in list items', '1.  Step\n\n    ```html\n    <div>a</div>\n    ```\n\n<div>real</div>', 7],
    ['fences on a list marker line', '-   ```html\n    <div>a</div>\n    ```\n-   next\n\n<div>real</div>', 6],
    ['tilde fences', '~~~html\n<div>a</div>\n~~~\n\n<div>real</div>', 5],
    ['a fence line with an info string, which does not close', '```md\n```js\n<div>a</div>\n```\n\n<div>real</div>', 6],
    ['code spans across a line break', 'Use `a\nb <div>` here.\n\n<div>real</div>', 4],
    ['fences closed by the end of their list item', '-   a\n\n    ```\n    <div>code</div>\n<div>real</div>', 5],
    ['tilde fences in a block quote', '> ~~~html\n> <div>a</div>\n> ~~~\n\n<div>real</div>', 5],
    ['fences closed by a longer run in a block quote', '> ```html\n> <div>a</div>\n> `````\n\n<div>real</div>', 5],
    ['fences closed by the end of their block quote, with no lazy line', '> ```html\n> <div>a</div>\n<div>real</div>', 3],
    ['fences closed by a line with fewer quote markers', '> > ```html\n> > <div>a</div>\n> ```\n<div>real</div>', 4],
    ['fences in a list item in a block quote', '> 1.  Step\n>\n>     ```html\n>     <div>a</div>\n>     ```\n\n<div>real</div>', 7],
    ['fences in a block quote in a list item', '-   a\n\n    > ```html\n    > <div>a</div>\n    > ```\n\n<div>real</div>', 7],
    ['fences after a tab that follows the quote marker', '>\t~~~html\n>\t<div>a</div>\n>\t~~~\n\n<div>real</div>', 5],
    ['fences after a tab on a continued block quote', '> intro\n>\t```\n>\t<div>a</div>\n>\t````\n\n<div>real</div>', 6],
    ['an unclosed fence after a tab, ended by its block quote', '>\t```html\n>\t<div>a</div>\n\n<div>real</div>', 4],
  ])('masks %s before locating residue', (_name, markdown, line) => {
    expect(markdownRegion(markdown, /<div/i)).toMatchObject({ line, column: 1 });
  });
  it('masks an unclosed fence to the end, and nothing across a blank line or in an indented block', () => {
    expect(markdownRegion('# T\n\n```html\n<div>x</div>\n', /<div/i)).toBeUndefined();
    expect(markdownRegion('Use `a\n\n<div>` here.', /<div/i)).toMatchObject({ line: 3, column: 1 });
    expect(markdownRegion('    ```\n<div>real</div>\n    ```', /<div/i)).toMatchObject({ line: 2, column: 1 });
  });
  it('pairs no backticks across an HTML block or from an escaped backtick', () => {
    // An HTML block (type 6) interrupts the paragraph, so the two backticks are literal.
    expect(markdownRegion('Use the ` key\n<div class="layout">\nPress ` again', /<div/i)).toMatchObject({ line: 2, column: 1 });
    // A comment block (type 2) runs past a blank line to its `-->`, and holds no code span.
    expect(markdownRegion('<!--\n\nUse ` <div>real</div> ` here -->', /<div/i)).toMatchObject({ line: 3, column: 7 });
    // An escaped backtick opens nothing; the rest of its run still may, and a closer takes no escape.
    expect(markdownRegion('Type \\` then <div> then \\` here.', /<div/i)).toMatchObject({ line: 1, column: 14 });
    expect(markdownRegion('\\``<div>` and <div>real</div>', /<div/i)).toMatchObject({ line: 1, column: 15 });
    expect(markdownRegion('Use `a\\` <div>real</div>', /<div/i)).toMatchObject({ line: 1, column: 10 });
    // A lazy continuation line keeps the block quote, so the HTML block on the next line is in it.
    expect(markdownRegion('> a\nb `x\n> <div>` c', /<div/i)).toMatchObject({ line: 3, column: 3 });
  });
  // Each expectation matches micromark's reading of the same text.
  it.each([
    ['a fence line inside it', '<custom-el>\n```\n<div>real</div>\n```', 3, 1],
    ['a backtick run inside it', '<x-tag>\nUse ` <div>real</div> `', 2, 7],
    ['a closing tag', '</x-tag>\nUse ` <div>real</div> `', 2, 7],
    ['quoted and unquoted attributes', `<a href="/x" title='t' data-x=y>\nUse \` <div>real</div> \``, 2, 7],
    ['a self-closing tag between spaces', '  <x-y/>  \nUse ` <div>real</div> `', 2, 7],
    ['a closing tag of a type 1 name', '</pre>\n```\n<div>real</div>', 3, 1],
    ['indentation of three spaces', 'a\n\n   <x-tag>\n```\n<div>real</div>', 5, 1],
    ['a block quote', '> <x-tag>\n> ```\n> <div>real</div>', 3, 3],
    ['a list item', '- <x-tag>\n  ```\n  <div>real</div>', 3, 3],
    ['a block quote that ends a paragraph', 'text\n> <x-tag>\n> ```\n> <div>real</div>', 4, 3],
  ])('reads a line holding only one tag as an HTML block (type 7), with %s', (_name, markdown, line, column) => {
    expect(markdownRegion(markdown, /<div/i)).toMatchObject({ line, column });
  });
  it.each([
    ['a paragraph it cannot interrupt', 'text\n<custom-el>\n```\n<div>a</div>\n```\n\n<div>real</div>', 7, 1],
    ['a blank line, which ends it', '<custom-el>\n\n```\n<div>a</div>\n```\n\n<div>real</div>', 7, 1],
    ['text after the tag', '<b>bold</b>\nUse ` <div>a</div> `\n\n<div>real</div>', 4, 1],
    ['an unclosed attribute value', '<a href="x\nUse ` <div>a</div> `\n\n<div>real</div>', 4, 1],
    ['a backtick in an unquoted value', '<a b=`c`>\nUse ` <div>a</div> `\n\n<div>real</div>', 4, 1],
    ['four spaces of indentation, which make it indented code', '    <x-tag>\n```\n<div>a</div>\n```\n\n<div>real</div>', 6, 1],
    ['a lazy continuation line of a quoted paragraph', '> a\n<x-tag>\n`<div>` and <div>real</div>', 3, 13],
  ])('still masks code next to a tag line with %s', (_name, markdown, line, column) => {
    expect(markdownRegion(markdown, /<div/i)).toMatchObject({ line, column });
  });
  it('masks a block-quoted fence line by line, after the quote markers', () => {
    const markdown = '> ```\n> <div>\n>\n> ```\nnext';
    expect(markdownCodeRanges(markdown)).toEqual([
      [2, 5],
      [8, 13],
      [18, 21],
    ]);
    expect(maskMarkdownCode(markdown)).toBe('>    \n>      \n>\n>    \nnext');
  });
  it('keeps every offset and newline when masking code', () => {
    const markdown = '# T\r\n\r\n```html\r\n<div>a</div>\r\n```\r\nUse ``x`` and `y`.\n';
    const masked = maskMarkdownCode(markdown);
    expect(masked).toBe('# T\r\n\r\n       \r\n            \r\n   \r\nUse       and    .\n');
    expect(markdownCodeRanges(markdown)).toEqual([
      [7, 33],
      [39, 44],
      [49, 52],
    ]);
  });
});
