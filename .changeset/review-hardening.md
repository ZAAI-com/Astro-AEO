---
"astro-aeo": patch
---

Hardening:

- A runtime plugin entrypoint or Markdown renderer module written as a Windows path without a drive letter, such as `\site\plugin.mjs`, is no longer read as a network share name in a build on macOS or Linux. A runtime plugin now stops the build with an error that says the drive letter is missing, instead of a Vite error about a file URL host, and the `markdown-renderer-load-failed` warning for a renderer now says why it was omitted.
- The audit's JUnit and HTML formats, and the HTML and Markdown formats of `astro-aeo report`, now replace U+FFFE, U+FFFF and unpaired surrogates, which XML 1.0 forbids, with `?`. A page title containing `&#xFFFF;` no longer makes the JUnit report unparseable.
