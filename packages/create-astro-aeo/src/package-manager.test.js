// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectPackageManager, installCommand, runScript } from './package-manager.js';

test('detects the package manager from npm_config_user_agent', () => {
  assert.equal(
    detectPackageManager('npm/11.12.1 node/v24.15.0 darwin arm64 workspaces/false'),
    'npm',
  );
  assert.equal(detectPackageManager('pnpm/11.17.0 npm/? node/v24.15.0 darwin arm64'), 'pnpm');
  assert.equal(detectPackageManager('yarn/4.9.2 npm/? node/v24.15.0 linux x64'), 'yarn');
  assert.equal(detectPackageManager('bun/1.4.5 npm/? node/v24.3.0 linux x64'), 'bun');
});

test('falls back to npm when the agent is missing or unknown', () => {
  assert.equal(detectPackageManager(undefined), 'npm');
  assert.equal(detectPackageManager(''), 'npm');
  assert.equal(detectPackageManager('deno/2.9.8'), 'npm');
  assert.equal(detectPackageManager('npmx/1.0.0'), 'npm');
});

test('installs with an argument array and a shell only for Windows shims', () => {
  assert.deepEqual(installCommand('pnpm', 'linux'), {
    command: 'pnpm',
    args: ['install'],
    shell: false,
  });
  assert.deepEqual(installCommand('npm', 'darwin').shell, false);
  assert.equal(installCommand('npm', 'win32').shell, true);
  assert.equal(installCommand('bun', 'win32').shell, false);
});

test('spells a script run the way each manager does', () => {
  assert.equal(runScript('npm', 'build'), 'npm run build');
  assert.equal(runScript('pnpm', 'db:setup'), 'pnpm run db:setup');
  assert.equal(runScript('yarn', 'audit'), 'yarn audit');
  assert.equal(runScript('bun', 'dev'), 'bun run dev');
});
