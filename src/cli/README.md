# Validator CLI

```bash
npx astro-aeo validate            # validates ./dist
npx astro-aeo validate dist --strict --json
```

Checks: corpus topology is discovered from its manifest or the filesystem; locale families,
canonical selections, page/chunk/artifact hashes, token counts, aliases, and gzip siblings are
verified. The validator also checks strict sitemap indexes and confined shards, Markdown links,
alternate metadata, robots references, page metadata, and domain profiles. Standalone validation
does not import arbitrary project tokenizer code.

Exit codes: `0` pass, `1` validation errors (or warnings with `--strict`), `2` usage or IO error.

`validate` and its JSON output are frozen. New checks are added to `audit`.
