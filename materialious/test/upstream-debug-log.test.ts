// The proxy's request/response log (`MATERIALIOUS_DEBUG_UPSTREAM=1`): off by
// default, and never writing a credential when on.
//
// The helpers live in `src/lib/server/upstream.ts` beside the fetch they
// describe; that module reads the configured instances from SvelteKit env, so
// the loader stubs the same modules `proxy-refactor.test.ts` does.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { registerHooks } from 'node:module';

const stubsURL = new URL('./proxy-stubs.mjs', import.meta.url).href;
registerHooks({
	resolve(specifier, context, next) {
		if (specifier === '$app/env/private' || specifier === '$app/env/public') {
			return { url: stubsURL, shortCircuit: true };
		}
		return next(specifier, context);
	}
});

const { describeUpstreamRequest, describeUpstreamResponse, upstreamDebugEnabled } =
	await import('../src/lib/server/upstream.ts');

test('the debug log is off unless the environment asks for it', () => {
	const previous = process.env.MATERIALIOUS_DEBUG_UPSTREAM;
	delete process.env.MATERIALIOUS_DEBUG_UPSTREAM;
	assert.equal(upstreamDebugEnabled(), false);
	process.env.MATERIALIOUS_DEBUG_UPSTREAM = '0';
	assert.equal(upstreamDebugEnabled(), false);
	process.env.MATERIALIOUS_DEBUG_UPSTREAM = '1';
	assert.equal(upstreamDebugEnabled(), true);
	if (previous === undefined) delete process.env.MATERIALIOUS_DEBUG_UPSTREAM;
	else process.env.MATERIALIOUS_DEBUG_UPSTREAM = previous;
});

test('the request line carries the method, host, path and headers but no credential', () => {
	const headers = new Headers({
		'content-type': 'application/octet-stream',
		'x-goog-visitor-id': 'visitor',
		cookie: 'SID=secret',
		authorization: 'Bearer secret',
		'x-invidious-sid': 'SID=secret'
	});
	const line = describeUpstreamRequest(
		'POST',
		new URL('https://rr2---sn-x.googlevideo.com/videoplayback?expire=1&sabr=1&sig=s'),
		headers
	);

	assert.equal(line.method, 'POST');
	assert.equal(line.host, 'rr2---sn-x.googlevideo.com');
	assert.equal(line.path, '/videoplayback?expire=1&sabr=1&sig=s');
	const shown = line.headers as Record<string, string>;
	assert.equal(shown['content-type'], 'application/octet-stream');
	assert.equal(shown['x-goog-visitor-id'], 'visitor');
	assert.equal(shown.cookie, '[redacted]');
	assert.equal(shown.authorization, '[redacted]');
	assert.equal(shown['x-invidious-sid'], '[redacted]');
	assert.ok(!JSON.stringify(line).includes('secret'));
});

test('the response line carries the status, the headers and the start of the body', async () => {
	const response = new Response('ab'.repeat(400), {
		status: 403,
		headers: { 'content-type': 'application/vnd.yt-ump', 'set-cookie': 'a=b' }
	});
	const line = await describeUpstreamResponse(response);

	assert.equal(line.status, 403);
	const shown = line.headers as Record<string, string>;
	assert.equal(shown['content-type'], 'application/vnd.yt-ump');
	assert.equal(shown['set-cookie'], '[redacted]');
	assert.equal((line.bodyStart as string).length, 200);
	// Reading the preview leaves the body the route streams on untouched.
	assert.equal((await response.text()).length, 800);
});

test('a body that cannot be read leaves the status and headers', async () => {
	const line = await describeUpstreamResponse({
		status: 500,
		headers: new Headers(),
		clone() {
			throw new TypeError('Body is unusable');
		}
	});
	assert.equal(line.status, 500);
	assert.equal(line.bodyStart, undefined);
});
