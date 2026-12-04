#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { isEntryPoint } from '../lib/entry.mjs';
import { releaseEvidenceErrors } from './release-evidence.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

/** The starter package, released with astro-aeo as one Changesets fixed group. */
export const STARTER_ROOT = join(REPO_ROOT, 'packages', 'create-astro-aeo');

/**
 * Problems with the starter's release metadata. Changesets' fixed group gives both packages
 * one version, and one tag publishes both, so the versions must be equal. With a tag required
 * (after `changeset version`), the starter's CHANGELOG.md must also have the version's heading.
 *
 * @param {{
 *   version: string,
 *   starter: { name?: string, version?: string },
 *   starterChangelog: string,
 *   requireTag: boolean,
 * }} input `version` is astro-aeo's.
 * @returns {string[]}
 */
export function starterMetadataErrors({ version, starter, starterChangelog, requireTag }) {
  const errors = [];
  if (starter.name !== 'create-astro-aeo') {
    errors.push('packages/create-astro-aeo/package.json does not name create-astro-aeo');
  }
  if (starter.version !== version) {
    errors.push(
      `create-astro-aeo is ${JSON.stringify(starter.version)} but astro-aeo is ${JSON.stringify(version)}; both release with one version (the Changesets fixed group)`,
    );
  }
  if (requireTag && !versionHeading(version).test(starterChangelog)) {
    errors.push(`packages/create-astro-aeo/CHANGELOG.md has no exact "## ${version}" heading`);
  }
  return errors;
}

/** @param {string} version */
function versionHeading(version) {
  return new RegExp(`^## ${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm');
}

// Importable for its pure check; runs only as a script.
if (isEntryPoint(import.meta.url)) await main();

async function main() {
  const pkg = JSON.parse(await readFile(resolve(PACKAGE_ROOT, 'package.json'), 'utf8'));
  const changelog = await readFile(resolve(PACKAGE_ROOT, 'CHANGELOG.md'), 'utf8');
  const args = process.argv.slice(2);
  const tagIndex = args.indexOf('--tag');
  const explicitTag = tagIndex >= 0 ? args[tagIndex + 1] : undefined;
  const requireTag = args.includes('--require-tag');
  const environmentTag =
    process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined;
  const tag = explicitTag ?? environmentTag;

  const errors = [];
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
    errors.push(`package.json version is not a publishable SemVer: ${JSON.stringify(pkg.version)}`);
  }
  if (!versionHeading(pkg.version).test(changelog)) {
    errors.push(`CHANGELOG.md has no exact "## ${pkg.version}" heading`);
  }
  errors.push(
    ...starterMetadataErrors({
      version: pkg.version,
      starter: JSON.parse(await readFile(join(STARTER_ROOT, 'package.json'), 'utf8')),
      starterChangelog: await readFile(join(STARTER_ROOT, 'CHANGELOG.md'), 'utf8'),
      requireTag,
    }),
  );
  if (requireTag && !tag) errors.push('release metadata check requires a numeric version tag');
  if (tag && tag !== pkg.version) {
    errors.push(
      `release tag ${JSON.stringify(tag)} does not match package version ${JSON.stringify(pkg.version)}`,
    );
  }

  const changesetDir = resolve(REPO_ROOT, '.changeset');
  const pending = (await readdir(changesetDir, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md')
    .map((entry) => basename(entry.name));
  if (requireTag && pending.length > 0) {
    errors.push(`unconsumed changesets remain: ${pending.join(', ')}`);
  }
  if (requireTag) {
    const evidencePath = resolve(
      REPO_ROOT,
      'docs',
      'release-evidence',
      `${pkg.version}-semantic-validation.md`,
    );
    try {
      const evidence = await readFile(evidencePath, 'utf8');
      errors.push(...releaseEvidenceErrors(evidence, pkg.version));
    } catch {
      errors.push(`semantic validation evidence is missing for ${pkg.version}`);
    }
  }

  if (errors.length > 0) {
    for (const error of errors) console.error(`release metadata: ${error}`);
    process.exitCode = 1;
  } else {
    console.log(
      `Release metadata agrees on ${pkg.version} for astro-aeo and create-astro-aeo${tag ? ` (tag ${tag})` : ''}.`,
    );
  }
}
