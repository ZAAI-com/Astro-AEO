---
'astro-aeo': patch
---

The README and every feature page (`src/<area>/<feature>/README.md`, shipped in the package) now
back their claims with numbers: the front page ends each section with a line "In numbers", and
each feature page has a section "Numbers and proof" with its options, its audit rules, the standard
it follows and the limits a release must pass. A generator reads every number from the code (the
rule registry, the configuration shape, the CLI, `action.yml`, the benchmark ceilings), and a test
fails when a README is out of date, so none is typed by hand. The GitHub Action example on the
front page and on the audit page comes from the same generator and always names the current
version. No behavior changes.
