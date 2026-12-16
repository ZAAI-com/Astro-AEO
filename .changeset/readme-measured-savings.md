---
'astro-aeo': patch
---

The README no longer says that a Markdown copy is "roughly 20 to 30 percent smaller in tokens"
than its HTML, a figure nothing in the repository measured. It now quotes a measurement: the
static example projects are built and their pages compared as HTML and as Markdown, in bytes and
in tokens counted with the package's approximate counter (`pnpm run measure:examples`, in the
repository). The front page shows the range over those sites with the date and version of the
measurement, and each example's README shows its own figures. The full release gate fails when an
example's build no longer matches what its README quotes. No behavior changes.
