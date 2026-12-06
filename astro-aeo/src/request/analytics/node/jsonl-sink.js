// @ts-check
// This module is reachable only through enabled generated Node entrypoints.
import { constants } from 'node:fs';
import { lstat, mkdir, open } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

/** @param {string} filename @param {string} [root] @returns {import('../../../entries/analytics.js').AnalyticsSink} */
export function createJsonlSink(filename = '.astro/aeo-analytics/events-v1.jsonl', root = process.cwd()) {
  const target = resolve(root, filename);
  const path = relative(root, target);
  // `relative()` uses a backslash on Windows, so parent components are matched with either separator.
  if (!path || /^\.\.(?:[\\/]|$)/.test(path) || isAbsolute(path)) throw new TypeError('astro-aeo: analytics JSONL path must stay inside the project');
  let queue = Promise.resolve();
  return (event) => {
    const work = queue.then(async () => {
      // Refuse symlinks at every existing ancestor and the destination. Never
      // truncate existing logs; serialization keeps concurrent lines complete.
      let current = resolve(root);
      const rootStat = await lstat(current);
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('Unsafe analytics root');
      // Split only on what the platform treats as a separator (a backslash is a name character on
      // POSIX), so the folders created are the ones `open()` walks.
      for (const part of relative(root, dirname(target))
        .split(sep === '\\' ? /[\\/]/ : '/')
        .filter(Boolean)) {
        current = resolve(current, part);
        try {
          await mkdir(current, { mode: 0o700 });
        } catch (error) {
          if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
        }
        const stat = await lstat(current);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe analytics directory');
      }
      // Best effort: the `lstat` checks above refuse a symlink (or non-directory) that already exists
      // at an ancestor, and `O_NOFOLLOW` refuses one at the file itself. `O_NOFOLLOW` covers only the
      // last component, so an ancestor swapped for a symlink between its check and this `open()` is
      // followed. Closing that needs an open relative to a checked directory handle (`openat`),
      // which Node does not offer without native code. Exploiting it needs write access to the
      // project directory while the server runs.
      const file = await open(target, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      try {
        if (!(await file.stat()).isFile()) throw new Error('Unsafe analytics destination');
        await file.chmod(0o600);
        await file.writeFile(`${JSON.stringify(event)}\n`);
      } finally {
        await file.close();
      }
    });
    queue = work.catch(() => {});
    return work;
  };
}
