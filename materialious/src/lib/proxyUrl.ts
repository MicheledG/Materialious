// The client side of the backend proxy: which requests go through it, and as
// what URL.
//
// Every YouTube request a browser page makes goes through the instance's own
// `/api/proxy/` route: YouTube refuses cross-origin requests, and a `file://`
// TV page refuses them even more. A request is sent to a plain address instead
// of the proxied one when it is already on this origin, when it is not HTTP at
// all (an inline manifest), or when a native transport (Android's Node proxy,
// the companion fetch) answers for it.
//
// The encoding is a choice of this pair of functions, not a detail for each
// caller to make: the browser sends the target percent-encoded as one path
// segment (the server decodes it once, see `src/routes/api/proxy/[urlToProxy]`),
// while Android's Node proxy takes the bare URL after its base, exactly as it
// always has. Only `encodeTargetPath` and `proxyTargetOfPath` know which, and
// they are inverses: everything else asks them.
//
// Pure: no stores, no browser globals, so it is unit tested with
// `node --test`.

/** The path a proxied target is requested under, relative to the proxy base. */
export function encodeTargetPath(target: string, android: boolean): string {
	return android ? target : encodeURIComponent(target);
}

/**
 * The target a proxy path stands for, or `undefined` when it is not an
 * absolute http(s) URL. The path is what follows the proxy base: the
 * percent-encoded form above, or, for a client that left it bare, the URL
 * itself starting at its scheme.
 */
export function proxyTargetOfPath(path: string): string | undefined {
	if (/^https?:\/\//i.test(path)) return absoluteHttpUrl(path);

	let decoded: string;
	try {
		decoded = decodeURIComponent(path);
	} catch {
		return undefined;
	}
	return absoluteHttpUrl(decoded);
}

function absoluteHttpUrl(value: string): string | undefined {
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}

export interface ProxyRequestInput {
	/** Where the request would go. */
	target: string;
	/** The proxy's base, ending in a slash (e.g. `https://instance/api/proxy/`). */
	proxyBase: string;
	/** True on a page whose player runs through Android's Node proxy. */
	android: boolean;
	/** True on a page whose requests a companion fetch answers itself. */
	companion: boolean;
	/** The page's own origin, when it has one (`file://` pages have `null`). */
	pageOrigin: string | null;
}

/**
 * The address a request is sent to: `target` itself when the page does not
 * proxy it, else the same request under `proxyBase`.
 */
export function proxiedRequestUrl(input: ProxyRequestInput): string {
	let url: URL;
	try {
		url = new URL(input.target);
	} catch {
		return input.target;
	}

	if (url.protocol !== 'http:' && url.protocol !== 'https:') return input.target;
	if (!input.android && input.companion) return input.target;

	// Same origin is not cross-origin: the session cookie (or an Invidious
	// instance on the backend's own host) answers directly.
	if (!input.android && input.pageOrigin !== null && url.origin === input.pageOrigin) {
		return input.target;
	}

	return `${input.proxyBase}${encodeTargetPath(url.toString(), input.android)}`;
}

/**
 * The media type of the body a proxied request carries, recorded in the proxy's
 * own address.
 *
 * A browser labels a request with the type of its body, and drops the type of a
 * Blob whose part comes from another realm (a library's bundle has its own
 * `Uint8Array`); a bytes body is sent as a Blob, so the caller's type would be
 * lost on the way to the proxy and reach the upstream as
 * `application/octet-stream`. The address carries it instead, where nothing
 * rewrites it, and the proxy restores it before the upstream is asked anything.
 * The parameter is the proxy's own: it is removed from the target it stands for.
 */
export const BODY_TYPE_PARAM = '__bodyType';

/** What a request's body is sent as when it names no type of its own. */
const DEFAULT_BODY_TYPE = 'application/octet-stream';

// A media type as a header carries it, with any parameters left out: it is
// what a body is labelled with, and what the proxy records.
const MEDIA_TYPE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** The media type a request's bytes carry, as the caller set it. */
export function contentTypeOf(headers: Headers): string {
	const value = headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
	return MEDIA_TYPE.test(value) ? value : DEFAULT_BODY_TYPE;
}

/** `url` with the proxied body's own media type, when it has one. */
export function withBodyType(url: string, contentType: string): string {
	const separator = url.includes('?') ? '&' : '?';
	return `${url}${separator}${BODY_TYPE_PARAM}=${encodeURIComponent(contentType)}`;
}

/** The media type recorded in a proxy address, or `undefined`. */
export function bodyTypeOf(url: URL): string | undefined {
	return url.searchParams.get(BODY_TYPE_PARAM) ?? undefined;
}
