// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// The general proxy's helpers were moved out of the route into
// `proxyTarget.ts` for the cast media route to share. These tests pin what the
// route did before the move, read from the route as it stood on `main` (before
// `baf2abe8`): the forwarded headers, the headers the route sets itself, and
// the response sanitising. The module imports SvelteKit-only pieces for the
// allow-list, so the loader below stubs them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { registerHooks } from 'node:module';

// The allow-list reads SvelteKit env and the app's own stores; this test only
// covers the pure helpers beside it, so those imports are answered with
// stubs. `node --test` shares one process for the file, hence the hooks here.
const stubsURL = new URL('./proxy-stubs.mjs', import.meta.url).href;
registerHooks({
	resolve(specifier, context, next) {
		if (
			specifier === '#lib/shared/index' ||
			specifier === '$app/env/private' ||
			specifier === '$app/env/public' ||
			specifier === '#lib/server/upstream' ||
			specifier === '@sveltejs/kit' ||
			specifier === 'bgutils-js/utils'
		) {
			return { url: stubsURL, shortCircuit: true };
		}
		return next(specifier, context);
	}
});

const { forwardedHeaders, proxiedResponseHeaders, upstreamRequestHeaders } =
	await import('../src/lib/server/proxyTarget.ts');

test('only the allow-listed request headers are forwarded', () => {
	const incoming = new Headers({
		Range: 'bytes=0-9',
		'If-None-Match': 'W/"abc"',
		'x-goog-visitor-id': 'visitor',
		'x-youtube-client-name': '1',
		Cookie: 'secret',
		Authorization: 'Bearer t',
		'X-Forwarded-For': '203.0.113.9',
		'X-Real-IP': '203.0.113.9',
		'CF-Connecting-IP': '203.0.113.9',
		Accept: '*/*'
	});
	const forwarded = forwardedHeaders(incoming);

	assert.deepEqual([...forwarded.keys()].sort(), [
		'accept',
		'authorization',
		'cookie',
		'if-none-match',
		'range',
		'x-goog-visitor-id',
		'x-youtube-client-name'
	]);
	assert.equal(forwarded.get('accept'), '*/*');
	assert.equal(forwarded.get('range'), 'bytes=0-9');
});

test('the request headers keep the YouTube API set and nothing that identifies the caller', () => {
	const request = new Request('http://invidious.example.org/latest_version?id=x', {
		headers: {
			range: 'bytes=0-9',
			'x-goog-visitor-id': 'visitor',
			'x-forwarded-for': '203.0.113.9'
		}
	});
	const target = new URL('http://invidious.example.org/latest_version?id=x');
	const headers = upstreamRequestHeaders(request, target);

	assert.equal(headers.get('range'), 'bytes=0-9');
	assert.equal(headers.get('x-goog-visitor-id'), 'visitor');
	assert.equal(headers.get('origin'), 'http://invidious.example.org');
	// The proxy has always set its own agent; it is not the caller's.
	assert.ok((headers.get('user-agent') ?? '').length > 0);
	assert.equal(headers.get('x-forwarded-for'), null);
});

test("the instance's session token is never sent to Google", () => {
	const request = new Request('https://x.example.org/', {
		headers: { authorization: 'Bearer session-token', range: 'bytes=0-9' }
	});

	for (const target of [
		'https://www.youtube.com/youtubei/v1/browse',
		'https://rr1---sn-x.googlevideo.com/videoplayback'
	]) {
		assert.equal(upstreamRequestHeaders(request, new URL(target)).get('authorization'), null);
	}
	// An Invidious instance still receives the token its own API asked for.
	assert.equal(
		upstreamRequestHeaders(request, new URL('https://inv.example.org/api/v1/auth')).get(
			'authorization'
		),
		'Bearer session-token'
	);
});

test('the response loses cookies, encoding and the upstream length, and gains the sandbox', () => {
	const headers = proxiedResponseHeaders({
		status: 200,
		ok: true,
		headers: new Headers({
			'content-type': 'video/mp4',
			'content-encoding': 'br',
			'content-length': '123',
			'set-cookie': 'a=b',
			'cache-control': 'public, max-age=60'
		}),
		body: null
	} as never);

	assert.equal(headers.get('set-cookie'), null);
	assert.equal(headers.get('content-encoding'), null);
	assert.equal(headers.get('content-length'), null);
	assert.equal(headers.get('content-type'), 'video/mp4');
	assert.equal(headers.get('cache-control'), 'public, max-age=60');
	assert.equal(headers.get('content-security-policy'), "default-src 'none'; sandbox");
	assert.equal(headers.get('x-content-type-options'), 'nosniff');
});

test('a signed-in caller keeps its own consent state on YouTube', () => {
	// The session's cookie already says how the user answered the consent
	// interstitial; the instance's answer must not go in front of it.
	const withSession = new Request('https://www.youtube.com/youtubei/v1/player', {
		method: 'POST',
		headers: { 'x-invidious-sid': 'SID=secret' }
	});
	const headers = upstreamRequestHeaders(
		withSession,
		new URL('https://www.youtube.com/youtubei/v1/player')
	);
	headers.set('cookie', 'SID=secret');
	assert.equal(headers.get('cookie'), 'SID=secret');

	const anonymous = new Request('https://www.youtube.com/youtubei/v1/player', { method: 'POST' });
	assert.equal(
		upstreamRequestHeaders(anonymous, new URL('https://www.youtube.com/youtubei/v1/player')).get(
			'cookie'
		),
		'SOCS=CAI; CONSENT=YES+cb'
	);
});

test('the page cookie reaches YouTube alone, and no other upstream', () => {
	const request = new Request('https://rr2---sn-x.googlevideo.com/videoplayback?sabr=1', {
		method: 'POST',
		// `Request` refuses a `SID` cookie header (it is a forbidden header
		// name) and drops it silently, so the session's is spelled as a
		// console-sealed one, which travels as any other.
		headers: { cookie: '__Secure-1PSID=secret; SAPISID=secret2' }
	});
	const youtube = upstreamRequestHeaders(
		request,
		new URL('https://www.youtube.com/youtubei/v1/player')
	);
	assert.equal(youtube.get('cookie'), '__Secure-1PSID=secret; SAPISID=secret2');

	const referral = upstreamRequestHeaders(
		request,
		new URL('https://youtubei.googleapis.com/youtubei/v1/player')
	);
	assert.equal(referral.get('cookie'), '__Secure-1PSID=secret; SAPISID=secret2');

	const foreign = upstreamRequestHeaders(
		request,
		new URL('http://invidious.example.org/latest_version')
	);
	assert.equal(foreign.get('cookie'), null);
});

test('the instance cookie the page also holds never reaches YouTube', () => {
	const request = new Request('https://www.youtube.com/youtubei/v1/player', {
		method: 'POST',
		headers: {
			cookie: '__Secure-1PSID=yt; __Secure-3PSIDTS=ts; __Host-materialious=session; PREF=hl=en'
		}
	});
	const headers = upstreamRequestHeaders(
		request,
		new URL('https://www.youtube.com/youtubei/v1/player')
	);
	assert.equal(headers.get('cookie'), '__Secure-1PSID=yt; __Secure-3PSIDTS=ts; PREF=hl=en');

	const onlyOurs = new Request('https://www.youtube.com/youtubei/v1/player', {
		method: 'POST',
		headers: { cookie: '__Host-materialious=session' }
	});
	assert.equal(
		upstreamRequestHeaders(onlyOurs, new URL('https://www.youtube.com/youtubei/v1/player')).get(
			'cookie'
		),
		'SOCS=CAI; CONSENT=YES+cb'
	);
});

test("BotGuard's calls carry the page's own user agent and origin, every other call the proxy's", () => {
	const request = new Request('https://x.example.org/', {
		headers: {
			'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0',
			origin: 'https://yt.example.org'
		}
	});
	const guard = upstreamRequestHeaders(
		request,
		new URL('https://www.youtube.com/api/jnn/v1/GenerateIT')
	);
	assert.equal(guard.get('user-agent'), 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0');
	assert.equal(guard.get('origin'), 'https://yt.example.org');

	for (const target of [
		'https://www.youtube.com/youtubei/v1/player',
		'https://rr1---sn-x.googlevideo.com/videoplayback',
		'https://www.youtube.com.example.org/api/jnn/v1/GenerateIT'
	]) {
		const url = new URL(target);
		const headers = upstreamRequestHeaders(request, url);
		assert.notEqual(headers.get('user-agent'), 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0');
		assert.ok((headers.get('user-agent') ?? '').length > 0);
		assert.equal(headers.get('origin'), url.origin);
	}

	// A page that sends none gets the proxy's agent and no origin on BotGuard's.
	for (const page of [
		new Request('https://x.example.org/'),
		new Request('https://x.example.org/', { headers: { origin: 'null' } })
	]) {
		const bare = upstreamRequestHeaders(page, new URL('https://www.youtube.com/api/jnn/v1/Create'));
		assert.ok((bare.get('user-agent') ?? '').length > 0);
		assert.equal(bare.get('origin'), null);
	}
});
