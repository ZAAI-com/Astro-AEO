// @ts-check
export const ANALYTICS_CONSOLE_MARKER = 'astro-aeo:analytics-v1 ';
/** @param {Pick<Console, 'log'>} [logger] @returns {import('../../entries/analytics.js').AnalyticsSink} */
export function createConsoleSink(logger = console) {
  return (event) => {
    logger.log(`${ANALYTICS_CONSOLE_MARKER}${JSON.stringify(event)}`);
  };
}
/** @param {{ url: string; headers?: Record<string, import('../../entries/index.js').AnalyticsRuntimeSecret>; secret?: (name: string) => string | undefined; fetch?: typeof fetch }} options @returns {import('../../entries/analytics.js').AnalyticsSink} */
export function createWebhookSink(options) {
  httpsUrl(options.url);
  return async (event) => {
    await post(options.url, { version: 1, events: [event] }, options);
  };
}
/** @param {{ meter?: { createCounter(name: string): { add(value: number, attributes: Record<string, string | number>): void } }; endpoint?: string; headers?: Record<string, import('../../entries/index.js').AnalyticsRuntimeSecret>; secret?: (name: string) => string | undefined; fetch?: typeof fetch; clock?: () => number }} options @returns {import('../../entries/analytics.js').AnalyticsSink} */
export function createOpenTelemetrySink(options) {
  if (options.meter) {
    const counter = options.meter.createCounter('astro_aeo.requests');
    return (event) => {
      counter.add(1, attributes(event));
    };
  }
  if (!options.endpoint) throw new TypeError('astro-aeo: OpenTelemetry requires an optional-peer meter or an HTTPS OTLP endpoint');
  httpsUrl(options.endpoint);
  const clock = options.clock ?? Date.now;
  const created = BigInt(Math.trunc(clock())) * 1000000n;
  // A delta stream (one per attribute set) has contiguous, non-overlapping intervals: each point
  // starts at the previous point's time, the first at sink creation (OpenTelemetry metrics data
  // model). A point never repeats or precedes its stream's last time, so it is bumped by 1 ns.
  /** @type {Map<string, bigint>} */
  const last = new Map();
  return async (event) => {
    const values = attributes(event);
    const stream = JSON.stringify(values);
    const start = last.get(stream) ?? created;
    const now = BigInt(Math.trunc(clock())) * 1000000n;
    const end = now > start ? now : start + 1n;
    last.set(stream, end);
    const time = String(end);
    await post(
      /** @type {string} */ (options.endpoint),
      {
        resourceMetrics: [
          {
            scopeMetrics: [
              {
                scope: { name: 'astro-aeo', version: '1' },
                metrics: [
                  {
                    name: 'astro_aeo.requests',
                    sum: {
                      aggregationTemporality: 1,
                      isMonotonic: true,
                      dataPoints: [
                        {
                          startTimeUnixNano: String(start),
                          timeUnixNano: time,
                          asInt: '1',
                          attributes: Object.entries(values).map(([key, value]) => ({ key, value: typeof value === 'number' ? (Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value }) : { stringValue: value } })),
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      options,
    );
  };
}
/** @param {import('../../entries/analytics.js').AnalyticsEventV1} event */
function attributes(event) {
  return { crawler: event.crawler.identity, classification: event.crawler.classification, representation: event.representation, surface: event.surface, status: event.status, method: event.method, scope: event.scope, sample_rate: event.sampleRate };
}
/** @param {string} value */
function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new TypeError('astro-aeo: analytics delivery requires an HTTPS URL without credentials or fragment');
}
/** @param {string} url @param {unknown} body @param {{ headers?: Record<string, import('../../entries/index.js').AnalyticsRuntimeSecret>; secret?: (name: string) => string | undefined; fetch?: typeof fetch }} options */
async function post(url, body, options) {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const [name, reference] of Object.entries(options.headers ?? {})) {
    // The sink always sends its own content type, so a configured one is never resolved or used.
    if (name.toLowerCase() === 'content-type') continue;
    const secret = options.secret?.(reference.env);
    if (!secret) throw new Error('astro-aeo: analytics runtime secret is unavailable');
    headers.set(name, `${reference.prefix ?? ''}${secret}`);
  }
  // Content type is a protocol requirement, not a secret-overridable header.
  headers.set('content-type', 'application/json');
  const response = await (options.fetch ?? globalThis.fetch)(url, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(2000) });
  // Delivery responses are not visitor responses, and need not retain a body.
  void response.body?.cancel().catch(() => {});
  if (!response.ok || response.status >= 300) throw new Error('astro-aeo: analytics delivery was rejected');
}
