import { describe, expect, test } from 'vitest';
import { hasMarkdownCompanion } from './markdown-companion.js';
import { resolveConfig } from '../config/config.js';

describe('hasMarkdownCompanion', () => {
  const config = resolveConfig({});

  test('a prerendered page that does not opt out has a companion', () => {
    expect(hasMarkdownCompanion({ aeoTokens: [], rendering: 'prerendered' }, config)).toBe(true);
    expect(hasMarkdownCompanion({}, config)).toBe(true);
  });

  test('global markdown off removes every companion', () => {
    const off = resolveConfig({ markdown: { enabled: false } });
    expect(hasMarkdownCompanion({ aeoTokens: [] }, off)).toBe(false);
    expect(hasMarkdownCompanion({ aeoTokens: [] }, off, { requestTime: true })).toBe(false);
  });

  test('no-dotmd and generateMarkdown: false opt a page out', () => {
    expect(hasMarkdownCompanion({ aeoTokens: ['no-dotmd'] }, config)).toBe(false);
    expect(hasMarkdownCompanion({ directives: { generateMarkdown: false } }, config)).toBe(false);
    expect(hasMarkdownCompanion({ aeoTokens: ['no-dotmd'] }, config, { requestTime: true })).toBe(
      false,
    );
  });

  test('an on-demand page has no static companion, but has one at request time', () => {
    const page = { aeoTokens: [], rendering: 'on-demand' };
    expect(hasMarkdownCompanion(page, config)).toBe(false);
    expect(hasMarkdownCompanion(page, config, { requestTime: true })).toBe(true);
  });
});
