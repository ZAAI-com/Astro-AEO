// @ts-check
// Extraction pass: ARIA tab panels become labelled sections.
import { matchingElements, NEVER_CONTENT, TAB_LABEL_ATTRIBUTE } from './dom.js';

/**
 * Render ARIA tab panels as labelled sections. Only an unambiguous relationship
 * to a real tab in a tablist supplies a label; ordinary hidden ancestors and
 * descendants still pass through chrome removal. Labels are read before
 * removing controls, including when a panel is itself the selected root.
 *
 * @param {Element} root
 * @param {string[]} removeSelectors
 * @returns {number}
 */
export function normalizeTabPanels(root, removeSelectors) {
  const panels = matchingElements(root, '[role="tabpanel"]');
  if (!panels.length) return 0;
  const forbidden = [...NEVER_CONTENT, ...removeSelectors].join(',');
  /** @type {Map<string, Element | null>} */
  const ids = new Map();
  for (const element of root.ownerDocument.querySelectorAll('[id]')) {
    if (element.id) ids.set(element.id, ids.has(element.id) ? null : element);
  }
  const tabs = [...root.ownerDocument.querySelectorAll('[role="tab"]')].filter(
    (tab) => tab.closest('[role="tablist"]') && !tab.closest(forbidden),
  );
  const tabSet = new Set(tabs);
  /** @type {Map<string, Element[]>} */
  const controls = new Map();
  for (const tab of tabs) {
    for (const id of attributeIds(tab, 'aria-controls')) {
      const entries = controls.get(id) ?? [];
      entries.push(tab);
      controls.set(id, entries);
    }
  }
  /** @type {Set<Element>} */
  const usedTabs = new Set();
  for (const panel of panels) {
    if (panel.id && ids.get(panel.id) !== panel) continue;
    const labelledTabs = attributeIds(panel, 'aria-labelledby')
      .map((id) => ids.get(id))
      .filter((tab) => tab && tabSet.has(tab));
    const candidates = new Set([...labelledTabs, ...(controls.get(panel.id) ?? [])]);
    if (candidates.size !== 1) continue;
    const tab = /** @type {Element} */ ([...candidates][0]);
    const controlledIds = attributeIds(tab, 'aria-controls');
    if (controlledIds.length && !controlledIds.includes(panel.id)) continue;
    // A nested widget cannot borrow its outer widget's controls.
    if (tab.closest('[role="tabpanel"]') !== panel.parentElement?.closest('[role="tabpanel"]'))
      continue;
    // Match exclusions on the attached tab, so selectors that depend on an
    // ancestor (`.tabs .private`) still apply, then drop the same descendants
    // from a clone. Both trees list descendants in the same order.
    const excluded = new Set(
      tab.querySelectorAll(
        `${forbidden}, svg, [hidden], [aria-hidden="true"], [role="tablist"], [role="tabpanel"]`,
      ),
    );
    const clone = /** @type {Element} */ (tab.cloneNode(true));
    const originals = [...tab.querySelectorAll('*')];
    for (const [index, element] of [...clone.querySelectorAll('*')].entries()) {
      if (excluded.has(originals[index])) element.remove();
    }
    // Accessible-name order: aria-labelledby, aria-label, then content.
    const labelledBy = attributeIds(tab, 'aria-labelledby')
      .map((id) => ids.get(id))
      .filter((element) => element && !element.closest(forbidden))
      .map((element) => element?.textContent ?? '')
      .join(' ')
      .trim();
    const label = (
      labelledBy ||
      (tab.getAttribute('aria-label') ?? '').trim() ||
      clone.textContent ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (!label) continue;
    const paragraph = root.ownerDocument.createElement('p');
    const strong = root.ownerDocument.createElement('strong');
    strong.setAttribute(TAB_LABEL_ATTRIBUTE, '');
    strong.textContent = label;
    paragraph.appendChild(strong);
    panel.prepend(paragraph);
    panel.removeAttribute('hidden');
    panel.removeAttribute('aria-hidden');
    usedTabs.add(tab);
  }
  let removed = 0;
  for (const list of matchingElements(root, '[role="tablist"]')) {
    const ownTabs = [...list.querySelectorAll('[role="tab"]')].filter(
      (tab) => tab.closest('[role="tablist"]') === list,
    );
    if (list !== root && ownTabs.length && ownTabs.every((tab) => usedTabs.has(tab))) {
      list.remove();
      removed++;
    }
  }
  return removed;
}

/** @param {Element} element @param {string} name @returns {string[]} */
function attributeIds(element, name) {
  return (element.getAttribute(name) ?? '').trim().split(/\s+/).filter(Boolean);
}
