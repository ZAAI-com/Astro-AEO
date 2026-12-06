import { describe, expect, test } from 'vitest';
import { resolveRuntimePluginSpecifier, runtimePluginModules } from './runtime-modules.js';

describe('runtime plugin module resolution', () => {
  test('keeps manifest order and resolves local entrypoints from the project root', () => {
    const modules = runtimePluginModules(
      {
        version: 1,
        plugins: [
          {
            name: 'feed',
            apiVersion: 1,
            entrypoint: './plugins/feed.js',
            options: { format: 'text' },
            stages: ['artifact:generate'],
            claims: [{ id: 'feed', pathname: '/feed.txt' }],
          },
        ],
      },
      '/project',
    );

    expect(modules).toEqual([
      {
        name: 'feed',
        module: './plugins/feed.js',
        specifier: 'file:///project/plugins/feed.js',
        options: { format: 'text' },
        stages: ['artifact:generate'],
        claims: [{ id: 'feed', pathname: '/feed.txt' }],
      },
    ]);
  });

  test('forwards hookManifest entries from the build manifest', () => {
    const manifest = {
      version: 1,
      plugins: [
        {
          name: 'feed',
          apiVersion: 1,
          entrypoint: './plugins/feed.js',
          stages: ['artifact:generate'],
          hookManifest: [
            { stage: 'artifact:generate', ordinal: 0 },
            { stage: 'artifact:validate', ordinal: 0, cache: { version: '1' } },
          ],
          claims: [{ id: 'feed', pathname: '/feed.txt' }],
        },
      ],
    };
    const modules = runtimePluginModules(manifest, '/project');

    expect(modules).toEqual([
      {
        name: 'feed',
        module: './plugins/feed.js',
        specifier: 'file:///project/plugins/feed.js',
        stages: ['artifact:generate'],
        hookManifest: [
          { stage: 'artifact:generate', ordinal: 0 },
          { stage: 'artifact:validate', ordinal: 0, cache: { version: '1' } },
        ],
        claims: [{ id: 'feed', pathname: '/feed.txt' }],
      },
    ]);

    modules[0].hookManifest[1].cache.version = 'mutated';
    expect(manifest.plugins[0].hookManifest[1].cache.version).toBe('1');
  });

  test('keeps omitted runtime options absent while preserving explicit null', () => {
    const modules = runtimePluginModules(
      {
        version: 1,
        plugins: [
          {
            name: 'omitted',
            entrypoint: './omitted.js',
            stages: [],
            claims: [],
          },
          {
            name: 'explicit',
            entrypoint: './explicit.js',
            options: null,
            stages: [],
            claims: [],
          },
        ],
      },
      '/project',
    );

    expect(modules[0]).not.toHaveProperty('options');
    expect(modules[1]).toHaveProperty('options', null);
  });

  test('retains bare package imports and rejects every remote URL scheme', () => {
    expect(resolveRuntimePluginSpecifier('pkg/runtime', '/project')).toBe('pkg/runtime');
    expect(() => resolveRuntimePluginSpecifier('https://example.com/plugin.js', '/project')).toThrow(/remote modules are not supported/);
    expect(() => resolveRuntimePluginSpecifier('data:text/javascript,export default {}', '/project')).toThrow(/remote modules are not supported/);
  });

  test('recognizes Windows drive paths before URL-scheme rejection', () => {
    expect(resolveRuntimePluginSpecifier(String.raw`C:\project files\plugin.js?mode=runtime`, '/project')).toBe('file:///C:/project%20files/plugin.js?mode=runtime');
  });
});

// Pins how a runtime plugin entrypoint becomes an importable specifier, so sharing the
// specifier kernel with the other build resolvers stays neutral. POSIX paths, like above.
describe('runtime plugin specifier resolution', () => {
  test.each([
    ['./plugin.js?x=1#h', 'file:///project/plugin.js?x=1#h'],
    ['  ./plugin.js  ', 'file:///project/plugin.js'],
    ['/abs/plugin.js#h', 'file:///abs/plugin.js#h'],
    ['C:\\p q\\plugin.js?raw', 'file:///C:/p%20q/plugin.js?raw'],
    ['\\\\server\\share\\plugin.js', 'file://server/share/plugin.js'],
    ['file:///p/plugin.js?q', 'file:///p/plugin.js?q'],
    ['FILE:///p/plugin.js', 'file:///p/plugin.js'],
    ['file:', 'file:///'],
    ['pkg/plugin', 'pkg/plugin'],
    ['', ''],
  ])('resolves %j to %j', (entrypoint, expected) => {
    expect(resolveRuntimePluginSpecifier(entrypoint, '/project')).toBe(expected);
  });

  // On Windows the path resolves on the project's drive.
  test.skipIf(process.platform === 'win32')('rejects a Windows path without a drive letter instead of reading it as a UNC host', () => {
    expect(() => resolveRuntimePluginSpecifier(String.raw`\site\plugin.mjs?x`, '/project')).toThrow(String.raw`astro-aeo: runtime plugin entrypoint "\site\plugin.mjs?x" is a Windows path without a drive letter; add the drive, such as C:\site\plugin.mjs.`);
  });

  test('rejects an invalid file URL', () => {
    expect(() => resolveRuntimePluginSpecifier('file://exa mple/', '/project')).toThrow('astro-aeo: runtime plugin entrypoint "file://exa mple/" must be a valid local file URL.');
  });
});
