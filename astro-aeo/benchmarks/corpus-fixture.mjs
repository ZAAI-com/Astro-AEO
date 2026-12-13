// @ts-check

/**
 * A deterministic documentation corpus for the corpus planner benchmark: page
 * records as the build hands them to `planCorpusArtifacts`, with Markdown that
 * mixes headings, paragraphs, lists, GFM tables and code fences. The same
 * options always yield the same bytes.
 */

const ORIGIN = 'https://example.test';
const SECTIONS = ['guides', 'reference', 'tutorials', 'concepts', 'integrations', 'changelog'];
const VOCABULARY =
  'astro build page corpus chunk token budget section heading paragraph fence table list record manifest locale version route middleware adapter cache artifact companion markdown index search answer engine crawler request response server static output deploy config option value default plugin hook render content collection schema graph entity link canonical sitemap robots policy agent model embed retrieval context window prompt'.split(
    ' ',
  );

/** Mulberry32: a small, fast, seeded generator. @param {number} seed */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {{ pages?: number; targetBytes?: number; seed?: number }} [options]
 * @returns {{ pages: any[]; markdownBytes: number; sections: Array<{ title: string; match: string }> }}
 */
export function generateMarkdownCorpus({ pages = 360, targetBytes = 3_000_000, seed = 0x5eed } = {}) {
  const next = random(seed);
  const int = (/** @type {number} */ min, /** @type {number} */ max) => min + Math.floor(next() * (max - min + 1));
  const pick = (/** @type {string[]} */ items) => items[Math.floor(next() * items.length)];
  const words = (/** @type {number} */ count) => Array.from({ length: count }, () => pick(VOCABULARY)).join(' ');
  const sentence = () => {
    const text = words(int(6, 18));
    return `${text[0].toUpperCase()}${text.slice(1)}${next() < 0.2 ? `, with \`${pick(VOCABULARY)}\`` : ''}.`;
  };
  const paragraph = () => Array.from({ length: int(2, 6) }, sentence).join(' ');
  const list = () => Array.from({ length: int(3, 8) }, () => `- ${sentence()}`).join('\n');
  const table = () => {
    const columns = int(2, 5);
    const header = Array.from({ length: columns }, () => pick(VOCABULARY));
    const rows = Array.from({ length: int(3, 12) }, () => `| ${Array.from({ length: columns }, () => words(int(1, 4))).join(' | ')} |`);
    return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows].join('\n');
  };
  const fence = () => {
    const language = pick(['js', 'ts', 'bash', 'json']);
    const lines = Array.from({ length: int(4, 18) }, (_, index) => (language === 'bash' ? `pnpm run ${pick(VOCABULARY)} --${pick(VOCABULARY)}` : `const ${pick(VOCABULARY)}${index} = ${JSON.stringify(words(int(1, 3)))};`));
    return ['```' + language, ...lines, '```'].join('\n');
  };
  const block = () => {
    const roll = next();
    return roll < 0.55 ? paragraph() : roll < 0.72 ? list() : roll < 0.86 ? fence() : table();
  };

  const perPage = targetBytes / pages;
  const records = [];
  let markdownBytes = 0;
  for (let index = 0; index < pages; index++) {
    const section = SECTIONS[index % SECTIONS.length];
    const slug = `${section}/page-${String(index).padStart(4, '0')}`;
    const title = `${words(int(2, 4)).replace(/^./, (letter) => letter.toUpperCase())} ${index}`;
    const parts = [`# ${title}`, paragraph()];
    // Page sizes vary between half and one and a half times the mean.
    const size = perPage * (0.5 + next());
    let length = parts.join('\n\n').length;
    while (length < size) {
      const added = next() < 0.35 ? [`## ${words(int(2, 5))}`, block()] : next() < 0.3 ? [`### ${words(int(2, 4))}`, block()] : [block()];
      parts.push(...added);
      length += added.join('\n\n').length + 2 * added.length;
    }
    const markdown = parts.join('\n\n');
    markdownBytes += Buffer.byteLength(markdown);
    const pathname = `/${slug}`;
    records.push({
      id: pathname,
      pathname,
      url: `${ORIGIN}${pathname}`,
      canonicalUrl: `${ORIGIN}${pathname}`,
      markdownUrl: `${ORIGIN}${pathname}.md`,
      mdHref: `${pathname}.md`,
      title,
      description: sentence(),
      markdown,
      language: 'en',
      locale: null,
      origin: ORIGIN,
      aeoTokens: [],
      directives: { index: true, includeInLlms: true, includeInLlmsFull: true, generateMarkdown: true },
      source: { kind: 'rendered', strategy: 'rendered' },
    });
  }
  return {
    pages: records,
    markdownBytes,
    sections: SECTIONS.map((section) => ({ title: section[0].toUpperCase() + section.slice(1), match: `/${section}/**` })),
  };
}
