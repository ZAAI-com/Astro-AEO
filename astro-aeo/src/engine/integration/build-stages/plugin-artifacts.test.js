// @ts-check
import { describe, expect, test } from 'vitest';
import { createPluginDispatcher } from '../../../request/plugins/build/dispatcher.js';
import { emitPluginArtifacts } from './plugin-artifacts.js';

/**
 * A plugin that claims `/feed.txt` with a runtime module and answers both artifact
 * stages with the given content types.
 * @param {string} generatedType @param {string} [validatedType]
 */
async function dispatcherFor(generatedType, validatedType) {
  return createPluginDispatcher({
    command: 'build',
    plugins: [
      {
        name: 'feed',
        apiVersion: 1,
        setup(api) {
          api.claimArtifact({ id: 'feed', pathname: '/feed.txt' });
          api.on('artifact:generate', ({ value }) => ({ action: 'replace', value: { ...value, representation: { body: 'feed', contentType: generatedType } } }));
          if (validatedType !== undefined) {
            api.on('artifact:validate', ({ value }) => ({ action: 'replace', value: { ...value, representation: { body: 'feed', contentType: validatedType } } }));
          }
        },
        runtime: { entrypoint: './feed-runtime.js' },
      },
    ],
  });
}

/** @param {Awaited<ReturnType<typeof dispatcherFor>>} dispatcher @param {boolean} runtimeOutput */
async function emit(dispatcher, runtimeOutput) {
  /** @type {any[]} */
  const written = [];
  /** @type {any[]} */
  const diagnostics = [];
  const writer = /** @type {any} */ ({ write: (/** @type {any} */ artifact) => written.push(artifact) });
  await emitPluginArtifacts(dispatcher, [], writer, diagnostics, runtimeOutput);
  return { written, diagnostics };
}

const MISSING = {
  version: 1,
  code: 'plugin-artifact-missing',
  severity: 'error',
  message: 'Plugin "feed" did not produce a valid representation for its declared artifact.',
  pathname: '/feed.txt',
};

describe('emitPluginArtifacts', () => {
  test('writes a runtime claim whose content type the request handler accepts', async () => {
    const { written, diagnostics } = await emit(await dispatcherFor('text/plain; charset=utf-8'), true);
    expect(diagnostics).toEqual([]);
    expect(written).toEqual([expect.objectContaining({ route: '/feed.txt', runtime: true, representation: { body: 'feed', contentType: 'text/plain; charset=utf-8' } })]);
  });

  test.each([
    ['without a slash', 'text'],
    ['longer than 200 characters', `text/${'x'.repeat(200)}`],
    ['with a control character', 'text/plain\u0001'],
  ])('reports a runtime claim whose generated content type is %s', async (_name, contentType) => {
    const { written, diagnostics } = await emit(await dispatcherFor(contentType), true);
    expect(diagnostics).toEqual([MISSING]);
    expect(written).toEqual([]);
  });

  test('reports a runtime claim whose artifact:validate hook returns a content type without a slash', async () => {
    const { written, diagnostics } = await emit(await dispatcherFor('text/plain', 'text'), true);
    expect(diagnostics).toEqual([MISSING]);
    expect(written).toEqual([]);
  });

  // The writer rejects that content type itself (artifacts.test.js, "rejects a plugin representation whose content type has no slash").
  test('forwards a build-only claim unchanged to the artifact writer', async () => {
    const { written, diagnostics } = await emit(await dispatcherFor('text'), false);
    expect(diagnostics).toEqual([]);
    expect(written).toEqual([expect.objectContaining({ route: '/feed.txt', representation: { body: 'feed', contentType: 'text' } })]);
    expect(written[0].runtime).toBeUndefined();
  });
});
