// @ts-check

/**
 * Whether a page publishes a `.md` companion under the current config. Mirrors
 * `emitDotMd`: global markdown off, `no-dotmd`, `generateMarkdown: false`, and
 * on-demand pages (no static companion file) all return false. A request-time
 * plan ignores rendering, because the middleware serves the companion of every
 * page that is not opted out, on demand or prerendered.
 *
 * @param {{
 *   aeoTokens?: string[];
 *   directives?: { generateMarkdown?: boolean };
 *   rendering?: string;
 * }} page
 * @param {import('../../entries/index.js').ResolvedAstroAeoConfig} config
 * @param {{ requestTime?: boolean }} [options]
 * @returns {boolean}
 */
export function hasMarkdownCompanion(page, config, options = {}) {
  if (!config.markdown.enabled) return false;
  if (page.aeoTokens?.includes('no-dotmd') || page.directives?.generateMarkdown === false) return false;
  if (!options.requestTime && page.rendering === 'on-demand') return false;
  return true;
}
