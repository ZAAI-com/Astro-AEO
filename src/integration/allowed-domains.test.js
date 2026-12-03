import { describe, expect, test } from 'vitest';
import {
  allowedDomainsWarning,
  hostnamesMissingFromAllowedDomains,
  isOriginAllowed,
} from './allowed-domains.js';

describe('isOriginAllowed', () => {
  const site = 'https://shop.example.com';

  test('matches an exact hostname pattern as written, as Astro does', () => {
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.com' }])).toBe(true);
    expect(isOriginAllowed('https://Shop.Example.com', [{ hostname: 'shop.example.com' }])).toBe(
      true,
    );
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.COM' }])).toBe(false);
    expect(isOriginAllowed(site, [{ hostname: 'example.com' }])).toBe(false);
  });

  test('*. allows exactly one subdomain level', () => {
    const allowed = [{ hostname: '*.example.com' }];
    expect(isOriginAllowed('https://shop.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://a.shop.example.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://example.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://badexample.com', allowed)).toBe(false);
  });

  test('**. allows any subdomain depth but not the apex', () => {
    const allowed = [{ hostname: '**.example.com' }];
    expect(isOriginAllowed('https://shop.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://a.shop.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://example.com', allowed)).toBe(false);
  });

  test('an entry without a hostname allows every host, as Astro does', () => {
    expect(isOriginAllowed(site, [{ protocol: 'https' }])).toBe(true);
  });

  test('requires one entry to allow the protocol, hostname and port together', () => {
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.com', protocol: 'http' }])).toBe(false);
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.com', protocol: 'https' }])).toBe(true);
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.com', port: '8080' }])).toBe(false);
    expect(isOriginAllowed(site, [{ hostname: 'shop.example.com', port: '443' }])).toBe(true);
    expect(
      isOriginAllowed('http://shop.example.com', [{ hostname: 'shop.example.com', port: '80' }]),
    ).toBe(true);
    expect(
      isOriginAllowed('https://shop.example.com:8443', [
        { hostname: 'shop.example.com', port: '8443' },
      ]),
    ).toBe(true);
    expect(
      isOriginAllowed(site, [{ protocol: 'http' }, { hostname: 'shop.example.com', port: '8080' }]),
    ).toBe(false);
  });

  test('treats missing or malformed configuration as not allowed', () => {
    expect(isOriginAllowed(site, undefined)).toBe(false);
    expect(isOriginAllowed(site, [])).toBe(false);
    expect(
      isOriginAllowed(site, [
        null,
        'shop.example.com',
        { hostname: 7 },
        { hostname: 'shop.example.com', port: 443 },
      ]),
    ).toBe(false);
    expect(isOriginAllowed('not a url', [{}])).toBe(false);
  });
});

describe('hostnamesMissingFromAllowedDomains', () => {
  test('lists each uncovered hostname once, in order', () => {
    expect(
      hostnamesMissingFromAllowedDomains(
        [
          'https://example.com',
          'https://fr.example.com',
          'https://example.com/',
          'https://de.example.com',
        ],
        [{ hostname: 'fr.example.com' }],
      ),
    ).toEqual(['example.com', 'de.example.com']);
  });

  test('returns nothing when every hostname is covered', () => {
    expect(
      hostnamesMissingFromAllowedDomains(
        ['https://example.com', 'https://fr.example.com'],
        [{ hostname: 'example.com' }, { hostname: '*.example.com' }],
      ),
    ).toEqual([]);
  });

  test('skips origins that do not parse', () => {
    expect(hostnamesMissingFromAllowedDomains(['not a url', ''], [])).toEqual([]);
  });
});

describe('allowedDomainsWarning', () => {
  test('names the hostnames and gives a block to merge when none is listed yet', () => {
    const message = allowedDomainsWarning(['example.com', 'fr.example.com']);
    expect(message).toContain('example.com, fr.example.com are not listed');
    expect(message).toContain(
      'merging it into an existing security block rather than replacing it',
    );
    expect(message).toContain(
      "security: { allowedDomains: [{ hostname: 'example.com' }, { hostname: 'fr.example.com' }] },",
    );
    expect(message).not.toContain('\u2014');
  });

  test('asks to append entries when allowedDomains already lists some', () => {
    const message = allowedDomainsWarning(['example.com'], true);
    expect(message).toContain('to the existing security.allowedDomains array');
    expect(message).toContain("  { hostname: 'example.com' }\n");
    expect(message).not.toContain('security: {');
  });

  test('uses the singular for one hostname', () => {
    expect(allowedDomainsWarning(['example.com'])).toContain(
      'example.com is not listed, so requests for it',
    );
  });
});
