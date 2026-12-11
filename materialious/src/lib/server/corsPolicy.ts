// Which cross-origin callers a backend answers (docs/FORK.md, "Playing through
// the backend proxy").
//
// The web app is served by the same backend, so its requests are same-origin
// and need no allowance. The Samsung TV app (`npm run build:tizen`) is not: it
// runs from `file://`, so every request it makes to the backend leaves its
// origin — which the browser reports as the opaque `null` — and, having no
// cookie jar on that origin, it signs in with `Authorization: Bearer`. It is
// answered for the routes it signs in and plays with — `/api/config`,
// `/api/captcha`, `/api/user/*` (quick connect included), `/api/proxy` and
// `/api/poToken` — and for nothing else. The answer carries no credentials
// flag, so no cookie is ever sent with it: only the bearer token it holds.
//
// A `file://` page is not only this application: any local HTML file can call
// those routes from the same opaque origin, with whatever session it is given.
// That is why the allowance is an origin of `null` or `file://` plus an origin the operator
// configures for a build served over HTTP (`PUBLIC_TIZEN_ORIGIN`), and not
// every origin: no other web page can borrow the session's answer.
//
// Pure: no environment reads, so it is unit tested with `node --test`.

/** The routes a cross-origin client is answered on. */
export const CORS_ROUTE_PREFIXES = [
	'/api/proxy',
	'/api/poToken',
	'/api/plainPlayer',
	'/api/config',
	'/api/captcha',
	'/api/user'
];

/** Headers a cross-origin caller may send — including the session's own. */
export const CORS_ALLOWED_HEADERS = [
	'Authorization',
	'Content-Type',
	'Accept',
	'Accept-Language',
	'Range',
	'If-Range',
	'X-Invidious-SID',
	'X-Requested-With',
	// What the proxy passes on to YouTube (proxyTarget.ts forwardedHeaders).
	'X-Origin',
	'X-User-Agent'
];

/** The header families the proxy passes on to YouTube, beside the names above. */
const CORS_ALLOWED_HEADER_PREFIXES = ['x-goog-', 'x-youtube-'];

/**
 * The `Access-Control-Allow-Headers` answer to a preflight that asked for
 * `requested`: the headers it named that a cross-origin caller may send. YouTube.js
 * and the SABR player add a header or two of their own per call (`X-Goog-Visitor-Id`,
 * `X-Youtube-Client-Name`, …), so a fixed list refuses a call the proxy would pass.
 */
export function corsAllowHeaders(requested: string | null): string {
	if (!requested) return CORS_ALLOWED_HEADERS.join(', ');

	const allowed = new Set(CORS_ALLOWED_HEADERS.map((header) => header.toLowerCase()));
	return requested
		.split(',')
		.map((header) => header.trim())
		.filter(
			(header) =>
				header.length > 0 &&
				(allowed.has(header.toLowerCase()) ||
					CORS_ALLOWED_HEADER_PREFIXES.some((prefix) => header.toLowerCase().startsWith(prefix)))
		)
		.join(', ');
}

export interface CorsOriginInput {
	/** The request's pathname, e.g. `/api/proxy/https%3A%2F%2F…`. */
	pathname: string;
	/** The request's `Origin` header, as the browser sent it. */
	origin: string | null;
	/** The exact origins a served TV build runs on (`PUBLIC_TIZEN_ORIGIN`). */
	servedOrigins: readonly string[];
}

/** `origin` without its trailing slash, the way a browser sends it. */
export function normalizeOrigin(origin: string): string {
	const trimmed = origin.trim();
	return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

/**
 * The `Access-Control-Allow-Origin` value to answer with, or `undefined` when
 * this caller is not answered cross-origin. `null` stands for a `file://`
 * page; `vary` says whether the answer depends on the request's `Origin`.
 */
export function corsAllowOrigin(
	input: CorsOriginInput
): { origin: string; vary: boolean } | undefined {
	if (!input.origin) return undefined;
	if (!isCorsRoute(input.pathname)) return undefined;

	if (input.origin === 'null') return { origin: 'null', vary: false };
	// A TV web engine that lets a packaged page read its own files (Chromium 69
	// on Tizen) reports the page's origin as `file://`, not the opaque `null`.
	if (input.origin === 'file://') return { origin: 'file://', vary: true };

	const served = input.servedOrigins.map(normalizeOrigin).filter((origin) => origin.length > 0);
	if (served.includes(normalizeOrigin(input.origin))) {
		return { origin: normalizeOrigin(input.origin), vary: true };
	}

	return undefined;
}

/** Whether the route at `pathname` is one a cross-origin client is answered on. */
export function isCorsRoute(pathname: string): boolean {
	return CORS_ROUTE_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(prefix + '/')
	);
}
