// Every request the app makes that leaves its own origin.
//
// On Android a Node runtime in the app answers it, in the browser the
// instance's own `/api/proxy/` route does (`proxiedRequestUrl` in
// src/lib/proxyUrl.ts holds which address a request becomes). Signing in, the
// app's own backend calls, the proxy itself and the PoToken route are not
// proxied: they are already this origin's. A `file://` page — the Samsung TV
// app — has no origin of its own, so everything it fetches goes through the
// backend, cross-origin, with the session in an `Authorization` header.
import { getPublicEnv } from '#lib/env';
import { Capacitor } from '@capacitor/core';
import { Nodejs } from '@capawesome/capacitor-nodejs';
import { timeout } from '#lib/utils';
import { getMaterialiousAuthHeaders, getMaterialiousBackendUrl, isFileOrigin } from '#lib/backend';
import { getNativeProxyToken, TOKEN_HEADER } from './nativeProxyAuth';
import { proxiedRequestUrl, type ProxyRequestInput } from './proxyUrl';
import { contentTypeOf, sameRealmBytes, withBodyType } from './proxyBody';
import { recordProxiedBody } from './player/proxiedFetch';
import { readRequestBody } from './player/proxiedBody';

export const originalFetch = window.fetch;

/** The proxy on a page with an origin (the web app, Electron). */
const ownProxyUrl = `${location.origin}/api/proxy/`;

/** Android's Node proxy, in the app. */
const androidProxyUrl = 'http://localhost:3000/';

export const corsProxyUrl = Capacitor.getPlatform() === 'android' ? androidProxyUrl : ownProxyUrl;

let mobileNodeLoaded = false;

export interface ProxyRoute {
	android: boolean;
	proxyBase: string;
	companion: boolean;
	pageOrigin: string | null;
}

/**
 * Where this page sends the requests it proxies. A `file://` page (the TV
 * app) has no proxy of its own: it borrows the configured backend's, whose
 * address its settings hold.
 */
export function proxyRoute(): ProxyRoute {
	const platform = Capacitor.getPlatform();
	const pageOrigin = isFileOrigin() ? null : location.origin;
	return {
		android: platform === 'android',
		proxyBase: pageOrigin === null ? `${getMaterialiousBackendUrl()}/api/proxy/` : corsProxyUrl,
		companion: typeof window !== 'undefined' && !!window.materialiousCompanionFetch,
		pageOrigin
	};
}

/**
 * A request that is being proxied sends its body as it is: the marker that
 * asks a proxy to decode base64 belongs to the request that was already
 * proxied, and must not be passed on to the next one.
 */
function stripTransportHeaders(headers: Headers): void {
	headers.delete('__is_base64_encoded');
}

/** The address `target` is fetched from on this page. */
export function proxiedTargetUrl(target: string, route: ProxyRoute = proxyRoute()): string {
	return proxiedRequestUrl({ target, ...route } satisfies ProxyRequestInput);
}

/** The app's own routes: they are answered by this origin, never proxied. */
const OWN_API_PATH = /^\/api\/(?:proxy\/|poToken|plainPlayer|user\/|invidious\/|config|download|captcha)/;

/** Whether a request is to the backend itself, whatever origin the page has. */
export function isOwnRequestUrl(target: string, route: ProxyRoute = proxyRoute()): boolean {
	if (target.startsWith('/')) return true;
	if (route.pageOrigin === null) {
		// A `file://` page: every address is `file://`, so a backend route is
		// one under `/api/`.
		try {
			return OWN_API_PATH.test(new URL(target).pathname);
		} catch {
			return false;
		}
	}
	try {
		return new URL(target).origin === route.pageOrigin;
	} catch {
		return false;
	}
}

const fetchThrough = async (
	requestInput: string | URL | Request,
	requestOptions: RequestInit | undefined,
	route: ProxyRoute,
	session: boolean
): Promise<Response> => {
	const target = requestInput instanceof Request ? requestInput.url : requestInput.toString();
	// The backend's own routes are asked directly: they carry their own session
	// and are not something to be proxied through the backend a second time.
	if (route.pageOrigin === null && isOwnRequestUrl(target, route)) {
		return originalFetch(requestInput, requestOptions);
	}
	const proxiedUrl = proxiedTargetUrl(target, route);

	// An exact copy: a library's own options object is its own type, not a
	// plain one (YouTube.js writes its requests with accessors on a
	// prototype), and a spread would drop whatever it holds there.
	const requested = requestOptions ?? {};
	const init: RequestInit = { ...requested, headers: undefined };
	for (const name of [
		'body',
		'method',
		'cache',
		'credentials',
		'redirect',
		'referrer',
		'referrerPolicy',
		'integrity',
		'keepalive',
		'mode',
		'signal'
	] as const) {
		if (requested[name] !== undefined) (init as Record<string, unknown>)[name] = requested[name];
	}

	const headers = new Headers(
		requestInput instanceof Request ? requestInput.headers : requestOptions?.headers
	);
	stripTransportHeaders(headers);
	if (route.android) headers.set(TOKEN_HEADER, await getNativeProxyToken());
	// A `file://` page holds no cookie for the backend: it signs in with the
	// bearer token, as the phone does for its own transport.
	if (session) {
		for (const [name, value] of Object.entries(getMaterialiousAuthHeaders()))
			headers.set(name, value);
	}

	// A target this page does not proxy keeps its request exactly as it was.
	if (proxiedUrl === target) return originalFetch(requestInput, requestOptions);

	if (requestInput instanceof Request) {
		return originalFetch(
			new Request(proxiedUrl, {
				method: requestInput.method,
				headers,
				body: requestInput.body,
				mode: requestInput.mode,
				credentials: session ? 'omit' : requestInput.credentials,
				cache: requestInput.cache,
				redirect: requestInput.redirect,
				referrer: requestInput.referrer,
				integrity: requestInput.integrity,
				keepalive: requestInput.keepalive,
				signal: requestInput.signal,
				...(requestInput.body ? { duplex: 'half' } : {})
			} as RequestInit)
		);
	}

	init.headers = headers;
	// A page with no cookie of the backend's own (the TV app) asks for no
	// credentials: a library that says `include` would need the backend to
	// answer with `Access-Control-Allow-Credentials`, which it does not, and the
	// session is the bearer token above in any case.
	if (session) init.credentials = 'omit';
	// The type the caller gave its body, read before anything below rewrites
	// the headers, then recorded in the proxy's own address: a browser gives a
	// body sent as a Blob no usable type of its own (see `proxyBody.ts`).
	const bodyType = contentTypeOf(headers);
	const body = await readRequestBody(init.body as BodyInit | null | undefined);
	let address = proxiedUrl;
	if (body) {
		if (route.proxyBase === ownProxyUrl) {
			// A protocol body (a SABR request is a protobuf) is sent as the
			// bytes it is, and the route hands them to the upstream unchanged.
			// Text is not an option: a string body is UTF-8 encoded on the
			// wire, which rewrites every byte above 0x7f, and the SABR server
			// answers a rewritten request with `sabr.malformed_config`.
			init.body = new Blob([sameRealmBytes(body)]) as BodyInit;
		} else {
			// A native transport (Android's Node proxy) takes the bytes as they
			// are, and the caller's type with them.
			init.body = body as BodyInit;
		}
		address = withBodyType(proxiedUrl, bodyType);
	}
	if (!headers.has('content-type')) {
		// A body always has a type; one the caller left unnamed is bytes.
		if (body && !route.android) headers.set('content-type', 'application/octet-stream');
	}
	return originalFetch(address, init);
};

export const fetchProxied = async (
	requestInput: string | URL | Request,
	requestOptions?: RequestInit
): Promise<Response> => {
	const route = proxyRoute();

	if (!mobileNodeLoaded && route.android) {
		let mobileNodeResp: Response | undefined;
		let nodeReady = false;

		while (!nodeReady || !mobileNodeResp?.ok) {
			if (!nodeReady) ({ ready: nodeReady } = await Nodejs.isReady());
			try {
				if (!mobileNodeResp?.ok) {
					mobileNodeResp = await originalFetch(corsProxyUrl + 'check-nodejs');
				}
			} catch {
				// Continue regardless of error
			}
			await timeout(100);
		}

		mobileNodeLoaded = true;
	}

	// A page with no origin holds no cookie: what it asks the proxy for carries
	// its session as a bearer token.
	return fetchThrough(
		requestInput,
		requestOptions,
		route,
		route.pageOrigin === null && !route.android
	);
};

if (proxyEnabledForPage()) {
	window.fetch = fetchProxied;
}

/** Whether this page routes other origins' requests through `fetchProxied`. */
export function proxyEnabledForPage(): boolean {
	if (getPublicEnv('PROXY_DISABLED') === 'true') return false;
	if (typeof window !== 'undefined' && window.materialiousCompanionFetch) return true;
	return Capacitor.getPlatform() !== 'electron';
}

/**
 * Sends a request a player makes itself (a library's own `fetch`, which the
 * page's `window.fetch` never sees) through the same route, keeping its
 * method, headers and body — a SABR POST's protobuf body most of all.
 */
export async function fetchViaProxy(
	requestInput: string | URL | Request,
	requestOptions?: RequestInit
): Promise<Response> {
	const route = proxyRoute();
	if (route.companion && window.materialiousCompanionFetch) {
		return window.materialiousCompanionFetch(requestInput, requestOptions);
	}
	const session = route.pageOrigin === null && !route.android;
	const response = await fetchThrough(requestInput, requestOptions, route, session);
	// A response served by the proxy is handed on with every chunk kept, so a
	// reader of it sees the bytes the proxy sent, not the last buffer.
	return response.ok ? recordProxiedBody(response) : response;
}
