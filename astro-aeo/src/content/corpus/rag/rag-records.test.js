import { expect, test } from 'vitest';
import { planRagRecords, isRagRecord, serializeRagRecords, validateRagReplacement } from './rag-records.js';
import { countApproximateTokens, BUILTIN_TOKENIZER_IDENTITY } from '../corpus-tokenizer.js';
import { sha256Digest } from '../../../base/shared/hash.js';

const page = (pathname = '/guide', extra = {}) => ({
  pathname,
  url: `https://example.test${pathname}`,
  canonicalUrl: `https://example.test${pathname}`,
  title: 'Guide',
  locale: 'en',
  language: 'en',
  markdown: '# Guide\n\nFirst paragraph.\n\n## Next\n\nSecond paragraph.',
  source: { body: 'RAW MDX SECRET <Component />' },
  html: '<main>RAW HTML</main>',
  ...extra,
});
const input = { maxTokens: 14, tokenizer: BUILTIN_TOKENIZER_IDENTITY, count: async (text) => countApproximateTokens(text) };

test('records disclose actual tokenizer counts, hashes, headings, flat metadata and no raw source', async () => {
  const { records } = await planRagRecords([page()], input);
  expect(records.map((item) => item.kind)).toEqual(['page', 'chunk', 'chunk']);
  for (const record of records) {
    expect(isRagRecord(record)).toBe(true);
    expect(record.tokenCount).toBe(countApproximateTokens(record.text));
    expect(record.hash).toBe(await sha256Digest(record.text));
    expect(record.pageHash).toBe(records[0].hash);
    expect(record.tokenizer).toEqual(BUILTIN_TOKENIZER_IDENTITY);
  }
  expect(records[2].headings).toEqual(['# Guide', '## Next']);
  expect(records[2].text).toBe('## Next\n\nSecond paragraph.');
  expect(serializeRagRecords(records)).not.toMatch(/RAW MDX|Component|RAW HTML|source/);
});

test('stable identities survive edits and input reordering but distinguish locale/version/origin', async () => {
  const before = await planRagRecords([page('/a'), page('/b')], input);
  const after = await planRagRecords([page('/b'), page('/a', { markdown: '# Guide\n\nEdited paragraph.\n\n## Next\n\nSecond paragraph.' })], input);
  expect(before.records.map((record) => record.id)).toEqual(after.records.map((record) => record.id));
  expect(before.records[0].pageHash).not.toBe(after.records[0].pageHash);
  const identities = await planRagRecords([page(), page('/guide', { locale: 'de' }), page('/guide', { version: 'v1' }), page('/guide', { canonicalUrl: 'https://other.test/guide' })], input);
  expect(new Set(identities.records.filter((record) => record.kind === 'page').map((record) => record.id)).size).toBe(4);
  await expect(planRagRecords([page(), page()], input)).rejects.toThrow(/Duplicate/);
});

test('indivisible fences and headings stay whole, even oversized and with non-additive counters', async () => {
  const text = '## Fence\n\n```js\nconst x = "' + 'long '.repeat(40) + '";\n```';
  const { records, diagnostics } = await planRagRecords([page('/code', { markdown: text })], input);
  expect(records[1].text).toBe(text);
  expect(records[1].oversized).toBe(true);
  expect(diagnostics).toEqual([expect.objectContaining({ code: 'rag-chunk-over-budget', pathname: '/code' })]);
  const nonAdditive = await planRagRecords([page()], { ...input, maxTokens: 5, count: async (text) => (text.includes('Second') && text.includes('First') ? 10 : 1) });
  expect(nonAdditive.records.slice(1)).toHaveLength(2);
  expect(nonAdditive.records.slice(1).every((record) => record.tokenCount === 1)).toBe(true);
});

test('respects corpus exclusions and indexing/text directives without full-corpus truncation', async () => {
  const excluded = [{ corpusExcluded: true }, { directives: { index: false } }, { directives: { includeInLlms: false } }, { directives: { includeInLlmsFull: false } }, { aeoTokens: ['no-llms-full'] }];
  expect(
    (
      await planRagRecords(
        excluded.map((extra, index) => page(`/skip${index}`, extra)),
        input,
      )
    ).records,
  ).toEqual([]);
  const empty = await planRagRecords([page('/empty', { markdown: '' })], input);
  expect(empty.records).toHaveLength(1);
  expect(empty.records[0].tokenCount).toBe(0);
});

test('metadata replacements preserve protected identity/measurement and reject nested/raw payloads', async () => {
  const original = (await planRagRecords([page()], input)).records[0];
  expect(validateRagReplacement({ ...original, metadata: { ...original.metadata, category: 'guide' } }, original)).toBe(true);
  for (const change of [
    { text: 'forged' },
    { tokenCount: 123 },
    { hash: 'sha256:' + '0'.repeat(64) },
    { metadata: { ...original.metadata, url: 'https://evil.test' } },
    { metadata: { ...original.metadata, nested: { secret: 'raw' } } },
    { metadata: { ...original.metadata, value: Infinity } },
    { unknown: 'extra' },
  ])
    expect(validateRagReplacement({ ...original, ...change }, original)).toBe(false);
});

test('canonical metadata omits query/fragment and refuses credentials or non-HTTP sources', async () => {
  expect((await planRagRecords([page('/x', { canonicalUrl: 'https://example.test/x?secret=1#fragment' })], input)).records[0].metadata.url).toBe('https://example.test/x');
  for (const canonicalUrl of ['https://user:password@example.test/x', 'file:///private/source']) await expect(planRagRecords([page('/x', { canonicalUrl })], input)).rejects.toThrow(/public HTTP/);
});

test('continuation chunks carry heading context without repeating text or creating orphan headings', async () => {
  const text = '# Parent\n\n## Section\n\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
  const { records } = await planRagRecords([page('/heading', { markdown: text })], { ...input, maxTokens: 12 });
  const chunks = records.slice(1);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.at(-1).headings).toEqual(['# Parent', '## Section']);
  expect(chunks.at(-1).text).not.toContain('## Section');
  expect(chunks.map((record) => record.text).join('\n\n')).toBe(text);
});

test('distinct routes sharing an authored canonical remain separate stable records', async () => {
  const { records } = await planRagRecords([page('/guide'), page('/alias', { canonicalUrl: 'https://example.test/guide' })], input);
  const pages = records.filter((record) => record.kind === 'page');
  expect(pages).toHaveLength(2);
  expect(pages[0].id).not.toBe(pages[1].id);
  expect(new Set(pages.map((record) => record.metadata.url)).size).toBe(1);
});

const tableHeader = '| Plan | Seats | Price | Includes |\n| ---- | ----- | ----- | -------- |';
const tableRows = Array.from({ length: 40 }, (_, index) => `| Plan ${index + 1} | ${(index + 1) * 5} | ${(index + 1) * 9} | Email support and onboarding call |`);
const table = `${tableHeader}\n${tableRows.join('\n')}`;
const budget = { ...input, maxTokens: 512 };

test('splits an oversized table into records of its own and leaves its neighbours byte for byte', async () => {
  const markdown = `# Pricing\n\nIntro paragraph.\n\n## Plans\n\n${table}\n\n## After\n\nOutro paragraph.`;
  const { records, diagnostics } = await planRagRecords([page('/pricing', { markdown }), page('/other')], budget);
  const chunks = records.filter((record) => record.metadata.pathname === '/pricing' && record.kind === 'chunk');
  expect(chunks.map((record) => record.text)).toEqual(['# Pricing\n\nIntro paragraph.', `## Plans\n\n${tableHeader}\n${tableRows.slice(0, 26).join('\n')}`, `(continued)\n\n${tableHeader}\n${tableRows.slice(26).join('\n')}`, '## After\n\nOutro paragraph.']);
  expect(chunks.map((record) => record.headings)).toEqual([['# Pricing'], ['# Pricing', '## Plans'], ['# Pricing', '## Plans'], ['# Pricing', '## After']]);
  expect(chunks.map((record) => record.chunkIndex)).toEqual([1, 2, 3, 4]);
  expect(chunks.map((record) => record.id.slice(-11))).toEqual([':chunk:0001', ':chunk:0002', ':chunk:0003', ':chunk:0004']);
  for (const record of chunks) {
    expect(isRagRecord(record)).toBe(true);
    expect(record.oversized).toBe(false);
    expect(record.tokenCount).toBe(countApproximateTokens(record.text));
    expect(record.tokenCount).toBeLessThanOrEqual(512);
    expect(record.hash).toBe(await sha256Digest(record.text));
  }
  expect(diagnostics).toEqual([]);
  // Unsplit, the table was chunk 2 whole: the records around it keep their text
  // and hash, only the one after it moves (from 3 to 4). The page record holds
  // the whole page whatever the budget.
  const whole = await planRagRecords([page('/pricing', { markdown })], { ...budget, maxTokens: 10_000 });
  expect(whole.records[0]).toEqual(records.find((record) => record.metadata.pathname === '/pricing' && record.kind === 'page'));
  // A page without an oversized unit keeps every record.
  expect(records.filter((record) => record.metadata.pathname === '/other')).toEqual((await planRagRecords([page('/other')], budget)).records);
});

test('splits an oversized HTML table between body rows and leaves its neighbours byte for byte', async () => {
  const prefix = '<table><thead><tr><th scope="col">Integration</th><th scope="col">Capabilities</th><th scope="col">Boundary</th></tr></thead><tbody>';
  const suffix = '</tbody></table>';
  const rows = Array.from(
    { length: 8 },
    (_, index) => `<tr><th scope="row">Device ${index + 1} telemetry and controls for one device family.</th><td><ul><li>Energy telemetry</li><li>State of charge</li><li>Controls</li></ul></td><td>Available controls depend on the live capability response.</td></tr>`,
  );
  const markdown = `# Home\n\nIntro paragraph.\n\n## Integrations\n\n${prefix}${rows.join('')}${suffix}\n\n## After\n\nOutro paragraph.`;
  const { records, diagnostics } = await planRagRecords([page('/', { markdown })], budget);
  const chunks = records.filter((record) => record.kind === 'chunk');
  expect(chunks.length).toBeGreaterThan(3);
  expect(chunks[0].text).toBe('# Home\n\nIntro paragraph.');
  expect(chunks.at(-1)?.text).toBe('## After\n\nOutro paragraph.');
  const pieces = chunks.slice(1, -1);
  expect(pieces[0].text.startsWith(`## Integrations\n\n${prefix}${rows[0]}`)).toBe(true);
  expect(pieces.slice(1).every((record) => record.text.startsWith(`(continued)\n\n${prefix}`))).toBe(true);
  expect(pieces.every((record) => record.text.endsWith(suffix) && record.headings.join() === '# Home,## Integrations')).toBe(true);
  for (const record of chunks) {
    expect(isRagRecord(record)).toBe(true);
    expect(record.oversized).toBe(false);
    expect(record.tokenCount).toBeLessThanOrEqual(512);
  }
  expect(diagnostics).toEqual([]);
  // The same table with a footer cannot be cut: it stays whole and flagged, as before.
  const footed = markdown.replace(suffix, '</tbody><tfoot><tr><td>Total</td></tr></tfoot></table>');
  const kept = await planRagRecords([page('/', { markdown: footed })], budget);
  expect(kept.records.filter((record) => record.kind === 'chunk' && record.oversized)).toHaveLength(1);
  expect(kept.diagnostics.map((item) => item.code)).toEqual(['rag-chunk-over-budget']);
});

test('keeps an oversized prose paragraph or costly header whole, and flags only a single row over budget', async () => {
  const prose = 'A long paragraph. '.repeat(400).trim();
  const proseRun = await planRagRecords([page('/prose', { markdown: `Before.\n\n${prose}\n\nAfter.` })], budget);
  expect(proseRun.records.slice(1).map((record) => [record.text, record.oversized])).toEqual([
    ['Before.', false],
    [prose, true],
    ['After.', false],
  ]);
  expect(proseRun.diagnostics).toEqual([expect.objectContaining({ code: 'rag-chunk-over-budget', message: 'An indivisible Markdown unit exceeds the RAG token budget and was retained whole.' })]);

  const wide = `| ${Array.from({ length: 30 }, (_, index) => `Column ${index}`).join(' | ')} |\n|${' --- |'.repeat(30)}\n${Array.from({ length: 20 }, () => `|${' x |'.repeat(30)}`).join('\n')}`;
  const wideRun = await planRagRecords([page('/wide', { markdown: wide })], { ...input, maxTokens: 200 });
  expect(wideRun.records.slice(1).map((record) => [record.text, record.oversized])).toEqual([[wide, true]]);
  expect(wideRun.diagnostics).toEqual([expect.objectContaining({ code: 'rag-chunk-over-budget', message: expect.stringMatching(/more than half the budget/) })]);

  const long = `| Plan X | 1 | 1 | ${'Every feature listed in full. '.repeat(60)}|`;
  const rowRun = await planRagRecords([page('/row', { markdown: `${tableHeader}\n${[...tableRows.slice(0, 20), long, ...tableRows.slice(20)].join('\n')}` })], budget);
  const over = rowRun.records.filter((record) => record.oversized);
  expect(over.map((record) => record.text)).toEqual([`(continued)\n\n${tableHeader}\n${long}`]);
  expect(rowRun.records.slice(1).every((record) => record.oversized || record.tokenCount <= 512)).toBe(true);
  expect(rowRun.diagnostics).toEqual([{ code: 'rag-chunk-over-budget', severity: 'warning', pathname: '/row', message: 'A single table row, list item or code line exceeds the RAG token budget and was retained whole.' }]);
});

test('keeps a table whole when its heading alone pushes the first piece over the budget', async () => {
  const markdown = `## ${'Pricing details for every plan we sell '.repeat(12).trim()}\n\n${table}`;
  const { records, diagnostics } = await planRagRecords([page('/long-heading', { markdown })], { ...input, maxTokens: 160 });
  expect(records.slice(1).map((record) => [record.text, record.oversized])).toEqual([[markdown, true]]);
  expect(diagnostics).toEqual([{ code: 'rag-chunk-over-budget', severity: 'warning', pathname: '/long-heading', message: 'A table, list or code fence exceeds the RAG token budget and was retained whole, because the headings attached to it would push its first or last piece over the budget.' }]);
});

test('the first piece lists every heading its text holds, like the unsplit chunk', async () => {
  // `## Yearly` replaces `## Monthly` in the heading path, but the first piece holds both.
  const markdown = `# Pricing\n\n## Monthly\n\n## Yearly\n\n${table}`;
  const whole = await planRagRecords([page('/plans', { markdown })], { ...budget, maxTokens: 10_000 });
  expect(whole.records.slice(1).map((record) => record.headings)).toEqual([['# Pricing', '## Yearly', '## Monthly']]);
  const split = await planRagRecords([page('/plans', { markdown })], budget);
  expect(split.records.slice(1).map((record) => [record.text.slice(0, 40), record.headings])).toEqual([
    ['# Pricing\n\n## Monthly\n\n## Yearly\n\n| Plan', ['# Pricing', '## Yearly', '## Monthly']],
    ['(continued)\n\n| Plan | Seats | Price | In', ['# Pricing', '## Yearly']],
  ]);
});

test('splits oversized lists and fences, with continued pieces and a custom non-additive counter', async () => {
  const items = Array.from({ length: 30 }, (_, index) => `${index + 1}. Step ${index + 1} runs one command and checks its output.`).join('\n');
  const fence = `\`\`\`sh\n${Array.from({ length: 40 }, (_, index) => `echo "line ${index}"`).join('\n')}\n\`\`\``;
  const { records } = await planRagRecords([page('/steps', { markdown: `## Steps\n\n${items}\n\n## Script\n\n${fence}` })], { ...input, maxTokens: 80 });
  const chunks = records.slice(1);
  expect(chunks[0].text.startsWith('## Steps\n\n1. Step 1 ')).toBe(true);
  expect(chunks.filter((record) => record.text.startsWith('(continued)\n\n') && /^\d+\. Step/m.test(record.text)).length).toBeGreaterThan(0);
  const script = chunks.filter((record) => record.headings.includes('## Script'));
  expect(script[0].text.startsWith('## Script\n\n```sh\n')).toBe(true);
  expect(script.slice(1).every((record) => record.text.startsWith('(continued)\n\n```sh\n') && record.text.endsWith('\n```'))).toBe(true);
  expect(chunks.every((record) => !record.oversized && record.tokenCount <= 80)).toBe(true);

  // Distinct words: a candidate is measured whole, never as a sum of rows.
  const distinct = async (/** @type {string} */ text) => new Set(text.split(/\s+/)).size;
  const repeated = Array.from({ length: 24 }, (_, index) => `- topic${index % 16} shared words here`).join('\n');
  const custom = await planRagRecords([page('/custom', { markdown: repeated })], { ...input, maxTokens: 14, count: distinct });
  expect(custom.records.slice(1).length).toBeGreaterThan(1);
  for (const record of custom.records.slice(1)) {
    expect(record.tokenCount).toBe(await distinct(record.text));
    expect(record.tokenCount).toBeLessThanOrEqual(14);
  }
});
