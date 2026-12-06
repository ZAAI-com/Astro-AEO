import { describe, expect, test } from 'vitest';
import { resolveCorpusTokenizerSpecifier } from './preload-tokenizer.js';

// Pins how a configured tokenizer module becomes an importable specifier, so sharing the
// specifier kernel with the other build resolvers stays neutral. POSIX paths, like the
// sibling resolver tests. Windows drive and UNC paths become portable file URLs, like the
// renderer resolver, so a POSIX run asserts the URL a Windows build imports.
describe('corpus tokenizer specifier resolution', () => {
  test.each([
    ['./tokenizer.js?x=1#h', 'file:///project/tokenizer.js?x=1#h'],
    ['  ./tokenizer.js  ', 'file:///project/tokenizer.js'],
    ['/abs/tokenizer.js#h', 'file:///abs/tokenizer.js#h'],
    ['C:\\p q\\tokenizer.js?raw', 'file:///C:/p%20q/tokenizer.js?raw'],
    ['c:/p/t.js', 'file:///c:/p/t.js'],
    ['\\\\server\\share\\tokenizer.js', 'file://server/share/tokenizer.js'],
    ['file:///p/tokenizer.js?q', 'file:///p/tokenizer.js?q'],
    ['FILE:///p/tokenizer.js', 'file:///p/tokenizer.js'],
    ['file:', 'file:///'],
    ['pkg/tokenizer', 'pkg/tokenizer'],
  ])('resolves %j to %j', (module, expected) => {
    expect(resolveCorpusTokenizerSpecifier(module, '/project')).toBe(expected);
  });

  test('resolves a local URL instance to its href', () => {
    expect(resolveCorpusTokenizerSpecifier(new URL('file:///p/tokenizer.js?x'), '/project')).toBe('file:///p/tokenizer.js?x');
  });

  test.each([
    ['', 'Corpus tokenizer module must be non-empty.'],
    ['   ', 'Corpus tokenizer module must be non-empty.'],
    ['file://exa mple/', 'Invalid URL'],
    ['https://example.test/tokenizer.js', 'Remote corpus tokenizer modules are not supported.'],
    ['data:text/javascript,1', 'Remote corpus tokenizer modules are not supported.'],
    [new URL('https://example.test/tokenizer.js'), 'Corpus tokenizer URL must be local.'],
  ])('rejects %j with a TypeError', (module, message) => {
    expect(() => resolveCorpusTokenizerSpecifier(module, '/project')).toThrow(TypeError);
    expect(() => resolveCorpusTokenizerSpecifier(module, '/project')).toThrow(message);
  });

  // On Windows the path resolves on the project's drive.
  test.skipIf(process.platform === 'win32')('rejects a Windows path without a drive letter instead of reading it as a UNC host', () => {
    expect(() => resolveCorpusTokenizerSpecifier(String.raw`\site\tokenizer.mjs`, '/project')).toThrow(new TypeError(String.raw`Corpus tokenizer module path needs a drive letter, such as C:\site\tokenizer.mjs.`));
  });
});
