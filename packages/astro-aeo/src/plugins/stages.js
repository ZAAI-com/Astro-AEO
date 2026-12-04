// @ts-check
// The plugin lifecycle stages, in the order they run. Edge-safe: no `node:` imports.

export const PLUGIN_STAGES = /** @type {const} */ ([
  'page:discovered',
  'page:extract',
  'page:transform',
  'page:metadata',
  'graph:build',
  'rag:record',
  'artifact:generate',
  'artifact:validate',
  'build:complete',
]);
