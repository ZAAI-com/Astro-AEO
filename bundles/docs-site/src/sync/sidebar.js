// @ts-check
// The sidebar and the llms.txt sections, both read from the page list, so a page added there
// shows up in the navigation and in the index without a second edit.

/** @import { Page } from './pages.js' */

/**
 * The page list by group, in the order the groups first appear.
 *
 * @param {ReadonlyArray<Page>} pages
 * @returns {Map<string, Page[]>}
 */
function groupsOf(pages) {
  /** @type {Map<string, Page[]>} */
  const groups = new Map();
  for (const page of pages) {
    if (!page.group) continue;
    const members = groups.get(page.group) ?? [];
    members.push(page);
    groups.set(page.group, members);
  }
  return groups;
}

/**
 * Starlight's `sidebar` option: one group per page group, one link per page.
 *
 * @param {ReadonlyArray<Page>} pages
 * @returns {Array<{ label: string, items: Array<{ label: string, slug: string }> }>}
 */
export function sidebarOf(pages) {
  return [...groupsOf(pages)].map(([label, members]) => ({ label, items: members.map((page) => ({ label: page.label, slug: page.route })) }));
}

/**
 * Astro-AEO's `corpus.index.sections` option: the pages of a group share the first part
 * of their route, so one glob per group sorts every page under its group's heading.
 *
 * @param {ReadonlyArray<Page>} pages
 * @returns {Array<{ title: string, match: string }>}
 */
export function sectionsOf(pages) {
  /** @type {Map<string, string>} */
  const owners = new Map();
  return [...groupsOf(pages)].map(([title, members]) => {
    const prefixes = new Set(members.map((page) => page.route.split('/')[0]));
    if (prefixes.size !== 1) throw new Error(`The pages of "${title}" must share the first part of their route, found: ${[...prefixes].join(', ')}`);
    const [prefix] = prefixes;
    const owner = owners.get(prefix);
    if (owner) throw new Error(`"${title}" and "${owner}" both use the route prefix "${prefix}"`);
    owners.set(prefix, title);
    return { title, match: `/${prefix}/**` };
  });
}
