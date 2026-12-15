// The transport a YouTube.js session makes its requests with (docs/FORK.md,
// "Playing through the backend proxy").
//
// YouTube answers a browser page's cross-origin requests with a refusal, and a
// `file://` page's requests at all: no page reaches YouTube itself. So the
// session is given a client of its own whose one job is that transport: every
// request is sent to this backend's proxy, which carries it to YouTube and
// streams the answer back. The request itself — its address, its headers, its
// body with the client context YouTube.js writes into it, and its cookies —
// is YouTube.js's, built as its own client builds it; only where it is sent
// changes.
import { fetchViaProxy } from '#lib/fetchProxy';

// YouTube.js's Constants.URLS.API.PRODUCTION_1, spelled out so this file does not pull the library in.
const API_BASE = 'https://www.youtube.com/youtubei/v1/';

/** The request YouTube.js meant to make from `input` and `init`. */
export interface BuiltRequest {
	url: string;
	method: string;
	headers: Headers;
	body?: BodyInit;
}

/**
 * The request YouTube.js meant to make: its endpoint resolved against the
 * API's base (an absolute address stays itself), and the caller's headers and
 * body as it set them.
 */
export function youTubeJsRequest(
	input: string | URL | Request,
	init: RequestInit = {}
): BuiltRequest {
	const baseURL = (init as { baseURL?: string }).baseURL ?? API_BASE;
	const source = input instanceof Request ? input : undefined;

	let url: URL;
	if (source) url = new URL(source.url);
	else if (input instanceof URL) url = input;
	else {
		// An endpoint YouTube.js already resolved is an address itself; only a
		// relative one is resolved against the API's base.
		const endpoint = String(input);
		url = /^[a-z][a-z0-9+.-]*:\/\//i.test(endpoint)
			? new URL(endpoint)
			: new URL(
					`${baseURL}${baseURL.endsWith('/') || endpoint.startsWith('/') ? '' : '/'}${endpoint}`
				);
	}

	const headers = new Headers((init.headers ?? source?.headers) as HeadersInit | undefined);
	const body = init.body ?? source?.body ?? undefined;

	return {
		url: url.toString(),
		method: init.method ?? source?.method ?? 'GET',
		headers,
		body: body instanceof ReadableStream ? undefined : (body as BodyInit | undefined)
	};
}

/**
 * The `fetch` a YouTube.js session is given: each request it builds goes to
 * the instance's proxy, with the same method, headers and bytes.
 */
export async function youTubeJsProxyFetch(
	input: string | URL | Request,
	init?: RequestInit
): Promise<Response> {
	const request = youTubeJsRequest(input, init);

	let body = request.body;
	if (body instanceof ReadableStream) {
		body = new Uint8Array(await new Response(body).arrayBuffer());
	}

	return fetchViaProxy(request.url, {
		method: request.method,
		headers: request.headers,
		body,
		redirect: init?.redirect ?? 'follow',
		credentials: init?.credentials,
		signal: init?.signal ?? undefined
	} as RequestInit);
}
