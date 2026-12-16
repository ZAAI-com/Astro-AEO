---
'astro-aeo': patch
---

The README is a new front page: a header image, a quick start that is one prompt for an AI coding
assistant, pictures of what a build contains and of a page before and after, features grouped by
what they do, a documentation table grouped by task, and a short FAQ. It says plainly that making a
site ready for AI search is the first step, as on-site work is for SEO. Apart from the GitHub
Action workflow and the 2.0 migration notes it holds no code any more: every other snippet moved to
the page of its feature, and each of those pages (`src/<area>/<feature>/README.md`, shipped in the
package) now opens the same way, with the smallest example and its real output, how to check it
works and an options table. The GitHub Action example, also on the audit page
(`src/commands/audit/README.md`), pins `actions/checkout` v7.0.1 by commit SHA (was `@v4`). No
behavior changes.
