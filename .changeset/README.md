# Changesets

Every pull request that changes published behavior, configuration, types, generated output, or
runtime compatibility must include a changeset:

```bash
pnpm changeset
```

Choose `astro-aeo` or `create-astro-aeo` (the starter), select the SemVer impact, and describe the
user-visible result. The two packages form one fixed group, so either choice bumps both to the same
version. A recipe change that should reach people who scaffold with the starter needs a
`create-astro-aeo` changeset, because no file pattern sees the generated templates. Documentation,
tests, and internal maintenance that cannot affect the package may use an empty changeset when CI
explicitly requires one:

```bash
pnpm changeset --empty
```

Maintainers run `pnpm changeset version` on a release branch, review the resulting package version
and changelog, and create the matching numeric tag. The release workflow validates that the tag,
package version, and changelog agree before publishing.
