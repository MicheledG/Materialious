import { isOwnBackend } from '#lib/shared/index';
import {
	isAllowedTarget,
	proxiedResponseHeaders,
	proxyFetchFollowingRedirects,
	upstreamRequestHeaders
} from '#lib/server/proxyTarget';

import { error } from '@sveltejs/kit';
import { PUBLIC_PROXY_DISABLED, PUBLIC_REQUIRE_BROWSER_COMPANION } from '$app/env/public';
import sodium from 'libsodium-wrappers-sumo';
import { BODY_TYPE_PARAM, bodyTypeOf } from '#lib/proxyUrl';
import { BASE64_MARKER, base64VariantsFor, isAsciiText } from '#lib/server/proxyBody';

/**
 * The bytes an incoming request carries, as they are.
 *
 * A protocol body — a SABR request is a protobuf — must reach the upstream
 * byte for byte, so the body is read as bytes, never as text: `request.text()`
 * decodes the body as UTF-8 and re-encodes it, which replaces every sequence
 * that is not UTF-8 with U+FFFD. googlevideo reads a rewritten request as
 * `sabr.malformed_config`.
 *
 * A caller that can only send text (a page whose fetch cannot take a bytes
 * body, or a client written before this) marks its body `__is_base64_encoded`
 * and sends the bytes base64-encoded; those are decoded here, when the body
 * really is text. A body that arrives as bytes is never decoded, marker or no
 * marker.
 */
async function readProxyBody(request: Request): Promise<Uint8Array | Blob | undefined> {
	if (request.method === 'GET' || request.method === 'HEAD' || !request.body) return undefined;

	const bytes = await readBodyAsBytes(request);
	if (bytes) {
		const marked = request.headers.has(BASE64_MARKER);
		if (marked && isAsciiText(bytes)) {
			return decodeBase64Body(Buffer.from(bytes).toString('latin1'));
		}
		return bytes;
	}

	// A runtime that could not hand the bytes over: the body is still there as
	// a blob, whose type is what the upstream is sent.
	return await request.blob();
}

/**
 * The body's bytes when the runtime can read them without decoding text, or
 * `undefined` when only the text/blob forms are available.
 */
async function readBodyAsBytes(request: Request): Promise<Uint8Array | undefined> {
	try {
		const reader = (
			request.body as ReadableStream<Uint8Array> & {
				getReader(options: { mode: 'byob' }): ReadableStreamBYOBReader;
			}
		).getReader({ mode: 'byob' });
		const chunks: Uint8Array[] = [];
		let size = 0;
		for (;;) {
			const chunk = new Uint8Array(Math.max(64 * 1024, size || 0));
			const { value, done } = await reader.read(chunk);
			if (done) break;
			chunks.push(value);
			size += value.byteLength;
		}
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return bytes;
	} catch {
		return undefined;
	}
}

/**
 * A body that travelled as base64 text, decoded.
 *
 * The alphabet is decided by the text itself: a page writes the standard one
 * (`btoa`, libsodium's `ORIGINAL`) and some a URL-safe one (libsodium's
 * `URLSAFE`), and libsodium decodes only the one it is told. Decoding with the
 * wrong alphabet throws, which the route answers as a failed request: the SABR
 * server is handed nothing and its caller sees `sabr.malformed_config`, for a
 * body that was perfectly good on the page.
 */
async function decodeBase64Body(text: string): Promise<Uint8Array> {
	await sodium.ready;
	for (const variant of base64VariantsFor(text, sodium.base64_variants)) {
		try {
			return Uint8Array.from(sodium.from_base64(text, variant));
		} catch {
			// Not this alphabet's padding; the next variant is tried.
		}
	}
	throw new Error('The proxied body is not base64 text');
}

async function proxyRequest(
	request: Request,
	urlToProxy: string,
	userId: string | undefined = undefined
): Promise<Response> {
	if (PUBLIC_PROXY_DISABLED === 'true' || PUBLIC_REQUIRE_BROWSER_COMPANION === 'true') {
		throw error(404, 'Proxy endpoint disabled');
	}

	const backendRestrictions = isOwnBackend();
	if (!backendRestrictions) {
		throw error(400, 'How did you get here?');
	}

	if (backendRestrictions.requireAuth && !userId) {
		throw error(401, 'Auth required');
	}

	let urlToProxyObj: URL;
	try {
		// SvelteKit already decodes the route parameter. A second decode
		// changes escaped delimiters inside YouTube's signed live URLs.
		urlToProxyObj = new URL(urlToProxy);
	} catch {
		throw error(400, 'Invalid URL');
	}
	// The proxy's own parameter, never part of the upstream's address.
	const bodyType = bodyTypeOf(urlToProxyObj);
	if (bodyType) {
		urlToProxyObj = new URL(urlToProxyObj);
		urlToProxyObj.searchParams.delete(BODY_TYPE_PARAM);
	}

	if (!isAllowedTarget(urlToProxyObj, backendRestrictions, userId)) {
		throw error(400, 'URL not whitelisted');
	}

	const requestHeaders = upstreamRequestHeaders(request, urlToProxyObj);
	// The body's own type is the one its caller set. The hop to this backend
	// may have labelled the body differently — a browser sends a bytes body as
	// an untyped Blob — so the type travels in the proxy's address instead
	// (src/lib/fetchProxy.ts) and is restored here, before the upstream is
	// asked anything.
	if (bodyType) requestHeaders.set('content-type', bodyType);

	const sid = request.headers.get('x-invidious-sid');
	if (sid) {
		if (!/^SID=[^\s;,]+$/.test(sid)) throw error(400, 'Invalid SID');
		requestHeaders.set('cookie', sid);
		requestHeaders.delete('authorization');
	}

	// A SABR POST's body is a small protobuf, read whole; the response is the
	// part that streams (UMP media chunks), and it is passed on as a stream.
	const body = await readProxyBody(request);

	let response: Awaited<ReturnType<typeof proxyFetchFollowingRedirects>>['response'];
	const askedAt = performance.now();
	try {
		({ response } = await proxyFetchFollowingRedirects(
			urlToProxyObj,
			request.method,
			body,
			requestHeaders,
			backendRestrictions,
			userId,
			{ signal: AbortSignal.timeout(10000), sid: sid ?? undefined }
		));
	} catch (err) {
		// The upstream did not answer in time: a gateway timeout, not a fault of ours.
		if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
			throw error(504, 'Upstream did not answer in time');
		}
		throw err;
	}

	const responseHeaders = proxiedResponseHeaders(response);
	// The time to the upstream's headers, readable in the page's Resource Timing: what the
	// upstream took, apart from the backend's own overhead.
	responseHeaders.set('Server-Timing', `upstream;dur=${Math.round(performance.now() - askedAt)}`);

	return new Response(response.body, {
		status: response.status,
		headers: responseHeaders
	});
}

export async function GET({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}
export async function PATCH({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function DELETE({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function PUT({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function POST({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function HEAD({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

// Every answered preflight is answered before this route (hooks.server.ts,
// src/lib/server/corsPolicy.ts): only an origin it admits reaches here, and
// it has already set the headers. A caller that is not admitted gets no
// allowance, which its browser reads as a refusal.
export async function OPTIONS() {
	return new Response(null, { status: 204 });
}
