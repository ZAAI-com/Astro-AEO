// @ts-check
// Builds whose writer has not committed yet. The sitemap finalizer commits in its
// own astro:build:done, after every other integration's hook. When one of those
// throws first, Astro stops running hooks and the CLI ends with process.exit(1):
// nothing of ours runs before the process ends, except an 'exit' listener. It runs
// synchronously, so every armed callback (and all it calls) must be synchronous.

/** @type {Set<() => void>} */
const armed = new Set();
let listening = false;

/**
 * Arm a callback that ends one uncommitted build when the process exits. The one
 * 'exit' listener is added the first time a build arms, never twice.
 * @param {() => void} abort
 * @returns {() => void} release: disarms this callback, for a build that settled.
 */
export function guardUncommittedBuild(abort) {
  if (!listening) {
    listening = true;
    process.on('exit', drainUncommittedBuilds);
  }
  armed.add(abort);
  return () => {
    armed.delete(abort);
  };
}

/** Run every armed callback once, then forget them. Never throws. */
export function drainUncommittedBuilds() {
  const callbacks = [...armed];
  armed.clear();
  for (const callback of callbacks) {
    try {
      callback();
    } catch {
      // Best effort: one build's cleanup must not stop another's.
    }
  }
}
