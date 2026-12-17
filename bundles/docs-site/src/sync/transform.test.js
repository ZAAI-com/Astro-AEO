// @ts-check
import assert from 'node:assert/strict';
import { describe as suite, test } from 'node:test';
import { anchorsOf, describe, firstParagraph, headingAnchor, pageFile, rewriteLinks, sliceSection, takeTitle, themeImages, toYaml, withoutBlockMarkers, withoutLeadingHtml, withoutMaintainerNotes } from './transform.js';

suite('headingAnchor', () => {
  test('names an anchor the way GitHub does', () => {
    assert.equal(headingAnchor('Migrating to 2.0'), 'migrating-to-20');
    assert.equal(headingAnchor('`llms.txt` and [the index](x.md)'), 'llmstxt-and-the-index');
    assert.equal(headingAnchor('How do I ...?'), 'how-do-i-');
  });

  test('numbers a heading that repeats', () => {
    const seen = new Map();
    assert.deepEqual([headingAnchor('Example', seen), headingAnchor('Example', seen), headingAnchor('Options', seen)], ['example', 'example-1', 'options']);
  });
});

suite('anchorsOf', () => {
  test('collects headings and id anchors, and skips code', () => {
    const text = ['# Title', '<a id="old-name"></a>', '## Check it works', '```md', '## Not a heading', '```', 'Write `<a id="in-code">` yourself.'].join('\n');
    assert.deepEqual([...anchorsOf(text)], ['title', 'old-name', 'check-it-works']);
  });
});

suite('sliceSection', () => {
  const text = ['# Title', 'intro', '## Upgrading', 'notes', '```md', '## Contributing', '```', '## Contributing', 'thanks'].join('\n');

  test('cuts from one heading up to another, not counting headings in code', () => {
    assert.equal(sliceSection(text, '## Upgrading', '## Contributing'), ['## Upgrading', 'notes', '```md', '## Contributing', '```'].join('\n'));
    assert.equal(sliceSection(text, undefined, '## Upgrading'), '# Title\nintro');
    assert.equal(sliceSection(text), text);
  });

  test('fails on a heading the text does not have', () => {
    assert.throws(() => sliceSection(text, '## Upgrade'), /No heading "## Upgrade"/);
    assert.throws(() => sliceSection(text, '## Contributing', '## Upgrading'), /comes before/);
  });
});

suite('withoutBlockMarkers', () => {
  test('drops the markers of a generated block and keeps its text', () => {
    const page = 'Text.\n\n<!-- generated:numbers -->\n\n## Numbers and proof\n\n- One.\n\n<!-- /generated:numbers -->\n\n## Next\n';
    assert.equal(withoutBlockMarkers(page), 'Text.\n\n## Numbers and proof\n\n- One.\n\n## Next\n');
    assert.equal(withoutBlockMarkers('End.\n\n<!-- generated:a-1 -->\n\n**In numbers:** 1.\n\n<!-- /generated:a-1 -->\n'), 'End.\n\n**In numbers:** 1.\n\n');
  });

  test('leaves any other comment and a marker quoted in a sentence', () => {
    const page = '<!-- a note -->\n\nWrite `<!-- generated:numbers -->` above the heading.\n';
    assert.equal(withoutBlockMarkers(page), page);
  });
});

suite('withoutMaintainerNotes', () => {
  test('stops before the maintainer heading and keeps a text without one whole', () => {
    assert.equal(withoutMaintainerNotes('# A\nuser\n## Working on this code\nfiles', '## Working on this code'), '# A\nuser');
    assert.equal(withoutMaintainerNotes('# A\nuser', '## Working on this code'), '# A\nuser');
  });
});

suite('withoutLeadingHtml', () => {
  test('drops the header and the badges, and nothing after the first prose', () => {
    const text = ['<h1 align="center">', '  <picture></picture>', '</h1>', '', '<p align="center">badges</p>', '', 'Pitch.', '', '<p>kept</p>'].join('\n');
    assert.equal(withoutLeadingHtml(text), 'Pitch.\n\n<p>kept</p>');
  });
});

suite('takeTitle', () => {
  test('moves the opening heading out of the body', () => {
    assert.deepEqual(takeTitle('\n# `llms.txt` and more\n\nBody.\n\n## Example\n'), { title: 'llms.txt and more', body: 'Body.\n\n## Example\n', anchor: 'llmstxt-and-more' });
  });

  test('lets a given title win, and still drops the heading the text opens with', () => {
    assert.deepEqual(takeTitle('## Upgrading\n\nNotes.', 'Migrating to 2.0'), { title: 'Migrating to 2.0', body: 'Notes.\n', anchor: 'upgrading' });
    assert.deepEqual(takeTitle('Pitch.\n\n## Quick start', 'Astro-AEO'), { title: 'Astro-AEO', body: 'Pitch.\n\n## Quick start\n', anchor: '' });
  });

  test('fails when there is no title at all', () => {
    assert.throws(() => takeTitle('Just prose.'), /No title/);
  });
});

suite('firstParagraph and describe', () => {
  test('finds the first prose and makes it plain text', () => {
    const text = ['<a id="x"></a>', '', '| a | b |', '', '- item', '', 'Writes **two** files, `llms.txt` and', '[the full one](full.md).', '', 'Second paragraph.'].join('\n');
    assert.equal(firstParagraph(text), 'Writes two files, llms.txt and the full one.');
  });

  test('keeps a tag that is written as code, and drops one that is markup', () => {
    assert.equal(firstParagraph('One tag in the `<head>` of a page <b>keeps</b> it out.'), 'One tag in the <head> of a page keeps it out.');
    assert.deepEqual(takeTitle('# The `<head>` of a page\n\nBody.').title, 'The <head> of a page');
  });

  test('keeps whole sentences while they fit', () => {
    assert.equal(describe('One. Two is longer. Three.', 20), 'One. Two is longer.');
    assert.equal(describe('Short.', 20), 'Short.');
  });

  test('does not take the dot inside a file name for the end of a sentence', () => {
    assert.equal(describe('Writes llms.txt and index.md beside it. Then a much longer second sentence follows.', 45), 'Writes llms.txt and index.md beside it.');
  });

  test('cuts a first sentence that is too long at a word', () => {
    assert.equal(describe('A sentence that never seems to end at all', 20), 'A sentence that...');
  });
});

suite('rewriteLinks', () => {
  /** @param {string} target @param {string} kind */
  const mark = (target, kind) => `${kind}:${target}`;

  test('tells links from images, also for a badge inside a link', () => {
    assert.equal(rewriteLinks('[a](one.md) ![b](two.png) [![c](three.svg)](four.md "title")', mark), '[a](link:one.md) ![b](image:two.png) [![c](image:three.svg)](link:four.md "title")');
  });

  test('rewrites the attributes of inline HTML, each srcset candidate by itself', () => {
    assert.equal(rewriteLinks('<a href="a.md"><img src="b.png" srcset="c.png 1x, d.png 2x"></a>', mark), '<a href="link:a.md"><img src="image:b.png" srcset="image:c.png 1x, image:d.png 2x"></a>');
  });

  test('rewrites reference definitions and targets in angle brackets', () => {
    assert.equal(rewriteLinks('[ref]: <a b.md> "t"\n[x](<c d.md>)', mark), '[ref]: <link:a b.md> "t"\n[x](<link:c d.md>)');
  });

  test('leaves code blocks and code spans as written', () => {
    const text = ['```md', '[a](one.md)', '```', 'Write `[a](one.md)` or [b](two.md).'].join('\n');
    assert.equal(rewriteLinks(text, mark), ['```md', '[a](one.md)', '```', 'Write `[a](one.md)` or [b](link:two.md).'].join('\n'));
  });
});

suite('themeImages', () => {
  test('turns a light and dark picture into two images Starlight switches', () => {
    const text = ['<p align="center">', '  <picture>', '    <source media="(prefers-color-scheme: dark)" srcset="/readme/dark.png">', '    <img src="/readme/light.png" alt="A build" width="100%">', '  </picture>', '</p>'].join('\n');
    assert.equal(themeImages(text), ['<p align="center">', '  <img class="light:sl-hidden" src="/readme/dark.png" alt="A build" width="100%"><img class="dark:sl-hidden" src="/readme/light.png" alt="A build" width="100%">', '</p>'].join('\n'));
  });

  test('leaves a picture of another shape alone', () => {
    const text = '<picture><source srcset="a.webp" type="image/webp"><img src="a.png" alt=""></picture>';
    assert.equal(themeImages(text), text);
  });
});

suite('toYaml and pageFile', () => {
  test('quotes every string and nests objects and lists', () => {
    const data = {
      title: 'Example: a "blog"',
      draft: false,
      hero: {
        tagline: 'Ready.',
        actions: [
          { text: 'Go', link: '/start/' },
          { text: 'Code', link: 'https://x.example' },
        ],
      },
    };
    assert.equal(toYaml(data), ['title: "Example: a \\"blog\\""', 'draft: false', 'hero:', '  tagline: "Ready."', '  actions:', '    - text: "Go"', '      link: "/start/"', '    - text: "Code"', '      link: "https://x.example"'].join('\n'));
  });

  test('puts the frontmatter above the body', () => {
    assert.equal(pageFile({ title: 'A' }, 'Body.\n'), '---\ntitle: "A"\n---\n\nBody.\n');
  });
});
