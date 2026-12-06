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

const ALLOWED_HEADERS = [
	'Origin',
	'X-Requested-With',
	'Content-Type',
	'Accept',
	'Authorization',
	'X-Invidious-SID',
	'x-goog-visitor-id',
	'x-goog-api-key',
	'x-origin',
	'x-youtube-client-version',
	'x-youtube-client-name',
	'x-goog-api-format-version',
	'x-goog-authuser',
	'x-user-agent',
	'Accept-Language',
	'X-Goog-FieldMask',
	'Range',
	'Referer',
	'Cookie'
].join(', ');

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

	let body: any = request.body;
	if (body) {
		if (request.headers.has('__is_base64_encoded')) {
			await sodium.ready;
			body = Uint8Array.from(sodium.from_base64(await request.text()));
		} else if (request.method !== 'GET' && request.method !== 'HEAD') {
			body = await request.blob();
		}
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

export async function OPTIONS({ request }) {
	return new Response('', {
		status: 200,
		headers: new Headers({
			'Access-Control-Allow-Origin': request.headers.get('origin') || '',
			'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
			'Access-Control-Allow-Headers': ALLOWED_HEADERS,
			'Access-Control-Max-Age': '86400',
			'Access-Control-Allow-Credentials': 'true'
		})
	});
}
