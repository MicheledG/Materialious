import { isOwnBackend } from '#lib/shared/index';
import { getSequelize } from '#lib/server/database';
import { runSequelizeMigrations } from '#lib/server/migrations';
import { assetLinksResponse } from '#lib/server/assetLinks';
import { getSessionCookie, resolveSession, setSessionCookie } from '#lib/server/session';

import {
	DATABASE_CONNECTION_URI,
	COOKIE_SECRET,
	RATE_LIMIT_DISABLED,
	PUBLIC_RATE_LIMIT_DISABLED,
	PUBLIC_TIZEN_ORIGIN
} from '$app/env/private';

import { RateLimiter } from 'sveltekit-rate-limiter/server';
import {
	corsAllowHeaders,
	corsAllowOrigin,
	isCorsRoute,
	type CorsOriginInput
} from '#lib/server/corsPolicy';
import sodium from 'libsodium-wrappers-sumo';
import { building } from '$app/env';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { warmPoTokenProcess } from '@materialious/shared/jsdomOffThread';

let captchaKey = '';
let captchaSignature = '';
sodium.ready.then(() => {
	captchaKey = sodium.to_base64(sodium.randombytes_buf(32));
	captchaSignature = sodium.to_base64(sodium.randombytes_buf(32));
});

// The schema sync and migrations run once per process. The first request used to run them
// itself, and every request that arrived meanwhile ran them too (the flag was only set at the
// end), so a request right after a restart waited on all of it. One shared promise, started when
// the server starts, takes that off the first visitor.
let databaseReady: Promise<void> | undefined;

function ensureDatabase(): Promise<void> {
	databaseReady ??= (async () => {
		const began = performance.now();
		const sequelize = getSequelize();
		await sequelize.sequelize.sync();
		await sequelize.sequelize.authenticate();
		await runSequelizeMigrations(sequelize.sequelize);
		console.info(`[Server] database ready in ${Math.round(performance.now() - began)} ms`);
	})().catch((error) => {
		databaseReady = undefined;
		throw error;
	});
	return databaseReady;
}

// An endpoint's module, and what it imports, loads on the first request that reaches it. That
// load is synchronous: the poToken endpoint pulls in jsdom, about half a second here and several
// seconds on a small NAS, during which the server answers nothing, a watch page's history and
// chunk requests included. Loading them all at start moves that off the first visitor.
const endpointModules = import.meta.glob('./routes/api/**/+server.ts');

/** Runs when the server starts, before the first request. */
export async function init() {
	const began = performance.now();
	if (isOwnBackend()?.internalAuth && DATABASE_CONNECTION_URI) {
		try {
			await ensureDatabase();
		} catch (error) {
			// The first request tries again and reports the failure itself.
			console.error('[Server] database setup failed at start', error);
		}
	}
	// jsdom loads in its own process; the first mint finds it ready.
	if (!building) warmPoTokenProcess();
	await Promise.allSettled(Object.values(endpointModules).map((load) => load()));
	console.info(
		`[Server] endpoints loaded in ${Math.round(performance.now() - began)} ms (database included)`
	);
}

// Longest event-loop stall in the last 10 s: tells a slow request that waited on a busy
// server from one that was slow itself.
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();
setInterval(() => loopDelay.reset(), 10_000).unref();
const SLOW_REQUEST_MS = 1500;

/** The proxied host and the first two path segments: no query string, no ids, no hashes. */
function proxiedTargetLabel(event: { params: Record<string, string | undefined> }): string {
	const target = event.params.urlToProxy;
	if (!target) return '';
	try {
		const url = new URL(target);
		return ` -> ${url.host}/${url.pathname.split('/').filter(Boolean).slice(0, 2).join('/')}`;
	} catch {
		return ' -> (unparsable address)';
	}
}

const strictLimiter = new RateLimiter({
	IP: [10, 'm']
});

const moderateLimiter = new RateLimiter({
	IP: [60, 'm']
});

const relaxedLimiter = new RateLimiter({
	IP: [120, 'm']
});

const sensitiveRoutes = new Set([
	'/api/user/delete',
	'/api/user/2fa',
	'/api/user/2fa/verify',
	'/api/user/create',
	'/api/user/login',
	'/api/user/passwordReset',
	// Opens a session for anyone who asks, so it is the strictest of them.
	'/api/user/quickConnect/pair',
	'/api/invidious/login'
]);

// Endpoints that are expensive to serve or reveal whether an account exists.
// The proxy is deliberately absent: video playback sends it many requests per
// second, so a per-IP cap there would break normal viewing.
const moderateRoutes = new Set([
	'/api/captcha',
	'/api/poToken',
	'/api/download',
	'/api/download/formats',
	'/api/user/[userId]/public',
	'/api/user/session',
	// Wrong codes also cost the caller inside the relay; this bounds the rest.
	'/api/user/remote/pair'
]);

function isRelaxedRoute(routeId: string): boolean {
	return (
		routeId === '/api/user/quickConnect' ||
		routeId.startsWith('/api/user/quickConnect/') ||
		routeId === '/api/watchParty/[roomId]'
	);
}

async function rateLimited(event: Parameters<typeof strictLimiter.isLimited>[0]) {
	if (RATE_LIMIT_DISABLED || PUBLIC_RATE_LIMIT_DISABLED) return undefined;

	// Match the resolved route so percent-encoded URLs cannot bypass limits.
	const routeId = event.route.id ?? '';
	const limiter = sensitiveRoutes.has(routeId)
		? strictLimiter
		: moderateRoutes.has(routeId)
			? moderateLimiter
			: isRelaxedRoute(routeId)
				? relaxedLimiter
				: undefined;

	if (!limiter || !(await limiter.isLimited(event))) return undefined;

	return new Response(JSON.stringify({ error: 'Too Many Requests' }), {
		status: 429,
		headers: { 'Content-Type': 'application/json' }
	});
}

export async function handle({ event, resolve }) {
	// Android reads this to let the native app open `/link` addresses (QR codes) itself.
	if (
		event.url.pathname === '/.well-known/assetlinks.json' &&
		(event.request.method === 'GET' || event.request.method === 'HEAD')
	) {
		return assetLinksResponse();
	}

	// Rate limits apply whether or not internal auth is enabled.
	const limitedResponse = await rateLimited(event);
	if (limitedResponse) return limitedResponse;

	// The Samsung TV app runs from `file://` and reaches these two routes
	// cross-origin: answer it, and its preflight, before anything else so a
	// refusal (401 on a locked instance) carries the headers too.
	const cors = corsAllowOrigin({
		pathname: event.url.pathname,
		origin: event.request.headers.get('origin'),
		servedOrigins: (PUBLIC_TIZEN_ORIGIN ?? '').split(',').filter(Boolean)
	} satisfies CorsOriginInput);

	if (cors && event.request.method === 'OPTIONS' && isCorsRoute(event.url.pathname)) {
		return new Response(null, {
			status: 204,
			headers: corsHeaders(cors, event.request.headers.get('access-control-request-headers'))
		});
	}

	const began = performance.now();
	const authenticated = await authenticate(event, resolve);
	const took = performance.now() - began;
	if (took > SLOW_REQUEST_MS) {
		// Route pattern only: the address itself can carry a per-user hash.
		console.warn(
			`[Server] slow ${event.request.method} ${event.route.id ?? 'unmatched'}${proxiedTargetLabel(event)} ${authenticated.status}`,
			`${Math.round(took)} ms, longest event-loop stall in the last 10 s ${Math.round(loopDelay.max / 1e6)} ms`
		);
	}
	return cors ? withCors(authenticated, cors) : authenticated;
}

function corsHeaders(cors: { origin: string; vary: boolean }, requested: string | null): Headers {
	const headers = new Headers({
		'Access-Control-Allow-Origin': cors.origin,
		'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
		'Access-Control-Allow-Headers': corsAllowHeaders(requested),
		'Access-Control-Max-Age': '86400'
	});
	if (cors.vary) headers.set('Vary', 'Origin');
	return headers;
}

/** `response` with the cross-origin headers a TV app needs to read it. */
function withCors(response: Response, cors: { origin: string; vary: boolean }): Response {
	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', cors.origin);
	if (cors.vary) headers.set('Vary', 'Origin');
	// A proxied media response is read a chunk at a time.
	headers.set('Access-Control-Expose-Headers', 'Content-Type, Content-Length, Content-Range');
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

type HandleEvent = Parameters<typeof handle>[0]['event'];
type Resolve = (event: HandleEvent) => Promise<Response>;

async function authenticate(event: HandleEvent, resolve: Resolve): Promise<Response> {
	if (!isOwnBackend()?.internalAuth) {
		return await resolve(event);
	}

	event.locals.captchaKey = captchaKey;
	event.locals.captchaSignature = captchaSignature;

	if (DATABASE_CONNECTION_URI) {
		await ensureDatabase();

		if (!COOKIE_SECRET) {
			throw new Error('Cookie secret must be set');
		}

		if (COOKIE_SECRET.length < 16) {
			throw new Error('COOKIE_SECRET must be at least 16 characters long');
		}

		const cookieToken = getSessionCookie(event.cookies);
		if (cookieToken) {
			const session = await resolveSession(cookieToken);
			if (session) {
				event.locals.userId = session.userId;
				event.locals.sessionId = session.sessionId;
				// Keep the cookie lifetime in step with the sliding server expiry.
				if (session.refreshed) setSessionCookie(cookieToken, event.cookies);
			}
		}

		const authorization = event.request.headers.get('authorization');
		if (!event.locals.userId && authorization?.startsWith('Bearer ')) {
			const session = await resolveSession(authorization.slice(7));
			if (session) {
				event.locals.userId = session.userId;
				event.locals.sessionId = session.sessionId;
			}
		}
	}

	return await resolve(event);
}
