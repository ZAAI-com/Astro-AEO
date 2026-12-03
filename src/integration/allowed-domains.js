// @ts-check

/**
 * Astro's Node adapter builds a request's URL from its `Host` header only when that
 * host matches `security.allowedDomains` (Astro 6, and Astro 7.4 or newer). Any other
 * request reaches the app as `localhost`, which the runtime correctly refuses to
 * treat as the configured site. These helpers decide which configured origins the
 * project has not allowed, so the build can name them before a deploy returns 404.
 *
 * Matching mirrors Astro's `validateHost`: one entry must allow the origin's protocol,
 * hostname and port together. An entry without `protocol` allows `http` and `https`;
 * one without `port` allows any port, and one with `port` is compared against the
 * origin's port or its protocol's default. Hostnames follow `matchHostname` with
 * wildcards enabled and compare the pattern exactly as written, as Astro does: an
 * entry without a hostname allows every host, `*.example.com` allows exactly one
 * subdomain level, and `**.example.com` allows any depth of subdomain but not the apex.
 */

/** @type {Record<string, string>} */
const DEFAULT_PORTS = { http: '80', https: '443' };

/**
 * @param {string} hostname Lowercase request hostname.
 * @param {string | undefined} pattern
 * @returns {boolean}
 */
function matchesHostname(hostname, pattern) {
  if (!pattern) return true;
  if (pattern.startsWith('**.')) {
    const suffix = pattern.slice(2);
    return hostname !== suffix.slice(1) && hostname.endsWith(suffix);
  }
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1);
    if (!hostname.endsWith(suffix)) return false;
    const label = hostname.slice(0, -suffix.length);
    return label.length > 0 && !label.includes('.');
  }
  return pattern === hostname;
}

/**
 * @typedef {{ protocol: string, hostname: string, port: string }} OriginParts
 * `protocol` has no trailing colon; `port` is empty when the origin has none.
 */

/**
 * @param {unknown} entry
 * @param {OriginParts} origin
 * @returns {boolean}
 */
function matchesEntry(entry, origin) {
  if (!entry || typeof entry !== 'object') return false;
  const { hostname, protocol, port } =
    /** @type {{ hostname?: unknown, protocol?: unknown, port?: unknown }} */ (entry);
  if (hostname !== undefined && typeof hostname !== 'string') return false;
  if (protocol !== undefined && typeof protocol !== 'string') return false;
  if (port !== undefined && typeof port !== 'string') return false;
  if (protocol === undefined) {
    if (origin.protocol !== 'http' && origin.protocol !== 'https') return false;
  } else if (protocol !== origin.protocol) {
    return false;
  }
  if (!matchesHostname(origin.hostname, hostname)) return false;
  if (port === undefined) return true;
  return port === (origin.port || DEFAULT_PORTS[origin.protocol]);
}

/**
 * Whether one `allowedDomains` entry allows `origin`'s protocol, hostname and port.
 * @param {string | URL} origin
 * @param {unknown} allowedDomains
 * @returns {boolean}
 */
export function isOriginAllowed(origin, allowedDomains) {
  if (!Array.isArray(allowedDomains)) return false;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  const parts = { protocol: url.protocol.slice(0, -1), hostname: url.hostname, port: url.port };
  return allowedDomains.some((entry) => matchesEntry(entry, parts));
}

/**
 * Hostnames of `origins` that no `allowedDomains` entry covers, deduplicated in
 * first-seen order. Unparseable origins are skipped.
 * @param {Iterable<string>} origins
 * @param {unknown} allowedDomains
 * @returns {string[]}
 */
export function hostnamesMissingFromAllowedDomains(origins, allowedDomains) {
  /** @type {string[]} */
  const missing = [];
  for (const origin of origins) {
    let hostname;
    try {
      hostname = new URL(origin).hostname;
    } catch {
      continue;
    }
    if (!hostname || missing.includes(hostname)) continue;
    if (!isOriginAllowed(origin, allowedDomains)) missing.push(hostname);
  }
  return missing;
}

/**
 * @param {string[]} hostnames
 * @param {boolean} hasAllowedDomains Whether the config already lists allowed domains.
 * @returns {string}
 */
export function allowedDomainsWarning(hostnames, hasAllowedDomains = false) {
  const entries = hostnames.map((hostname) => `{ hostname: '${hostname}' }`).join(', ');
  const fix = hasAllowedDomains
    ? 'Add these entries to the existing security.allowedDomains array in your Astro config, ' +
      'keeping the entries already there (an entry that names a protocol or port must also ' +
      'match the site URL):\n\n' +
      `  ${entries}\n`
    : 'Add this to your Astro config, merging it into an existing security block rather than ' +
      'replacing it (it also lets Astro trust matching X-Forwarded-Host values from your ' +
      'proxy):\n\n' +
      `  security: { allowedDomains: [${entries}] },\n`;
  return (
    `astro-aeo: the Node adapter builds the request URL from the Host header only for domains ` +
    `listed in security.allowedDomains (Astro 6, and Astro 7.4 or newer). ${hostnames.join(', ')} ` +
    `${hostnames.length === 1 ? 'is' : 'are'} not listed, so requests for ` +
    `${hostnames.length === 1 ? 'it' : 'them'} reach the server as localhost and the ` +
    `request-time llms.txt files and corpus paths answer 404. ${fix}`
  );
}
