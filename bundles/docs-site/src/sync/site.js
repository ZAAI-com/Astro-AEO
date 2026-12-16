// @ts-check
// Builds the pages of the docs site from the page list, without touching a disk: the caller
// hands in how to read a file and how to tell a file from a folder, so the whole plan runs
// against an in-memory repository in the tests and against the real one in `sync.js`.
import { posix } from 'node:path';
import { anchorsOf, describe, firstParagraph, pageFile, rewriteLinks, sliceSection, takeTitle, themeImages, withoutBlockMarkers, withoutLeadingHtml, withoutMaintainerNotes } from './transform.js';

/** @import { Page } from './pages.js' */

/**
 * @typedef {object} SiteInput
 * @property {ReadonlyArray<Page>} pages
 * @property {(path: string) => string} read The text of a repository file.
 * @property {(path: string) => 'file' | 'dir' | null} kind What a repository path is, `null` when nothing is there.
 * @property {string} repository URL of the repository on GitHub.
 * @property {string} branch
 * @property {string} maintainerHeading The heading a source's maintainer notes start at.
 * @property {string} [base] The site's base path. Default `/`.
 * @property {{ tagline: string, action: string }} [hero] Tagline and first button of the home page.
 */

/**
 * @typedef {object} SitePlan
 * @property {Map<string, string>} files Page files by path below the content folder, such as `publish/llms-txt.md`.
 * @property {Map<string, string>} images Repository path of each image by its name below the public image folder.
 * @property {{ pages: number, toPages: number, toRepository: number, images: number }} counts
 */

/** Folder below the site root that the images of the READMEs are copied to. */
export const IMAGE_FOLDER = 'readme';

/** The fragment of a page's top: Starlight gives the title this id. */
const TOP = '#_top';

/**
 * @param {string} base
 * @returns {string} The base with one slash at each end.
 */
function normalizeBase(base) {
  return `/${base.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
}

/**
 * @param {SiteInput} input
 * @returns {SitePlan}
 */
export function planSite({ pages, read, kind, repository, branch, maintainerHeading, base = '/', hero }) {
  const root = normalizeBase(base);
  /** @param {string} route */
  const urlOf = (route) => (route ? `${root}${route}/` : root);

  const routes = new Set();
  for (const page of pages) {
    if (routes.has(page.route)) throw new Error(`Two pages share the route "${page.route}"`);
    routes.add(page.route);
  }

  // Every page's own text first: a link is resolved against the anchors of all of them.
  const prepared = pages.map((page) => {
    try {
      let text = withoutBlockMarkers(withoutMaintainerNotes(sliceSection(read(page.source), page.from, page.until), maintainerHeading));
      if (page.splash) text = withoutLeadingHtml(text);
      const { title, body, anchor } = takeTitle(text, page.title);
      return { page, title, body, top: anchor, anchors: anchorsOf(body) };
    } catch (error) {
      throw new Error(`${page.source}: ${/** @type {Error} */ (error).message}`);
    }
  });

  /** @type {Map<string, typeof prepared>} */
  const bySource = new Map();
  for (const entry of prepared) bySource.set(entry.page.source, [...(bySource.get(entry.page.source) ?? []), entry]);
  /** @type {Map<string, Set<string>>} */
  const sourceAnchors = new Map();
  /** @param {string} source Every anchor of the whole file, the parts no page shows included. */
  const anchorsOfSource = (source) => {
    let anchors = sourceAnchors.get(source);
    if (!anchors) {
      anchors = anchorsOf(read(source));
      sourceAnchors.set(source, anchors);
    }
    return anchors;
  };

  /** @type {Map<string, string>} */
  const images = new Map();
  const counts = { pages: pages.length, toPages: 0, toRepository: 0, images: 0 };

  /**
   * @param {typeof prepared[number]} from
   * @param {string} target
   * @param {'link' | 'image'} linkKind
   * @returns {string}
   */
  function resolve(from, target, linkKind) {
    // A URL with a scheme, a protocol-relative one and a root-relative path are not repository paths.
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) return target;
    const hash = target.indexOf('#');
    const anchor = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1));
    const written = decodeURIComponent(hash < 0 ? target : target.slice(0, hash)).replace(/\?.*$/, '');
    const path = written ? posix.normalize(posix.join(posix.dirname(from.page.source), written)).replace(/\/$/, '') : from.page.source;
    if (path === '..' || path.startsWith('../')) throw new Error(`${from.page.source} links to ${target}, outside the repository`);
    const repoPath = path === '.' ? '' : path;

    if (linkKind === 'image') {
      if (kind(repoPath) !== 'file') throw new Error(`${from.page.source} shows ${target}, which is no file`);
      const name = posix.basename(repoPath);
      const taken = images.get(name);
      if (taken && taken !== repoPath) throw new Error(`Two images are named ${name}: ${taken} and ${repoPath}`);
      if (!taken) counts.images++;
      images.set(name, repoPath);
      return `${root}${IMAGE_FOLDER}/${name}`;
    }

    // A folder's README is the folder's page: `examples/blog/` leads to the blog example.
    const source = bySource.has(repoPath) ? repoPath : posix.join(repoPath, 'README.md');
    const targets = bySource.get(source);
    if (targets) {
      const fragment = anchor ? `#${anchor}` : '';
      if (!anchor) {
        counts.toPages++;
        return urlOf((targets.find((entry) => !entry.page.from) ?? targets[0]).page.route);
      }
      // The heading a page opened with became its title: a link to it means the page's top.
      const titled = targets.find((entry) => entry.top === anchor);
      if (titled) {
        counts.toPages++;
        return titled === from ? TOP : urlOf(titled.page.route);
      }
      const owner = targets.find((entry) => entry.anchors.has(anchor));
      if (owner) {
        counts.toPages++;
        return owner === from ? fragment : `${urlOf(owner.page.route)}${fragment}`;
      }
      // The anchor is in a part of the file no page shows, such as the maintainer notes.
      if (!anchorsOfSource(source).has(anchor)) throw new Error(`${from.page.source} links to ${target}, but ${source} has no anchor "${anchor}"`);
      counts.toRepository++;
      return `${repository}/blob/${branch}/${source}${fragment}`;
    }

    const found = kind(repoPath);
    if (!found) throw new Error(`${from.page.source} links to ${target}, which does not exist`);
    counts.toRepository++;
    if (found === 'dir') return `${repository}/tree/${branch}${repoPath ? `/${repoPath}` : ''}`;
    return `${repository}/blob/${branch}/${repoPath}${anchor ? `#${anchor}` : ''}`;
  }

  /** @type {Map<string, string>} */
  const files = new Map();
  for (const entry of prepared) {
    const { page, title } = entry;
    const body = themeImages(rewriteLinks(entry.body, (target, linkKind) => resolve(entry, target, linkKind)));
    /** @type {Record<string, unknown>} */
    const data = { title, description: page.description ?? describe(firstParagraph(entry.body)), editUrl: `${repository}/edit/${branch}/${page.source}` };
    if (!data.description) delete data.description;
    if (page.splash) {
      data.template = 'splash';
      if (hero) {
        data.hero = {
          tagline: hero.tagline,
          actions: [
            { text: 'Get started', link: urlOf(hero.action), icon: 'right-arrow' },
            { text: 'View on GitHub', link: repository, icon: 'external', variant: 'minimal' },
          ],
        };
      }
    }
    files.set(`${page.route || 'index'}.md`, pageFile(data, body));
  }
  return { files, images, counts };
}
