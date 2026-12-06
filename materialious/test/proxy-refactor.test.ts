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
