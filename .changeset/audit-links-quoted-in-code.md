---
'astro-aeo': patch
---

`astro-aeo audit` no longer reports a link that a page only quotes in code as a missing file. A
page that shows a sample `llms.txt` in a fenced code block, or a link in a code span, puts that
text into `llms-full.txt`, and the audit followed it as a real link: `missing-md` or
`corpus-link-missing` for a file the site never meant to have. The audit now follows only targets
that a link outside code names. `astro-aeo validate` is unchanged and still follows every link.
