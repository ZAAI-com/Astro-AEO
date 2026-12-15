import { describe, expect, test } from 'vitest';
import { htmlTableShape, isHtmlTableBlock } from './html-table.js';

const head = '<table><thead><tr><th scope="col">Product</th><th scope="col">Features</th><th scope="col" colspan="2">Notes</th></tr></thead><tbody>';
const row = (/** @type {number} */ n) => `<tr><th scope="row">Product ${n}</th><td><ul><li>Feature A</li><li>Feature B</li></ul></td><td></td><td>Note ${n}</td></tr>`;
const tail = '</tbody></table>';

describe('htmlTableShape', () => {
  test('cuts a one-line table between body rows, the header and wrappers outside the items', () => {
    const block = `${head}${row(1)}${row(2)}${row(3)}${tail}`;
    expect(isHtmlTableBlock(block)).toBe(true);
    expect(htmlTableShape(block)).toEqual({ prefix: head, items: [row(1), row(2), row(3)], separator: '', suffix: tail });
  });

  test('keeps a caption and attributes in the prefix and the line breaks of an authored table', () => {
    const block = ['<TABLE class="wide">', '<caption>Plans</caption>', '<THEAD><TR><TH>Plan</TH><TH>Price</TH></TR></THEAD>', '<TBODY>', '<TR><TD>A</TD><TD>1</TD></TR>', '<TR><TD>B</TD><TD>2</TD></TR>', '</TBODY>', '</TABLE>'].join('\n');
    const shape = htmlTableShape(block);
    expect(shape).toEqual({
      prefix: '<TABLE class="wide">\n<caption>Plans</caption>\n<THEAD><TR><TH>Plan</TH><TH>Price</TH></TR></THEAD>\n<TBODY>\n',
      items: ['<TR><TD>A</TD><TD>1</TD></TR>', '<TR><TD>B</TD><TD>2</TD></TR>'],
      separator: '\n',
      suffix: '\n</TBODY>\n</TABLE>',
    });
    expect(`${shape?.prefix}${shape?.items.join(shape.separator)}${shape?.suffix}`).toBe(block);
  });

  test('takes the leading rows of only <th> cells as the header when there is no <thead>', () => {
    const header = '<tr><th>Plan</th><th>Price</th></tr>';
    const body = ['<tr><th>A</th><td>1</td></tr>', '<tr><td>B</td><td>2</td></tr>'];
    expect(htmlTableShape(`<table>${header}${body.join('')}</table>`)).toEqual({ prefix: `<table>${header}`, items: body, separator: '', suffix: '</table>' });
    expect(htmlTableShape(`<table><tbody>${header}${body.join('')}</tbody></table>`)).toEqual({ prefix: `<table><tbody>${header}`, items: body, separator: '', suffix: '</tbody></table>' });
    // No header at all: every row is a body row, and only the wrappers repeat.
    expect(htmlTableShape(`<table><tbody>${body.join('')}</tbody></table>`)?.items).toEqual(body);
  });

  test('binds the rows a body rowspan covers into one item', () => {
    const spanned = ['<tr><td rowspan="3">A</td><td>1</td></tr>', '<tr><td>2</td></tr>', '<tr><td>3</td></tr>'];
    const nested = ['<tr><td rowspan=2>B</td><td>4</td></tr>', "<tr><td rowspan='2'>5</td></tr>", '<tr><td>6</td></tr>'];
    const shape = htmlTableShape(`${head}${row(1)}${spanned.join('')}${nested.join('')}${row(2)}${tail}`);
    // A span that starts inside a group extends it.
    expect(shape?.items).toEqual([row(1), spanned.join(''), nested.join(''), row(2)]);
    // rowspan="0" binds the rest of the body; a span past the end stops there.
    expect(htmlTableShape(`${head}${row(1)}<tr><td rowspan="0">A</td></tr>${row(2)}${row(3)}${tail}`)?.items).toEqual([row(1), `<tr><td rowspan="0">A</td></tr>${row(2)}${row(3)}`]);
    expect(htmlTableShape(`${head}${row(1)}<tr><td rowspan="9">A</td></tr>${row(2)}${tail}`)?.items).toEqual([row(1), `<tr><td rowspan="9">A</td></tr>${row(2)}`]);
    // A rowspan written inside another attribute's value is not a span.
    expect(htmlTableShape(`${head}<tr><td title="rowspan=3">A</td></tr>${row(1)}${tail}`)?.items).toEqual(['<tr><td title="rowspan=3">A</td></tr>', row(1)]);
  });

  test('reads a <tr> inside a quoted attribute as text', () => {
    const quoted = '<tr><td><a href="/x" title="<tr>">x</a></td></tr>';
    expect(htmlTableShape(`${head}${quoted}${row(1)}${tail}`)?.items).toEqual([quoted, row(1)]);
  });

  test('returns null for what the cut cannot repeat or keep whole', () => {
    const body = `${row(1)}${row(2)}`;
    for (const block of [
      'A paragraph.',
      `<div>${head}${body}${tail}</div>`,
      `Text ${head}${body}${tail}`,
      `${head}${body}${tail} after`,
      `${head}${body}</tbody><tfoot><tr><td>Total</td></tr></tfoot></table>`,
      `${head}${row(1)}<tr><td><table><tr><td>x</td></tr></table></td></tr>${tail}`,
      `${head}${row(1)}</tbody><tbody>${row(2)}${tail}`,
      `<table><thead><tr><th>A</th></tr></thead><thead><tr><th>B</th></tr></thead><tbody>${body}${tail}`,
      `${head}${row(1)}<!-- note -->${row(2)}${tail}`,
      `${head}${row(1)}<tr><td><script>x</script></td></tr>${tail}`,
      `${head}${row(1)}text${row(2)}${tail}`,
      `${head}<tr><td>open${row(1)}${tail}`,
      `${head}</tr>${row(1)}${tail}`,
      `<table><tbody>${body}</tbody><thead><tr><th>Late</th></tr></thead></table>`,
      `${head}${tail}`,
      `<table><tr><th rowspan="2">H</th><th>I</th></tr><tr><td>1</td></tr><tr><td>2</td></tr></table>`,
      `<table><tr><th>H</th></tr><tr><th>I</th></tr></table>`,
    ]) {
      expect(htmlTableShape(block), block).toBeNull();
    }
    expect(isHtmlTableBlock('    <table><tr><td>x</td></tr></table>')).toBe(false);
  });
});
