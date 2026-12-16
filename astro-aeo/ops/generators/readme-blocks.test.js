// @ts-check
// The READMEs show numbers nobody types: this fails when a committed README differs from
// what the generator would write, or when a README that owes a block has none. To fix a
// failure, run `pnpm run readme:numbers`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { REPO_ROOT } from '../lib/paths.mjs';
import { applyBlocks, blockIds, blocksOf } from './readme-blocks.mjs';
import { readFacts } from './readme-facts.mjs';

const facts = readFacts();
const table = blocksOf(facts);
/** @param {string} path Repository-relative. */
const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** The sections of the front page that show no number: they hold no claim to back. */
const WITHOUT_NUMBERS = ['Contributing', 'License'];

describe('applyBlocks', () => {
  const blocks = { numbers: () => '**In numbers:** 3.', action: () => '```yaml\nuses: x@1\n```' };

  test('writes each block between its markers and leaves the rest', () => {
    const text = 'Intro.\n\n<!-- generated:numbers -->\nold\n<!-- /generated:numbers -->\n\n## Next\n\n<!-- generated:action --><!-- /generated:action -->\n';
    const written = applyBlocks(text, blocks);
    expect(written).toBe('Intro.\n\n<!-- generated:numbers -->\n\n**In numbers:** 3.\n\n<!-- /generated:numbers -->\n\n## Next\n\n<!-- generated:action -->\n\n```yaml\nuses: x@1\n```\n\n<!-- /generated:action -->\n');
    expect(applyBlocks(written, blocks)).toBe(written);
    expect(blockIds(written)).toEqual(['numbers', 'action']);
  });

  test('gives a block the README without its blocks, so a count of the page does not count itself', () => {
    const counting = { numbers: (/** @type {string} */ text) => `## Numbers and proof\n\n${text.split('\n').filter((line) => line.startsWith('## ')).length} sections.` };
    const once = applyBlocks('## A\n\n## B\n\n<!-- generated:numbers --><!-- /generated:numbers -->\n', counting);
    expect(once).toContain('2 sections.');
    expect(applyBlocks(once, counting)).toBe(once);
  });

  test('refuses a README and a table that name different blocks', () => {
    expect(() => applyBlocks('No markers.', blocks, 'a.md')).toThrow('a.md: add the markers <!-- generated:numbers --> and <!-- /generated:numbers -->');
    expect(() => applyBlocks('<!-- generated:other --><!-- /generated:other -->', blocks, 'a.md')).toThrow('a.md: no generated block is named "other"');
    const twice = '<!-- generated:numbers --><!-- /generated:numbers -->\n<!-- generated:numbers --><!-- /generated:numbers -->\n<!-- generated:action --><!-- /generated:action -->';
    expect(() => applyBlocks(twice, blocks, 'a.md')).toThrow('a.md: the block "numbers" appears twice');
  });
});

describe('the facts', () => {
  test('are read from the code, and none is empty', () => {
    expect(facts.rules.total).toBeGreaterThan(200);
    expect(facts.rules.total).toBe(facts.rules.categories.reduce((sum, category) => sum + facts.rules.inCategory(category), 0));
    expect(facts.rules.total).toBe(facts.rules.withSeverity('error') + facts.rules.withSeverity('warning') + facts.rules.withSeverity('info'));
    expect(facts.options.total).toBe(facts.options.sections.reduce((sum, section) => sum + facts.options.under(section), 0));
    expect(facts.components.length).toBeGreaterThan(0);
    expect(facts.commands.top).toContain('audit');
    expect(facts.commands.of('report').length).toBeGreaterThan(0);
    expect(facts.action.inputs).toContain('fail-on');
    expect(facts.adapters).toContain('node');
    expect(facts.edgeHosts.length).toBeGreaterThan(0);
    expect(facts.examples.map((example) => example.name)).toContain('blog');
    expect(facts.featurePages).toContain('astro-aeo/src/content/corpus/README.md');
    expect(facts.featurePages).not.toContain('astro-aeo/src/README.md');
  });

  test('measure every static example, and nothing else', () => {
    // The examples test compares each fresh build with its entry; this keeps the list aligned
    // in the unit suite too, where no example is built.
    const statics = facts.examples.filter((example) => !example.adapter && example.integration !== 'emdashAeo').map((example) => example.name);
    expect(Object.keys(facts.measured.examples)).toEqual(statics);
    for (const site of Object.values(facts.measured.examples)) expect(site.markdownBytes).toBeLessThan(site.htmlBytes);
  });
});

describe('README blocks', () => {
  test.each(Object.keys(table))('%s is current', (path) => {
    const text = read(path);
    expect(applyBlocks(text, table[path], path)).toBe(text);
  });

  test('every user-facing README has its block', () => {
    const owed = [...facts.featurePages, ...facts.examples.map((example) => `examples/${example.name}/README.md`), ...facts.guides.map((guide) => `docs/guides/${guide}`)];
    expect(owed.filter((path) => !Object.hasOwn(table[path] ?? {}, 'numbers'))).toEqual([]);
  });

  test('no other Markdown file carries a block marker', () => {
    const marked = execFileSync('git', ['grep', '-l', '-E', '^<!-- /?generated:[a-z0-9-]+ -->$', '--', '*.md'], { cwd: REPO_ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      // The npm copy of the front page is written by the README sync, markers and all.
      .filter((path) => path !== 'astro-aeo/README.md');
    expect(marked.filter((path) => !Object.hasOwn(table, path))).toEqual([]);
  });

  test('every section of the front page ends with its numbers', () => {
    const sections = read('README.md')
      .split(/^(?=## )/m)
      .slice(1);
    const lacking = sections.filter((section) => {
      const title = section.slice(3, section.indexOf('\n'));
      if (WITHOUT_NUMBERS.includes(title)) return false;
      const ids = blockIds(section).filter((id) => id.startsWith('numbers-'));
      // The block closes the section: only blank lines may follow its closing marker.
      return ids.length !== 1 || !new RegExp(`<!-- /generated:${ids[0]} -->\\s*$`).test(section);
    });
    expect(lacking.map((section) => section.slice(3, section.indexOf('\n')))).toEqual([]);
  });

  test('the front page and the audit page show the same workflow, on the current version', () => {
    const workflow = table['README.md'].action('');
    expect(workflow).toBe(table['astro-aeo/src/commands/audit/README.md'].action(''));
    expect(workflow).toContain(`uses: ZAAI-com/Astro-AEO@${facts.version}\n`);
    expect(read('README.md')).toContain(workflow);
    expect(read('astro-aeo/src/commands/audit/README.md')).toContain(workflow);
  });

  test('a feature page shows its numbers above the maintainer notes', () => {
    const misplaced = facts.featurePages.filter((path) => !/<!-- \/generated:numbers -->\n\n## Working on this code\n/.test(read(path)));
    expect(misplaced).toEqual([]);
  });
});
