// @ts-check
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { isEntryPoint } from './entry.mjs';

const directory = realpathSync(mkdtempSync(join(tmpdir(), 'astro-aeo-entry-')));
const script = join(directory, 'script.mjs');
const other = join(directory, 'other.mjs');
const linked = join(directory, 'linked.mjs');
writeFileSync(script, '');
writeFileSync(other, '');
symlinkSync(script, linked);

afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe('isEntryPoint', () => {
  test('is true for the script Node was started with', () => {
    expect(isEntryPoint(pathToFileURL(script).href, script)).toBe(true);
  });

  // A release check that compared the typed path would run nothing and exit 0 here.
  test('is true when the script is started through a symbolic link', () => {
    expect(isEntryPoint(pathToFileURL(script).href, linked)).toBe(true);
  });

  test('is false when the module is imported by another script', () => {
    expect(isEntryPoint(pathToFileURL(script).href, other)).toBe(false);
  });

  test('is false without a script path or when the path does not exist', () => {
    expect(isEntryPoint(pathToFileURL(script).href, undefined)).toBe(false);
    expect(isEntryPoint(pathToFileURL(script).href, join(directory, 'missing.mjs'))).toBe(false);
  });
});
