import { test, expect, describe } from 'vitest';
import { buildRobotsTxt } from './emit-robots-txt.js';
import { resolveConfig } from '../../config/config.js';

describe('buildRobotsTxt', () => {
  test('allow then disallow, with sitemap and llms hints', () => {
    const config = resolveConfig({
      discovery: { robots: { enabled: true, allow: ['Googlebot'], disallow: ['GPTBot'] } },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: Googlebot\nAllow: /');
    expect(out).toContain('User-agent: GPTBot\nDisallow: /');
    expect(out).toContain('Sitemap: https://x.com/sitemap-index.xml');
    expect(out).toContain('# llms.txt: https://x.com/llms.txt');
    expect(out.indexOf('Googlebot')).toBeLessThan(out.indexOf('GPTBot'));
  });

  test('wildcard fallback when no bots configured', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: *\nAllow: /');
  });

  test('custom sitemapPath and extraLines', () => {
    const config = resolveConfig({
      discovery: {
        robots: { enabled: true, sitemapPath: '/sitemap.xml', extraLines: ['# custom'] },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('Sitemap: https://x.com/sitemap.xml');
    expect(out.trimEnd().endsWith('# custom')).toBe(true);
  });

  test('base path is prefixed onto the sitemap and llms.txt urls', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    const out = buildRobotsTxt(config, 'https://x.com', '/docs');
    expect(out).toContain('Sitemap: https://x.com/docs/sitemap-index.xml');
    expect(out).toContain('# llms.txt: https://x.com/docs/llms.txt');
    // a trailing slash on base is normalized away
    const out2 = buildRobotsTxt(config, 'https://x.com', '/docs/');
    expect(out2).toContain('Sitemap: https://x.com/docs/sitemap-index.xml');
  });

  test('empty base leaves the urls unprefixed', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    const out = buildRobotsTxt(config, 'https://x.com', '');
    expect(out).toContain('Sitemap: https://x.com/sitemap-index.xml');
    expect(out).toContain('# llms.txt: https://x.com/llms.txt');
  });

  test('universal group leads named allows and appears exactly once (default)', () => {
    const config = resolveConfig({
      discovery: { robots: { enabled: true, allow: ['Googlebot'] } },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: *\nAllow: /');
    expect(out.indexOf('User-agent: *')).toBeLessThan(out.indexOf('User-agent: Googlebot'));
    expect(out.match(/User-agent: \*/g)).toHaveLength(1);
  });

  test('universalAllow: false drops the wildcard group but keeps named allows', () => {
    const config = resolveConfig({
      discovery: { robots: { enabled: true, universalAllow: false, allow: ['Googlebot'] } },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).not.toContain('User-agent: *');
    expect(out).toContain('User-agent: Googlebot\nAllow: /');
  });

  test('a "*" already in allow suppresses the duplicate universal group', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true, allow: ['*'] } } });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out.match(/User-agent: \*/g)).toHaveLength(1);
  });

  test('a "User-agent: *" in extraLines suppresses the duplicate universal group', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          allow: ['Googlebot'],
          extraLines: ['User-agent: *', 'Disallow: /private'],
        },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out.match(/User-agent: \*/g)).toHaveLength(1);
  });

  test('sitemap line is present when a sitemap is available (default)', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    const out = buildRobotsTxt(config, 'https://x.com', '', true);
    expect(out).toContain('Sitemap: https://x.com/sitemap-index.xml');
  });

  test('sitemap line is omitted when no sitemap is available', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    const out = buildRobotsTxt(config, 'https://x.com', '', false);
    expect(out).not.toContain('Sitemap:');
    // the rest of robots.txt is unaffected
    expect(out).toContain('User-agent: *\nAllow: /');
    expect(out).toContain('# llms.txt: https://x.com/llms.txt');
  });

  test('universal allow coexists with a named disallow', () => {
    const config = resolveConfig({
      discovery: { robots: { enabled: true, disallow: ['GPTBot'] } },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: *\nAllow: /');
    expect(out).toContain('User-agent: GPTBot\nDisallow: /');
  });

  test('preserves custom bytes when no new content signal is configured', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          allow: ['Googlebot'],
          disallow: ['GPTBot'],
          extraLines: ['# custom'],
        },
      },
    });
    expect(buildRobotsTxt(config, 'https://x.com')).toBe(
      'User-agent: *\nAllow: /\n\n' +
        'User-agent: Googlebot\nAllow: /\n\n' +
        'User-agent: GPTBot\nDisallow: /\n\n' +
        'Sitemap: https://x.com/sitemap-index.xml\n' +
        '# llms.txt: https://x.com/llms.txt\n' +
        '# custom\n',
    );
  });

  test('renders frozen training blocks for search-open-training-closed', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'search-open-training-closed',
          includeSitemap: false,
          includeLlmsTxt: false,
        },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toBe(
      'User-agent: *\nAllow: /\n\n' +
        'User-agent: GPTBot\nDisallow: /\n\n' +
        'User-agent: ClaudeBot\nDisallow: /\n\n' +
        'User-agent: Google-Extended\nDisallow: /\n\n' +
        'User-agent: Applebot-Extended\nDisallow: /\n\n' +
        'User-agent: Meta-ExternalAgent\nDisallow: /\n\n' +
        'User-agent: Amazonbot\nDisallow: /\n\n' +
        'User-agent: CCBot\nDisallow: /\n\n',
    );
  });

  test('allows only non-training retrieval registry entries in retrieval-only', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'retrieval-only',
          includeSitemap: false,
          includeLlmsTxt: false,
        },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: *\nDisallow: /');
    for (const token of [
      'OAI-SearchBot',
      'ChatGPT-User',
      'Claude-SearchBot',
      'Claude-User',
      'PerplexityBot',
      'Perplexity-User',
      'Googlebot',
      'bingbot',
    ]) {
      expect(out).toContain(`User-agent: ${token}\nAllow: /`);
    }
    for (const token of [
      'Google-Extended',
      'GPTBot',
      'Applebot-Extended',
      'Meta-ExternalAgent',
      'Amazonbot',
      'CCBot',
    ]) {
      expect(out).not.toContain(`User-agent: ${token}`);
    }
  });

  test('applies case-insensitive known overrides and sorted unknown overrides', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'closed',
          allow: ['gptbot', 'ZetaBot', 'AlphaBot'],
          includeSitemap: false,
          includeLlmsTxt: false,
        },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain('User-agent: GPTBot\nAllow: /');
    expect(out.indexOf('User-agent: AlphaBot')).toBeLessThan(out.indexOf('User-agent: ZetaBot'));
  });

  test('appends explicit Content Signals without inferring them from a preset', () => {
    const without = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'open',
          includeSitemap: false,
          includeLlmsTxt: false,
        },
      },
    });
    expect(buildRobotsTxt(without, 'https://x.com')).not.toContain('Content-Signal');

    const withSignals = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'open',
          includeSitemap: false,
          includeLlmsTxt: false,
          contentSignals: { search: true, aiInput: false, aiTrain: false },
        },
      },
    });
    expect(buildRobotsTxt(withSignals, 'https://x.com')).toBe(
      'User-agent: *\nAllow: /\n' +
        '# Experimental Content Signals, not part of RFC 9309\n' +
        'Content-Signal: search=yes, ai-input=no, ai-train=no\n' +
        '\n',
    );
  });

  test('places Content-Signal inside each user-agent group', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          policy: 'search-open-training-closed',
          includeSitemap: false,
          includeLlmsTxt: false,
          contentSignals: { search: true, aiInput: true, aiTrain: false },
        },
      },
    });
    const out = buildRobotsTxt(config, 'https://x.com');
    expect(out).toContain(
      'User-agent: *\nAllow: /\n' +
        '# Experimental Content Signals, not part of RFC 9309\n' +
        'Content-Signal: search=yes, ai-input=yes, ai-train=no\n\n',
    );
    expect(out).toContain(
      'User-agent: GPTBot\nDisallow: /\n' +
        '# Experimental Content Signals, not part of RFC 9309\n' +
        'Content-Signal: search=yes, ai-input=yes, ai-train=no\n\n',
    );
    expect(out.trimEnd().endsWith('Content-Signal: search=yes, ai-input=yes, ai-train=no')).toBe(
      true,
    );
  });

  test('synthesizes a wildcard group when custom output has none', () => {
    const config = resolveConfig({
      discovery: {
        robots: {
          enabled: true,
          universalAllow: false,
          includeSitemap: false,
          includeLlmsTxt: false,
          contentSignals: { search: false, aiInput: false, aiTrain: false },
        },
      },
    });
    expect(buildRobotsTxt(config, 'https://x.com')).toBe(
      'User-agent: *\n' +
        '# Experimental Content Signals, not part of RFC 9309\n' +
        'Content-Signal: search=no, ai-input=no, ai-train=no\n',
    );
  });

  test('uses accepted root llms claims rather than the raw config flag', () => {
    const config = resolveConfig({ discovery: { robots: { enabled: true } } });
    expect(buildRobotsTxt(config, 'https://x.com', '', true, false)).not.toContain('# llms.txt:');
  });

  test('does not advertise root llms.txt under locale-only indexes', () => {
    const config = resolveConfig({
      discovery: { robots: { enabled: true, includeSitemap: false } },
      i18n: { indexes: 'locale' },
    });
    expect(buildRobotsTxt(config, 'https://x.com')).not.toContain('# llms.txt:');
  });
});
