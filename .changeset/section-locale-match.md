---
"astro-aeo": minor
---

Features:

- An `llms.txt` section rule can now match pages by locale, by path, or both, without a function: `{ title: 'English', match: { locale: 'en' } }`, or `{ locale: 'fr', path: '/blog/**' }` for the French blog. Each key also takes a list. Until now, grouping by locale needed a predicate such as `(page) => page.locale === 'en'`, which cannot reach the server build: every build warned about it, and `astro dev` and request-time `llms.txt` put those pages in the default section instead. The new form works the same in `astro build`, in `astro dev` and at request time, and needs no warning. A match object with an unknown key, no key, or an empty value fails the configuration with its path, such as `corpus.index.sections[0].match`.
