// @ts-check
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_TEMPLATE, USAGE, UsageError, parseOptions } from './args.js';

describe('parseOptions', () => {
  test('leaves every option unset when none is given', () => {
    assert.deepEqual(parseOptions([]), {
      target: undefined,
      template: undefined,
      install: undefined,
      yes: false,
      list: false,
      dryRun: false,
      force: false,
      help: false,
      version: false,
    });
  });

  test('reads the folder, the template and every flag', () => {
    assert.deepEqual(parseOptions(['my-site', '--template', 'blog', '--install', '--yes', '--dry-run', '--force']), {
      target: 'my-site',
      template: 'blog',
      install: true,
      yes: true,
      list: false,
      dryRun: true,
      force: true,
      help: false,
      version: false,
    });
    assert.equal(parseOptions(['--template=starlight']).template, 'starlight');
    assert.equal(parseOptions(['--no-install']).install, false);
    assert.equal(parseOptions(['-y']).yes, true);
    assert.equal(parseOptions(['--list']).list, true);
    assert.equal(parseOptions(['-h']).help, true);
    assert.equal(parseOptions(['-v']).version, true);
  });

  test('skips the leading -- that pnpm run passes on', () => {
    assert.deepEqual(parseOptions(['--', 'my-site', '--template', 'blog']), parseOptions(['my-site', '--template', 'blog']));
    assert.equal(parseOptions(['--', '--help']).help, true);
    assert.equal(parseOptions(['--']).target, undefined);
  });

  test('rejects unknown options, extra folders and contradictions as usage errors', () => {
    for (const argv of [['--templates', 'blog'], ['--template'], ['one', 'two'], ['--install', '--no-install'], [''], ['--template', ' ']]) {
      assert.throws(() => parseOptions(argv), UsageError, JSON.stringify(argv));
    }
  });
});

test('the usage text names every option and the default template', () => {
  assert.match(USAGE, /^Usage:\n/);
  for (const option of ['--template', '--install', '--no-install', '--yes', '--list', '--dry-run', '--force', '--help', '--version']) {
    assert.ok(USAGE.includes(option), option);
  }
  assert.ok(USAGE.includes(`Default: ${DEFAULT_TEMPLATE}`));
});
