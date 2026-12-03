// @ts-check
// Extraction passes: unsafe attribute removal, URL resolution and accessible-name enrichment.
import { accessibleName, matchingElements } from './dom.js';

const URL_ATTRIBUTES = [
  ['a[href]', 'href'],
  ['area[href]', 'href'],
  ['img[src]', 'src'],
  ['source[src]', 'src'],
  ['video[src]', 'src'],
  ['audio[src]', 'src'],
  ['video[poster]', 'poster'],
  ['object[data]', 'data'],
];
const ACTIVE_URL_ATTRIBUTES = [
  'href',
  'src',
  'data',
  'poster',
  'action',
  'formaction',
  'xlink:href',
];

/** @param {Element} root @returns {number} */
export function sanitizeRoot(root) {
  let removed = 0;
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (
        name.startsWith('on') ||
        name === 'style' ||
        name === 'srcdoc' ||
        name === 'srcset' ||
        name === 'ping' ||
        (ACTIVE_URL_ATTRIBUTES.includes(name) && unsafeProtocol(attribute.value))
      ) {
        element.removeAttribute(attribute.name);
        removed++;
      }
    }
  }
  return removed;
}

/** @param {string} value @returns {boolean} */
function unsafeProtocol(value) {
  const compact = value
    .trim()
    .replace(/[\u0000-\u0020\u007f]+/g, '')
    .toLowerCase();
  const match = compact.match(/^([a-z][a-z0-9+.-]*):/);
  return Boolean(match && !['http', 'https', 'mailto', 'tel'].includes(match[1]));
}

/**
 * @param {Element} root
 * @param {string} baseUrl
 * @returns {number} attributes rewritten
 */
export function resolveUrls(root, baseUrl) {
  let rewritten = 0;
  for (const [selector, attribute] of URL_ATTRIBUTES) {
    for (const el of matchingElements(root, selector)) {
      const value = el.getAttribute(attribute);
      if (!value || value.startsWith('#')) continue;
      try {
        const resolved = new URL(value, baseUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        if (resolved.href === value) continue;
        el.setAttribute(attribute, resolved.href);
        rewritten++;
      } catch {}
    }
  }
  return rewritten;
}

/**
 * @param {Element} root
 * @returns {number} elements enriched
 */
export function enrichAccessibleNames(root) {
  let enriched = 0;

  for (const image of matchingElements(root, 'img')) {
    if ((image.getAttribute('alt') ?? '').trim()) continue;
    const name = accessibleName(image);
    if (!name) continue;
    image.setAttribute('alt', name);
    enriched++;
  }

  for (const link of matchingElements(root, 'a[href]')) {
    if ((link.textContent ?? '').trim()) continue;
    if (
      [...link.querySelectorAll('img')].some((image) => (image.getAttribute('alt') ?? '').trim())
    ) {
      continue;
    }
    const name = accessibleName(link);
    if (!name) continue;
    link.textContent = name;
    enriched++;
  }

  return enriched;
}
