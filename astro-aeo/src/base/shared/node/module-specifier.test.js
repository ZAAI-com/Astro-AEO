import { describe, expect, test } from 'vitest';
import { isRootedWithoutDrive, portableWindowsFileUrl } from './module-specifier.js';

describe('portable Windows file URLs', () => {
  test.each([String.raw`\site\x.mjs`, '\\', String.raw`\site`, '/site/x.mjs'])('treats %j as rooted without a drive', (pathname) => {
    expect(isRootedWithoutDrive(pathname)).toBe(true);
    expect(() => portableWindowsFileUrl(pathname)).toThrow(new TypeError('A Windows path without a drive letter cannot be resolved on this platform.'));
  });

  test.each([
    [String.raw`C:\site\a.mjs`, 'file:///C:/site/a.mjs'],
    ['C:/site/a.mjs', 'file:///C:/site/a.mjs'],
    [String.raw`\\server\share\a.mjs`, 'file://server/share/a.mjs'],
    ['\\/server/share/a.mjs', 'file://server/share/a.mjs'],
    [String.raw`\\?\C:\x.mjs`, 'file:///C:/x.mjs'],
  ])('keeps converting %j to %j', (pathname, expected) => {
    expect(isRootedWithoutDrive(pathname)).toBe(false);
    expect(portableWindowsFileUrl(pathname)).toBe(expected);
  });
});
