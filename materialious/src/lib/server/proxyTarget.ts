import { isOwnBackend } from '#lib/shared/index';
import {
	configuredInstanceHosts,
	upstreamFetch,
	type UpstreamResponse
} from '#lib/server/upstream';

import { WHITELIST_BASE_DOMAIN } from '$app/env/private';

import { error } from '@sveltejs/kit';
import { parse as tldParse } from 'tldts';
import { USER_AGENT } from 'bgutils-js/utils';

// Exact hosts for YouTube and Google APIs. Both domains have many other
// subdomains (some serving user-controlled content), so they are not allowed
// wholesale.
const builtInHosts: string[] = [
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'consent.youtube.com',
	'suggestqueries-clients6.youtube.com',
	'youtubei.googleapis.com',
	'jnn-pa.googleapis.com',
	// The BotGuard challenge and its integrity-token exchange (bgutils-js,
	// shared/src/poToken.ts): a page that mints its own token fetches these
	// through the proxy, since the browser cannot reach Google cross-origin.
	'www.google.com'
];

// Base domains whose every subdomain is allowed. Video and image CDN hosts
// are numerous and change constantly, so they cannot be listed one by one.
const builtInBaseDomains: string[] = [
	'ytimg.com',
	'googlevideo.com',
	'returnyoutubedislikeapi.com',
	'ajay.app'
];

// Operator-configured domains may use any port.
const operatorBaseDomains: string[] = [];

if (WHITELIST_BASE_DOMAIN) {
	for (const baseDomain of WHITELIST_BASE_DOMAIN.split(',')) {
		if (baseDomain) operatorBaseDomains.push(baseDomain);
	}
}

export const MAX_REDIRECTS = 5;

export type ProxyRestrictions = NonNullable<ReturnType<typeof isOwnBackend>>;

// Only these request headers reach an upstream on behalf of a user.
// Anything else — notably the client IP headers a reverse proxy adds
// (X-Real-IP, Forwarded, CF-Connecting-IP, X-Forwarded-*) — is dropped so
// users' addresses are not passed on to Google or other upstreams.
const FORWARDED_HEADERS = new Set([
	'accept',
	'accept-language',
	'authorization',
	// Carried up to `upstreamRequestHeaders`, which keeps only a YouTube
	// session's own cookies and only towards Google (a SABR request from a
	// signed-in user is refused without them); no other site ever sees one.
	'cookie',
	'content-type',
	'range',
	'if-range',
	'if-none-match',
	'if-modified-since',
	'x-origin',
	'x-user-agent'
]);
const FORWARDED_HEADER_PREFIXES = ['x-goog-', 'x-youtube-'];

/**
 * The headers of the incoming request that may go to the upstream: headers
 * a media request needs (Range, If-Range, conditional GET) and the YouTube
 * API headers, nothing that identifies the caller.
 */
export function forwardedHeaders(incoming: Headers): Headers {
	const headers = new Headers();
	incoming.forEach((value, name) => {
		const key = name.toLowerCase();
		if (
			FORWARDED_HEADERS.has(key) ||
			FORWARDED_HEADER_PREFIXES.some((prefix) => key.startsWith(prefix))
		) {
			headers.set(key, value);
		}
	});
	return headers;
}

export function isAllowedTarget(
	url: URL,
	restrictions: ProxyRestrictions,
	userId: string | undefined
): boolean {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

	if (configuredInstanceHosts.includes(url.host)) return true;

	// Built-in hosts are only reachable on their scheme's default port, so the
	// proxy can't be pointed at arbitrary services on those hosts.
	if (url.port === '' && builtInHosts.includes(url.hostname)) return true;

	const baseDomain = tldParse(url.hostname).domain;
	if (baseDomain) {
		if (operatorBaseDomains.includes(baseDomain)) return true;
		if (builtInBaseDomains.includes(baseDomain) && url.port === '') return true;
	}

	// allowAnyProxy allows a instance owner to bypass the whitelist.
	// BUT is extremely strict.
	// AND I still don't recommend this.
	return (
		restrictions.allowAnyProxy &&
		restrictions.requireAuth &&
		!restrictions.registrationAllowed &&
		!!userId
	);
}

export type ProxyFetchResult = {
	response: UpstreamResponse;
	/** The URL that answered, after any redirects followed by hand. */
	target: URL;
};

/**
 * Fetches `initialTarget` with the caller's headers, following redirects
 * itself so every hop is checked against the allow-list; letting fetch follow
 * them would allow an open redirect on an allowed domain to reach internal
 * services.
 *
 * `signal` bounds the request, or only the wait for the response headers
 * when it is an abort after a timeout — see the proxy routes.
 */
export async function proxyFetchFollowingRedirects(
	initialTarget: URL,
	method: string,
	body: any,
	requestHeaders: Headers,
	restrictions: ProxyRestrictions,
	userId: string | undefined,
	options: { signal?: AbortSignal; sid?: string } = {}
): Promise<ProxyFetchResult> {
	const fetchHop = async (
		target: URL,
		hopMethod: string,
		requestBody: any
	): Promise<UpstreamResponse> => {
		// The bytes the client sent are sent as they are: handed on as a body
		// of another kind (a route's blob), undici would send them with that
		// kind's own type, which does not cover a JSON or protobuf body.
		if (requestBody instanceof Uint8Array) requestBody = new Uint8Array(requestBody);
		try {
			return await upstreamFetch(target, {
				redirect: 'manual',
				headers: requestHeaders,
				method: hopMethod,
				body: requestBody,
				signal: options.signal,
				...(requestBody ? { duplex: 'half' } : {})
			} as RequestInit);
		} catch (err) {
			// Details stay in the server log: echoing connection errors back
			// would let callers probe which hosts and ports are reachable.
			const cause = (err as any)?.cause;
			const detail = cause?.code
				? `${(err as any).toString()} (${cause.code}: ${cause.message})`
				: (err as any).toString();
			console.warn(`Proxy request to ${target.host} failed: ${detail}`);
			// No answer within the route's limit is the upstream's silence, not a fault of ours.
			const name = (err as Error)?.name;
			if (name === 'TimeoutError' || name === 'AbortError') {
				throw error(504, 'Upstream did not answer in time');
			}
			throw error(500, 'Upstream request failed');
		}
	};

	let target = initialTarget;
	let response = await fetchHop(target, method, body);

	for (let redirects = 0; ; redirects++) {
		const location = response.headers.get('location');
		if (response.status < 300 || response.status >= 400 || response.status === 304 || !location) {
			break;
		}

		await response.body?.cancel();

		if (options.sid) throw error(502, 'Unexpected authenticated redirect');
		if (redirects >= MAX_REDIRECTS) throw error(502, 'Too many redirects');

		let next: URL;
		try {
			next = new URL(location, target);
		} catch {
			throw error(502, 'Invalid redirect');
		}

		if (!isAllowedTarget(next, restrictions, userId)) {
			throw error(400, 'Redirect target not whitelisted');
		}

		// Same method rewriting browsers apply when following redirects.
		if (
			response.status === 303 ||
			((response.status === 301 || response.status === 302) && method === 'POST')
		) {
			method = method === 'HEAD' ? 'HEAD' : 'GET';
			body = undefined;
			requestHeaders.delete('content-type');
		}

		// Credentials must not follow a redirect to a different origin.
		if (next.origin !== target.origin) {
			requestHeaders.delete('authorization');
		}

		requestHeaders.set('host', next.host);
		requestHeaders.set('origin', next.origin);
		target = next;
		response = await fetchHop(target, method, body);
	}

	return { response, target };
}

/**
 * The headers a proxied response is served with: upstream headers minus
 * anything that would let the upstream set cookies or describe an encoding
 * this server no longer applies, plus the sandbox that keeps whitelisted
 * hosts serving user-uploaded HTML from running script on this origin.
 */
export function proxiedResponseHeaders(response: UpstreamResponse): Headers {
	const responseHeaders = new Headers(response.headers);
	responseHeaders.delete('content-encoding');
	responseHeaders.delete('content-length');
	responseHeaders.delete('set-cookie');

	// Upstream content is served from this origin. Without these headers, a
	// whitelisted host that serves user-uploaded files (storage.googleapis.com)
	// could deliver HTML that runs script with access to the user's session and
	// stored encryption keys. Neither header affects fetch(), <video> or <img>.
	responseHeaders.set('Content-Security-Policy', "default-src 'none'; sandbox");
	responseHeaders.set('X-Content-Type-Options', 'nosniff');

	return responseHeaders;
}

/** YouTube's BotGuard endpoints (`Create`, `GenerateIT`). */
function isBotGuardTarget(target: URL): boolean {
	return target.hostname === 'www.youtube.com' && target.pathname.startsWith('/api/jnn/');
}

/** Headers every proxied upstream request carries. */
export function upstreamRequestHeaders(request: Request, target: URL): Headers {
	const requestHeaders = forwardedHeaders(request.headers);
	requestHeaders.set('origin', target.origin);
	// BotGuard issues a challenge for the page that asked for it: a page that
	// mints in its own VM is asked for under its own user agent and origin. A
	// challenge asked for under another origin than the integrity token is
	// then requested from is answered with a null integrity token.
	const guard = isBotGuardTarget(target);
	requestHeaders.set('user-agent', (guard && request.headers.get('user-agent')) || USER_AGENT);
	if (guard) {
		const pageOrigin = request.headers.get('origin');
		if (pageOrigin && pageOrigin !== 'null') requestHeaders.set('origin', pageOrigin);
		else requestHeaders.delete('origin');
	}

	// Google is the only upstream ever given a cookie of the page's, and only
	// the cookies of a YouTube session: the page also holds this instance's
	// cookie, which is none of YouTube's business (and a player response made
	// as if another account were playing would not be the one playable here).
	const held = requestHeaders.get('cookie');
	if (held) {
		if (!YOUTUBE_ORIGIN.test(target.origin)) {
			requestHeaders.delete('cookie');
		} else {
			const kept = held
				.split(';')
				.map((part) => part.trim())
				.filter((part) => YOUTUBE_COOKIE.test(part.split('=')[0] ?? ''));
			if (kept.length) requestHeaders.set('cookie', kept.join('; '));
			else requestHeaders.delete('cookie');
		}
	}

	// The `Authorization` of a TV or phone page is this instance's session token:
	// Google is never given it (it answers `401`, and would hold a live session).
	if (YOUTUBE_ORIGIN.test(target.origin)) requestHeaders.delete('authorization');

	// A page cannot answer YouTube's consent interstitial (it is cross-origin
	// from the page). The instance's own requests carry the answer instead, so
	// the player response comes back as a player response. It is added only
	// when the caller sent no session of its own: a signed-in user's cookies
	// already carry their consent state, and a SOCS in front of them would
	// override what the user themselves answered.
	if (target.hostname.endsWith('youtube.com') && !requestHeaders.has('cookie')) {
		requestHeaders.set('cookie', youtubeConsentCookies());
	}
	return requestHeaders;
}

/** Google's own origins: the ones a cookie of the page's is ever carried to. */
const YOUTUBE_ORIGIN =
	/^https:\/\/(?:[\w-]+\.)*(?:youtube\.com|googlevideo\.com|googleapis\.com|google\.com)$/;

/**
 * The cookies a YouTube session is made of, consent included: the page's GAIA
 * cookies and consent answer under their `__Secure-` names, and the
 * `__Host-` ones. Nothing else of the page's cookies is sent (an instance's
 * session is not YouTube's business), and nothing YouTube sets is ever
 * written back to the browser (proxiedResponseHeaders drops `set-cookie`).
 */
const YOUTUBE_COOKIE =
	/^(?:(?:__Secure-(?:3P)?|__Host-)?(?:SID|HSID|SSID|APISID|SAPISID|SIDCC|SOCS|CONSENT|YEC|VISITOR_INFO1_LIVE|PREF)|__Secure-(?:1P|3P)(?:SID|APISID|SIDTS))/;

/** YouTube's consent answer: the visitor has accepted all. */
export function youtubeConsentCookies(): string {
	return 'SOCS=CAI; CONSENT=YES+cb';
}
