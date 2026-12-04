// @ts-check
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname } from 'node:os';

/**
 * Hold an exclusive private-state lock. The claim is an atomic `linkSync` from
 * a private temporary. A stale lock (same host, proven-dead PID) can only be
 * reclaimed inside a dedicated `${path}.reclaim` mutex created with
 * `O_CREAT|O_EXCL`, so two contenders can never both validate the same inode
 * and unlink each other's replacement lock. Only a hard kill inside the
 * microsecond-wide critical section leaves the mutex behind, which blocks
 * future reclamation while ordinary claim and release keep working: the
 * fail-closed posture the callers document.
 *
 * @param {string} path
 * @param {{ busy: string; unsafe: string; changed: string }} messages
 * @param {(error: unknown) => void} [onReleaseError]
 * @returns {() => void} release
 */
export function acquirePrivateLock(path, messages, onReleaseError) {
  const nonce = randomUUID();
  const record = { version: 1, hostname: hostname(), pid: process.pid, nonce };
  const temporary = `${path}.${process.pid}.${nonce}.tmp`;
  const mutex = `${path}.reclaim`;
  const writeTemporary = () => {
    const fd = openSync(
      temporary,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
      0o600,
    );
    try {
      writeFileSync(fd, `${JSON.stringify(record)}\n`);
    } finally {
      closeSync(fd);
    }
  };
  const claim = () => {
    try {
      linkSync(temporary, path);
      return true;
    } catch (error) {
      if (/** @type {any} */ (error)?.code !== 'EEXIST') throw error;
      return false;
    }
  };

  writeTemporary();
  try {
    if (!claim()) reclaimStaleLock(path, mutex, claim, messages);
  } finally {
    rmSync(temporary, { force: true });
  }

  let held = true;
  return () => {
    if (!held) return;
    held = false;
    try {
      // Unlike reclamation, release must tell a lock it cannot read from an
      // absent or foreign one: an unreadable lock stays behind and is reported.
      const current = readLockForRelease(path);
      // A hostname can change during a long build. The captured nonce and PID
      // prove ownership; consulting the current hostname would strand our lock.
      if (
        current.kind === 'record' &&
        current.record.nonce === nonce &&
        current.record.pid === record.pid
      ) {
        const stat = lstatSync(path);
        if (stat.isFile() && !stat.isSymbolicLink()) rmSync(path, { force: true });
      }
    } catch (error) {
      // A retained lock fails closed next time, but the owner can diagnose it.
      try {
        onReleaseError?.(error);
      } catch {}
    }
  };
}

/**
 * Reclaim a validated stale lock under the reclaim mutex. Every validation
 * failure rethrows and leaves the stale lock in place.
 *
 * @param {string} path
 * @param {string} mutex
 * @param {() => boolean} claim
 * @param {{ busy: string; unsafe: string; changed: string }} messages
 */
function reclaimStaleLock(path, mutex, claim, messages) {
  let fd;
  try {
    fd = openSync(mutex, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  } catch (error) {
    // Another contender owns the critical section; fail closed.
    if (/** @type {any} */ (error)?.code !== 'EEXIST') throw error;
    throw new Error(messages.busy);
  }
  try {
    const prior = readPrivateLock(path);
    if (!prior || prior.hostname !== hostname() || processExists(prior.pid)) {
      throw new Error(messages.busy);
    }
    const before = lstatSync(path);
    if (!before.isFile() || before.isSymbolicLink()) throw new Error(messages.unsafe);
    const confirmed = readPrivateLock(path);
    const after = lstatSync(path);
    if (
      !confirmed ||
      confirmed.nonce !== prior.nonce ||
      before.dev !== after.dev ||
      before.ino !== after.ino
    ) {
      throw new Error(messages.changed);
    }
    rmSync(path, { force: true });
    if (!claim()) throw new Error(messages.busy);
  } finally {
    try {
      closeSync(fd);
    } catch {}
    rmSync(mutex, { force: true });
  }
}

/**
 * Load only a strictly validated, regular non-symlink lock record.
 * @param {string} path
 */
export function readPrivateLock(path) {
  let fd;
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (!fstatSync(fd).isFile()) return null;
    const value = JSON.parse(readFileSync(fd, 'utf8'));
    return isValidLockRecord(value) ? value : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
  }
}

/**
 * The release-time read. A missing lock is `absent`, and a symlink, non-file
 * or invalid record is `other`; neither grants removal. Every other filesystem
 * failure throws, so the owner learns its lock may have been left behind.
 *
 * @param {string} path
 * @returns {{ kind: 'absent' } | { kind: 'other' } | { kind: 'record'; record: { version: 1; hostname: string; pid: number; nonce: string } }}
 */
function readLockForRelease(path) {
  /** @param {unknown} error */
  const code = (error) => /** @type {any} */ (error)?.code;
  let fd;
  try {
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (code(error) === 'ENOENT') return { kind: 'absent' };
      throw error;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return { kind: 'other' };
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (code(error) === 'ENOENT') return { kind: 'absent' };
      // O_NOFOLLOW met a symlink swapped in after the lstat.
      if (code(error) === 'ELOOP') return { kind: 'other' };
      throw error;
    }
    if (!fstatSync(fd).isFile()) return { kind: 'other' };
    let value;
    try {
      value = JSON.parse(readFileSync(fd, 'utf8'));
    } catch (error) {
      if (error instanceof SyntaxError) return { kind: 'other' };
      throw error;
    }
    return isValidLockRecord(value) ? { kind: 'record', record: value } : { kind: 'other' };
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
  }
}

/** @param {any} value */
function isValidLockRecord(value) {
  return Boolean(
    value?.version === 1 &&
      typeof value.hostname === 'string' &&
      value.hostname &&
      Number.isSafeInteger(value.pid) &&
      value.pid > 0 &&
      typeof value.nonce === 'string' &&
      /^[A-Za-z0-9-]{8,128}$/u.test(value.nonce) &&
      Object.keys(value).every((key) => ['version', 'hostname', 'pid', 'nonce'].includes(key)),
  );
}

/**
 * The cause of a lock failure, safe for diagnostics: a known lock reason, a
 * bounded filesystem code, or `unknown`. Never a path or an error message.
 *
 * @param {unknown} error
 * @param {{ busy: string; unsafe: string; changed: string }} messages
 * @returns {string}
 */
export function lockFailureCause(error, messages) {
  const value = /** @type {{ message?: unknown; code?: unknown } | null} */ (error);
  for (const [key, message] of Object.entries(messages)) {
    if (value?.message === message) return key === 'busy' ? 'locked' : key;
  }
  return typeof value?.code === 'string' && /^E[A-Z0-9]{1,31}$/u.test(value.code)
    ? `filesystem:${value.code}`
    : 'unknown';
}

/**
 * Best-effort, read-only lock facts for diagnostics. A missing or unreadable
 * record grants no ownership or reclamation authority. Never expose its values.
 * @param {string} path
 * @returns {{ present: boolean; mutexPresent: boolean; record: { pidAlive: boolean; sameHost: boolean } | null }}
 */
export function inspectPrivateLock(path) {
  const present = presentEntry(path);
  const mutexPresent = presentEntry(`${path}.reclaim`);
  try {
    const record = readPrivateLock(path);
    return {
      present,
      mutexPresent,
      record: record
        ? { pidAlive: processExists(record.pid), sameHost: record.hostname === hostname() }
        : null,
    };
  } catch {
    return { present, mutexPresent, record: null };
  }
}

/** @param {string} path */
function presentEntry(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {number} pid
 */
export function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {any} */ (error)?.code !== 'ESRCH';
  }
}
