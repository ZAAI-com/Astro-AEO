// @ts-check
// Isolation of internal rewrite responses: private headers stripped, lazy
// bodies buffered while collection is active, and request state restored once.
import {
  cancelResponseBody,
  isIdentityEncoded,
  isUtf8HtmlResponse,
  responseBodyForbidden,
} from '../shared/http/respond.js';
import {
  INTERNAL_PURPOSE_HEADER,
  mergeCommaHeader,
  stripInternalHeaders,
} from './internal-state.js';

/**
 * Marker-bearing corpus source responses are internal implementation details.
 * Keep them out of shared caches even when the application response was cacheable.
 * @param {Response} response
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function isolateCorpusResponse(response, request) {
  const headers = new Headers(response.headers);
  stripInternalHeaders(headers);
  headers.set('cache-control', 'private, no-store');
  headers.set('vary', mergeCommaHeader(headers.get('vary'), INTERNAL_PURPOSE_HEADER));
  const body = isTransformableInternalResponse(response, request)
    ? await bufferedInternalBody(response, request)
    : null;
  if (body === null) cancelResponseBody(response);
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Remove the private request channel from the response without changing its
 * representation or cache policy.
 * @param {Response} response
 * @param {Request} request
 * @param {boolean} collect
 * @returns {Promise<Response>}
 */
export async function isolateInternalResponse(response, request, collect) {
  const headers = new Headers(response.headers);
  stripInternalHeaders(headers);
  const transformable = isTransformableInternalResponse(response, request);
  const body = transformable
    ? await bufferedInternalBody(response, request)
    : collect
      ? null
      : responseBodyForbidden(request, response.status)
        ? null
        : response.body;
  if ((!transformable && collect) || responseBodyForbidden(request, response.status)) {
    cancelResponseBody(response);
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Consume lazy application streams while collection and corpus isolation are
 * still active. The reconstructed response preserves the exact bytes.
 * @param {Response} response
 * @param {Request} request
 * @returns {Promise<ArrayBuffer | null>}
 */
export async function bufferedInternalBody(response, request) {
  if (responseBodyForbidden(request, response.status) || !response.body) return null;
  return response.arrayBuffer();
}

/** @param {Response} response @param {Request} request @returns {boolean} */
export function isTransformableInternalResponse(response, request) {
  return (
    !responseBodyForbidden(request, response.status) &&
    isUtf8HtmlResponse(response) &&
    isIdentityEncoded(response) &&
    response.status !== 206 &&
    !(response.status >= 300 && response.status < 400)
  );
}

/** @param {Response} response @returns {Response} */
export function bodylessResponse(response) {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * Keep a rewritten request state alive for an opaque streaming response. The
 * state is restored exactly once when the consumer closes or cancels the body.
 * @param {Response} response
 * @param {() => void} restore
 * @returns {Response}
 */
export function restoreAfterBody(response, restore) {
  if (!response.body) {
    restore();
    return response;
  }
  const reader = response.body.getReader();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    restore();
  };
  const body = new ReadableStream({
    async pull(controller) {
      let settled = false;
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          settled = true;
          controller.close();
        } else {
          controller.enqueue(chunk.value);
        }
      } catch (error) {
        settled = true;
        try {
          controller.error(error);
        } catch {}
      } finally {
        if (settled) finish();
      }
    },
    cancel(reason) {
      try {
        void reader.cancel(reason).catch(() => {});
      } finally {
        finish();
      }
    },
  });
  try {
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    finish();
    throw error;
  }
}
