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

	if (!isAllowedTarget(urlToProxyObj, backendRestrictions, userId)) {
		throw error(400, 'URL not whitelisted');
	}

	const requestHeaders = upstreamRequestHeaders(request, urlToProxyObj);

	const sid = request.headers.get('x-invidious-sid');
	if (sid) {
		if (!/^SID=[^\s;,]+$/.test(sid)) throw error(400, 'Invalid SID');
		requestHeaders.set('cookie', sid);
		requestHeaders.delete('authorization');
	}

	// A SABR POST's body is a small protobuf, read whole; the response is the
	// part that streams (UMP media chunks), and it is passed on as a stream.
	let body: Uint8Array | Blob | undefined;
	if (request.headers.has('__is_base64_encoded')) {
		// The marker is this route's own: the client sent its bytes as base64,
		// because a browser cannot hand a route bytes any other way. The body
		// is sent upstream as those bytes, not as a blob: a blob's type has to
		// cover the content-type it is sent with.
		await sodium.ready;
		// The standard alphabet a browser's `btoa` writes, not the URL-safe one.
		body = Uint8Array.from(
			sodium.from_base64(await request.text(), sodium.base64_variants.ORIGINAL)
		);
	} else if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
		body = await request.blob();
	}

	const { response } = await proxyFetchFollowingRedirects(
		urlToProxyObj,
		request.method,
		body,
		requestHeaders,
		backendRestrictions,
		userId,
		{ signal: AbortSignal.timeout(10000), sid: sid ?? undefined }
	);

	const responseHeaders = proxiedResponseHeaders(response);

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
