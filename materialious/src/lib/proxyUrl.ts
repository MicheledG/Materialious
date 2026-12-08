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
