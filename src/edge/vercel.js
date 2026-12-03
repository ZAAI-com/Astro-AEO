// @ts-check
import { createEdgePlugin } from './plugin.js';

export { createVercelHandler } from './runtime/vercel-handler.js';

/** Add to `aeo({ plugins: [...] })` on a fully static site deployed to Vercel. */
export function vercelEdge() {
  return createEdgePlugin('vercel');
}
