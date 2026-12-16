# Deploy on your host

At the end of this guide your deployed site sends every Markdown copy as Markdown, and you have one command that proves it. You need a project that already builds with Astro-AEO (see [Your first build](first-build.md)) and a few minutes.

Most of it works on every host with no setup. The build writes plain files: a Markdown copy of each page (`index.md` beside `index.html`; the feature pages call it a [companion](glossary.md#companion)), `llms.txt` and `llms-full.txt`. Any host that serves files serves these.

A host can get two things wrong:

- **The content type of `.md` files.** On a static host the Markdown copies are plain files, and many hosts send a file with an unknown extension as `text/plain`, as `application/octet-stream`, or as a download. They should arrive as `text/markdown`.
- **Markdown at the page's own address.** A client can ask for `text/markdown` at `/pricing/` instead of `/pricing.md`. Answering that is called [content negotiation](glossary.md#content-negotiation). It is off by default, and files alone cannot do it: something has to read the request, either a server or the host's edge layer (code the host runs in front of your files).

## Which section is mine?

| Your site | Read |
|---|---|
| No `adapter` in your Astro config: the build is a folder of files | [A static site on any host](#a-static-site-on-any-host) |
| The same, hosted on Cloudflare, Netlify or Vercel, and you want content negotiation | That section first, then [the edge section](#a-static-site-on-cloudflare-netlify-or-vercel-with-content-negotiation) |
| An `adapter` in your Astro config (Node, Cloudflare, Netlify, Vercel, Deno) | [A site with an adapter](#a-site-with-an-adapter) |
| Starlight docs or EmDash CMS | [Starlight and EmDash](#starlight-and-emdash) |

Not sure? Build, then run `npx astro-aeo doctor`: its first line says `static output, no adapter` or names your adapter. Whatever your case, finish with [After the deploy](#after-the-deploy).

## A static site on any host

**Works with no setup.** The Markdown copies, `llms.txt` and `llms-full.txt` are files in the build folder (`dist`).

**The one thing to set.** The host must send `*.md` as `text/markdown; charset=utf-8`.

**The proof.** Build, then ask `doctor` what the project is set up to deploy:

```bash
npm run build
npx astro-aeo doctor
```

In a project with no host file at all, `doctor` cannot tell how `.md` files will be served (shortened: the checks of the build folder and the summary line are left out):

```text
  ?? build-facts    unverified   last local build: static output, no adapter, negotiation off
  ?? markdown-mime  unverified   no provider configuration found, so how .md files are served is unknown
                                 pass --url to check the deployment or --provider to name your host, or see `astro-aeo fix --provider nginx|apache|node|workers|deno`
  ?? negotiation    unverified   the local build disables markdown.negotiation
                                 pass --url to verify that the deployment also leaves HTML requests unchanged
```

`??` (`unverified`) means the local files look right or say nothing, which proves nothing about the deployment. `doctor` and `fix` find your host from the files in the project: `netlify.toml` or `netlify/` for Netlify, `vercel.json` or `.vercel/` for Vercel, `render.yaml` for Render, and a Wrangler file, `cloudflare.config.ts` or a `functions/` folder for Cloudflare. In a project with a `netlify.toml`, the second check reads (shortened to that check):

```text
  -- markdown-mime  missing      public/_headers does not set the Markdown content type
                                 run `astro-aeo fix --write`
```

`--` (`missing`) means nothing provides it, and the indented hint says what to run. `fix` corrects it by editing one file. Without `--write` it only shows the change:

```bash
npx astro-aeo fix
```

```text
astro-aeo fix: would create public/_headers (dry run, nothing written):

+ # astro-aeo:start markdown-mime
+ /*.md
+   Content-Type: text/markdown; charset=utf-8
+ # astro-aeo:end markdown-mime

Run again with --write to apply. The current file is backed up first.
```

Apply it with `npx astro-aeo fix --write`. It answers `astro-aeo fix: created public/_headers`, the file holds the four lines shown above (without the `+`), and `doctor` now reports `public/_headers serves .md as text/markdown`. The next build copies the file into the build folder as `dist/_headers`, so build again, then deploy.

What `fix` edits depends on the host: `public/_headers` on Cloudflare Pages and Netlify (one marked block, as above), `vercel.json` on Vercel (one `headers` rule), `render.yaml` on Render (one rule for root files and one for nested files, on your static site service). For nginx, Apache, or your own Node, Deno or Cloudflare Workers file server it edits nothing: `npx astro-aeo fix --provider nginx` prints a snippet to add yourself.

An existing file is backed up under `.astro/aeo-backups/` before `--write` changes it. `fix` refuses instead of guessing: in a project with no host file it asks you to name the host with `--provider`.

Details: [How do I make my host serve `.md` as Markdown?](../../astro-aeo/src/commands/doctor/README.md#how-do-i-make-my-host-serve-md-as-markdown) and [When fix refuses](../../astro-aeo/src/commands/doctor/README.md#when-fix-refuses). The same rules, to write by hand, are in [Serving](../../astro-aeo/src/request/serving/README.md#serving-md-companions).

## A static site on Cloudflare, Netlify or Vercel, with content negotiation

**Works with no setup.** Everything in the section above. Do that first: `doctor` still checks the content type on its own line once the handler below is in place.

**What to set.** Negotiation on a static site is opt-in and has two halves:

1. A plugin in your Astro config. It makes the build write a manifest (a list of your pages and their Markdown copies) at `/.well-known/astro-aeo-edge-v1.json`.
2. A small handler file that you deploy in the host's edge layer. It answers a request that asks for Markdown with the page's Markdown copy.

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import aeo from 'astro-aeo';
import { netlifyEdge } from 'astro-aeo/edge/netlify'; // or cloudflareEdge from 'astro-aeo/edge/cloudflare', vercelEdge from 'astro-aeo/edge/vercel'

export default defineConfig({
  site: 'https://www.example.com',
  integrations: [aeo({ markdown: { negotiation: 'response' }, plugins: [netlifyEdge()] })],
});
```

The handler is a few lines in a file your host looks for: `functions/_middleware.js` on Cloudflare Pages, `netlify/edge-functions/aeo.js` on Netlify, `middleware.js` on Vercel. Copy the one for your host from [Static edge negotiation](../../astro-aeo/src/request/edge/README.md#example).

**The proof.** After a build, `doctor` says whether both halves are in place. For the Netlify pair (shortened to that check):

```text
  ?? negotiation    unverified   netlify edge handler and a manifest of 2 route(s) are in place
                                 local configuration only; pass --url to verify the deployment
```

Without the handler file the same check is `missing` and reads `no netlify handler entry imports astro-aeo/edge/netlify`.

The handlers are tested locally and have not been verified on a deployed provider, so treat your first deployment as the real test: see [After the deploy](#after-the-deploy). The build rejects the plugin when the project has an adapter, when a page renders on demand, or when `markdown.negotiation` is `'off'`.

Details: [Static edge negotiation](../../astro-aeo/src/request/edge/README.md).

## A site with an adapter

**Works with no setup.** With an [adapter](glossary.md#adapter), Astro-AEO's middleware answers `.md` requests itself and sets the content type. A page that renders on demand (the server renders it per request, see [on-demand page](glossary.md#on-demand-page)) has no `.md` file at all and is answered the same way. If at least one page renders on demand, the server also builds `llms.txt` and `llms-full.txt` on request. Otherwise the build writes them as files.

**What to set.** Content negotiation is one option, `aeo({ markdown: { negotiation: 'response' } })`. It applies to pages that render on demand. A page that is built ahead of time (prerendered) keeps its Markdown copy as a file, as on a static site, and cannot negotiate, because Astro gives a prerendered page no request headers.

| Adapter | What to set |
|---|---|
| Node | List your host name in Astro's config: `security: { allowedDomains: [{ hostname: 'www.example.com' }] }`. In middleware mode (Astro mounted in a server of your own), serve the static output before the Astro handler, or a built `llms.txt` answers `404`. |
| Cloudflare | Nothing with the stock `@astrojs/cloudflare()` adapter. A hand-written `astro/fetch` worker entry wraps the app response in `finalize(state, response)`, or cookies set during the request may not reach the client. |
| Netlify, Vercel, Deno | Nothing. |

Why Node needs that line: `llms.txt`, `llms-full.txt` and the domain profile belong to one address, so a server answers them only when the request is for your `site` (or one of your i18n domains). On Astro 6, and again from Astro 7.4, the Node adapter replaces the request's host name with `localhost` unless that host name is allowed, and the server then answers `404` for these files.

**The proof.** After a build, `doctor` names the adapter and what it will do. For the [ssr example](../../examples/ssr/README.md), which uses the Node adapter (shortened to that check):

```text
  ?? negotiation    unverified   the Astro middleware negotiates on-demand routes through @astrojs/node
                                 prerendered routes cannot negotiate; pass --url to verify the deployment
```

This behavior is tested with the Node, Cloudflare, Deno, Vercel and Netlify adapters. The tests run locally: for Vercel and Netlify they check the build and the handler it emits, not a real deployment ([Standards and compatibility](../../astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md#supported-surfaces)). So run the check in [After the deploy](#after-the-deploy).

Details: [What does an adapter change?](../../astro-aeo/src/request/serving/README.md#what-does-an-adapter-change), [Why does my server answer 404 for llms.txt?](../../astro-aeo/src/request/serving/README.md#why-does-my-server-answer-404-for-llmstxt) and [llms.txt on a server-rendered site](../../astro-aeo/src/content/corpus/README.md#request-time-corpora).

## Starlight and EmDash

- **Starlight.** `starlightAeo()` is a Starlight plugin that registers Astro-AEO for you, so do not add `aeo()` as well. A Starlight site without an adapter is a static site: follow [A static site on any host](#a-static-site-on-any-host). See [Starlight plugin](../../astro-aeo/src/platforms/starlight/README.md).
- **EmDash CMS.** Every EmDash page renders on demand, so it is a site with an adapter, on Node or Cloudflare. `emdashAeo()` turns content negotiation on for you, and on the Node adapter it needs the `security.allowedDomains` line above. See [EmDash CMS integration](../../astro-aeo/src/platforms/emdash/README.md).

## After the deploy

Probe one page of the live site:

```bash
npx astro-aeo doctor --url https://www.example.com/
```

`doctor` makes a fixed number of anonymous requests. It checks the content type of the page's Markdown copy, every case of the `Accept` rules, and `Vary: Accept`, `HEAD` and `If-None-Match`. What the deployment does replaces what the local files suggested, and a check the deployment passes is marked `ok` and `configured`. Run against the ssr example, built with the Node adapter and started on a local machine, it prints (shortened to the two checks this guide is about):

```text
  ok markdown-mime  configured   /index.md is served as text/markdown; charset=utf-8
  ok negotiation    configured   the deployment matches all 26 Accept cases for negotiation "response"
```

- **If the host sends plain text.** `markdown-mime` is `conflicting` and its hint reads ``run `astro-aeo fix --write` and redeploy``. [Check that it works](check-it-works.md) shows that output.
- **Use the final address.** The probe follows no redirect.
- **With an adapter and negotiation on.** Give `--url` a page that renders on demand: a prerendered page cannot negotiate there, and `doctor` reports that as `conflicting`.
- **In a pipeline.** `doctor` exits `0` when nothing is missing or conflicting and `1` otherwise.
- **Tell search engines what changed.** With [IndexNow](../../astro-aeo/src/discovery/indexnow/README.md) turned on, every build prepares the list of changed addresses, and `npx astro-aeo indexnow submit`, run once the deploy is live, sends it.

Details: [How do I check the deployed site?](../../astro-aeo/src/commands/doctor/README.md#how-do-i-check-the-deployed-site) and [What the statuses mean](../../astro-aeo/src/commands/doctor/README.md#what-the-statuses-mean).

<!-- generated:numbers -->

## Numbers and proof

- **Adapters:** 5 (Node, Cloudflare, Netlify, Vercel and Deno). Every release builds a test site with each one and checks its answers locally, not on the hosts themselves.
- **Static edge hosts:** 3 (Cloudflare, Netlify and Vercel).
- **Hosts `fix` edits a file for:** 4 (`cloudflare`, `netlify`, `vercel` and `render`). It prints a snippet for 5 more (`nginx`, `apache`, `node`, `workers` and `deno`).

<!-- /generated:numbers -->

## Next

- [Check that it works](check-it-works.md): the build, the audit and the deployed site, one check each.
- [Troubleshooting](troubleshooting.md#the-deployed-site): a `.md` address that downloads, `llms.txt` answering `404` or `503`, and other symptoms of a deployed site.
