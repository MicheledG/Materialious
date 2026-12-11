// Run with: node --test test/
//
// The rules the backend proxy and the TV app's cross-origin allowance are
// decided by are pure, so they are pinned here: which address a request to
// YouTube becomes on each kind of page (src/lib/proxyUrl.ts), which callers
// the backend answers cross-origin and for which routes
// (src/lib/server/corsPolicy.ts), and what a player's request becomes on its
// way to the proxy (src/lib/player/proxiedFetch.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	BODY_TYPE_PARAM,
	bodyTypeOf,
	contentTypeOf,
	encodeTargetPath,
	proxyTargetOfPath,
	proxiedRequestUrl,
	withBodyType,
	type ProxyRequestInput
} from '../src/lib/proxyUrl.ts';
import {
	CORS_ALLOWED_HEADERS,
	corsAllowHeaders,
	CORS_ROUTE_PREFIXES,
	corsAllowOrigin,
	isCorsRoute,
	normalizeOrigin
} from '../src/lib/server/corsPolicy.ts';
import { base64VariantsFor, isAsciiText } from '../src/lib/server/proxyBody.ts';
import {
	isProxiedBody,
	playbackFetch,
	proxiedBody,
	recordProxiedBody
} from '../src/lib/player/proxiedFetch.ts';

const proxyBase = 'https://talky.lan/api/proxy/';

function route(overrides: Partial<ProxyRequestInput> = {}): ProxyRequestInput {
	return {
		target: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
		proxyBase,
		android: false,
		companion: false,
		pageOrigin: 'https://talky.lan',
		...overrides
	};
}

test('a browser page proxies what another origin serves', () => {
	assert.equal(
		proxiedRequestUrl(route()),
		`${proxyBase}${encodeURIComponent('https://www.youtube.com/youtubei/v1/player?prettyPrint=false')}`
	);
});

test('a browser page leaves its own origin, and non-http addresses, alone', () => {
	assert.equal(
		proxiedRequestUrl(route({ target: 'https://talky.lan/api/poToken/' })),
		'https://talky.lan/api/poToken/'
	);
	assert.equal(proxiedRequestUrl(route({ target: '/api/config' })), '/api/config');
	assert.equal(
		proxiedRequestUrl(route({ target: 'blob:https://talky.lan/0d1f-4f2a' })),
		'blob:https://talky.lan/0d1f-4f2a'
	);
});

test('the TV app, with no origin, proxies everything it fetches', () => {
	const tv = route({ pageOrigin: null, proxyBase: 'https://talky.lan/api/proxy/' });
	assert.equal(
		proxiedRequestUrl(tv),
		`${proxyBase}${encodeURIComponent('https://www.youtube.com/youtubei/v1/player?prettyPrint=false')}`
	);
	// Even the backend's own address is a relative `file://` one there; the
	// configured backend is what the request becomes.
	assert.equal(
		proxiedRequestUrl({ ...tv, target: 'https://nas.local/api/poToken/' }),
		`${proxyBase}${encodeURIComponent('https://nas.local/api/poToken/')}`
	);
	assert.equal(proxiedRequestUrl({ ...tv, target: 'file:///index.html' }), 'file:///index.html');
});

test('a companion transport answers for itself', () => {
	assert.equal(
		proxiedRequestUrl(route({ companion: true })),
		'https://www.youtube.com/youtubei/v1/player?prettyPrint=false'
	);
});

test('Android sends the target bare after its proxy base', () => {
	const android = route({
		android: true,
		proxyBase: 'http://localhost:3000/',
		pageOrigin: null,
		target: 'https://rr3---sn-abc.googlevideo.com/videoplayback?expire=1'
	});
	assert.equal(
		proxiedRequestUrl(android),
		'http://localhost:3000/https://rr3---sn-abc.googlevideo.com/videoplayback?expire=1'
	);
	assert.equal(encodeTargetPath('https://a.example/b?c=d', true), 'https://a.example/b?c=d');
	assert.equal(
		encodeTargetPath('https://a.example/b?c=d', false),
		'https%3A%2F%2Fa.example%2Fb%3Fc%3Dd'
	);
});

test('the path the browser sent decodes to the target it stands for', () => {
	const target = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
	const encoded = encodeTargetPath(target, false);
	assert.equal(proxyTargetOfPath(encoded), target);
	// A client that left it bare (Android's proxy) is read the same way.
	assert.equal(proxyTargetOfPath(target), target);
	assert.equal(proxyTargetOfPath('ftp%3A%2F%2Fexample.com'), undefined);
	assert.equal(proxyTargetOfPath('%E0%A4%A'), undefined);
	assert.equal(proxyTargetOfPath('not-a-url'), undefined);
});

test('the TV app is answered on the routes it signs in and plays with, and nowhere else', () => {
	const tv = { origin: 'null', servedOrigins: [] };
	assert.deepEqual(
		corsAllowOrigin({ pathname: '/api/proxy/https%3A%2F%2Fwww.youtube.com', ...tv }),
		{
			origin: 'null',
			vary: false
		}
	);
	assert.deepEqual(corsAllowOrigin({ pathname: '/api/proxy', ...tv }), {
		origin: 'null',
		vary: false
	});
	assert.deepEqual(corsAllowOrigin({ pathname: '/api/poToken/', ...tv }), {
		origin: 'null',
		vary: false
	});
	for (const pathname of [
		'/api/config',
		'/api/captcha',
		'/api/user/login',
		'/api/user/quickConnect/pair',
		'/api/user/quickConnect/ABCD2345/credentials'
	]) {
		assert.deepEqual(corsAllowOrigin({ pathname, ...tv }), { origin: 'null', vary: false });
	}
	// Chromium 69 on a TV, reading its own files, names the page `file://`.
	assert.deepEqual(
		corsAllowOrigin({ pathname: '/api/config', origin: 'file://', servedOrigins: [] }),
		{ origin: 'file://', vary: true }
	);
	assert.equal(
		corsAllowOrigin({ pathname: '/api/admin/users', origin: 'file://', servedOrigins: [] }),
		undefined
	);
	assert.equal(corsAllowOrigin({ pathname: '/api/admin/users', ...tv }), undefined);
	assert.equal(corsAllowOrigin({ pathname: '/api/users', ...tv }), undefined);
	assert.equal(corsAllowOrigin({ pathname: '/api/proxyish', ...tv }), undefined);
	assert.equal(corsAllowOrigin({ pathname: '/', ...tv }), undefined);
});

test('no Origin, and no other web page, is answered', () => {
	assert.equal(
		corsAllowOrigin({ pathname: '/api/proxy/x', origin: null, servedOrigins: [] }),
		undefined
	);
	assert.equal(
		corsAllowOrigin({
			pathname: '/api/proxy/x',
			origin: 'https://evil.example',
			servedOrigins: ['https://tv.example']
		}),
		undefined
	);
});

test('served build origins are answered by echoing the origin, and vary on it', () => {
	assert.deepEqual(
		corsAllowOrigin({
			pathname: '/api/poToken/',
			origin: 'http://192.168.1.20:8080',
			servedOrigins: [' http://192.168.1.20:8080/ ']
		}),
		{ origin: 'http://192.168.1.20:8080', vary: true }
	);
	assert.equal(normalizeOrigin(' https://a.example/ '), 'https://a.example');
});

test('the allowed headers include the ones a TV playback needs', () => {
	for (const header of ['Authorization', 'Content-Type', 'Range']) {
		assert.ok(CORS_ALLOWED_HEADERS.includes(header), header);
	}
	assert.deepEqual(CORS_ROUTE_PREFIXES, [
		'/api/proxy',
		'/api/poToken',
		'/api/plainPlayer',
		'/api/config',
		'/api/captcha',
		'/api/user'
	]);
	assert.equal(isCorsRoute('/api/poToken'), true);
	assert.equal(isCorsRoute('/api/poToken/sub'), true);
	assert.equal(isCorsRoute('/api/plainPlayer/report'), true);
	assert.equal(isCorsRoute('/api/user/session'), true);
	assert.equal(isCorsRoute('/api/admin/users'), false);
});

test("a player's POST goes to the proxy with its body and headers", async () => {
	const sent: { input: unknown; init?: RequestInit }[] = [];
	// The proxy base is passed per call below, so no page state is read here.
	const fetchIt = playbackFetch(
		{ proxyBase, android: false, companion: false, pageOrigin: 'https://talky.lan' },
		async (input, init) => {
			sent.push({ input, init });
			return new Response(null, { status: 204 });
		}
	);
	const body = new Uint8Array([0x78, 0x00]);
	await fetchIt('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1&rn=0', {
		method: 'POST',
		headers: { 'content-type': 'application/x-protobuf', accept: 'application/vnd.yt-ump' },
		body
	});

	assert.equal(sent.length, 1);
	assert.equal(
		sent[0].input,
		`${proxyBase}${encodeURIComponent('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1&rn=0')}`
	);
	assert.equal(sent[0].init?.method, 'POST');
	assert.equal(sent[0].init?.body, body);
	assert.equal(
		(sent[0].init?.headers as Record<string, string>)['content-type'],
		'application/x-protobuf'
	);
});

test('a manifest the page produced is fetched, not proxied again', async () => {
	const sent: unknown[] = [];
	const fetchIt = playbackFetch(
		{ proxyBase, android: false, companion: false, pageOrigin: 'https://talky.lan' },
		async (input) => {
			sent.push(input instanceof Request ? input.url : String(input));
			return new Response('manifest');
		}
	);
	await fetchIt('blob:https://talky.lan/5e3c', { method: 'GET' });
	assert.deepEqual(sent, ['blob:https://talky.lan/5e3c']);
});

test('a proxied body is read as the proxy sent it, even from a reused buffer', async () => {
	// A stream whose creator writes every chunk into the same buffer: what a
	// proxied stream's producer may do, where a chunk is only valid until the
	// next one is written.
	const buffer = new Uint8Array(2);
	const chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4]), new Uint8Array([5, 6])];
	let next = 0;
	const response = new Response(
		new ReadableStream<Uint8Array>({
			pull(controller) {
				if (next >= chunks.length) {
					controller.close();
					return;
				}
				buffer.set(chunks[next++]);
				controller.enqueue(buffer);
			}
		}),
		{ status: 200, headers: { 'content-type': 'application/vnd.yt-ump' } }
	);

	const recorded = recordProxiedBody(response);
	assert.equal(recorded.status, 200);
	assert.equal(recorded.headers.get('content-type'), 'application/vnd.yt-ump');
	assert.equal(isProxiedBody(recorded), true);

	const read: number[][] = [];
	for await (const chunk of proxiedBody(recorded)) read.push([...chunk]);
	assert.deepEqual(read, [
		[1, 2],
		[3, 4],
		[5, 6]
	]);

	// A response the player did not make has no record.
	assert.equal(isProxiedBody(new Response('x')), false);
});

test('a long proxied body is read to its last chunk by the one who reads it chunk by chunk', async () => {
	// The SABR adapter reads `proxiedBody` and never the response's own stream.
	// Reading ahead stopped after a few chunks nobody had taken from that
	// stream, so a segment of more than a few chunks never finished arriving
	// and the request timed out (a 6.9 MB answer on a 16 KB-chunk wire).
	const total = 40;
	const response = new Response(
		new ReadableStream<Uint8Array>({
			start(controller) {
				for (let i = 0; i < total; i++) controller.enqueue(new Uint8Array([i]));
				controller.close();
			}
		})
	);

	const read: number[] = [];
	const reading = (async () => {
		for await (const chunk of proxiedBody(recordProxiedBody(response))) read.push(chunk[0]);
	})();
	const outcome = await Promise.race([
		reading.then(() => 'done'),
		new Promise((resolve) => setTimeout(() => resolve('stalled'), 1000))
	]);
	assert.equal(outcome, 'done');
	assert.deepEqual(
		read,
		Array.from({ length: total }, (_, i) => i)
	);
});

test('a proxied body carries its own media type in the address', () => {
	// A browser drops the type of a Blob whose part comes from another realm,
	// so the type a caller set travels in the proxy's own address instead, and
	// the proxy takes it out again before the upstream is asked anything.
	const headers = new Headers({ 'content-type': 'application/x-protobuf; charset=binary' });
	assert.equal(contentTypeOf(headers), 'application/x-protobuf');

	const address = new URL(
		withBodyType('https://talky.lan/api/proxy/x?y=1', contentTypeOf(headers))
	);
	assert.equal(address.searchParams.get(BODY_TYPE_PARAM), 'application/x-protobuf');
	assert.equal(bodyTypeOf(address), 'application/x-protobuf');
	assert.equal(address.searchParams.get('y'), '1');

	// A body with no type of its own is bytes, and never an echo of a header
	// that is not a media type.
	assert.equal(contentTypeOf(new Headers()), 'application/octet-stream');
	assert.equal(
		contentTypeOf(new Headers({ 'content-type': 'not a type' })),
		'application/octet-stream'
	);
});

test('a body sent as base64 text is decoded in either alphabet', async () => {
	// The live failure was the wrong alphabet: libsodium decodes only the one
	// it is told, and throws on the other, so a URL-safe body reached the SABR
	// server as nothing at all.
	const { default: sodium } = await import('libsodium-wrappers-sumo');
	await sodium.ready;
	const bytes = Uint8Array.from([0xfb, 0xff, 0xfe, 0x3e, 0x80, 0x01, 0xb8, 0x08]);
	const standard = sodium.to_base64(bytes, sodium.base64_variants.ORIGINAL);
	const urlsafe = sodium.to_base64(bytes, sodium.base64_variants.URLSAFE);

	for (const text of [standard, urlsafe]) {
		const decoded = base64VariantsFor(text, sodium.base64_variants)
			.map((variant) => {
				try {
					return Uint8Array.from(sodium.from_base64(text, variant));
				} catch {
					return undefined;
				}
			})
			.find((value) => value);
		assert.deepEqual([...(decoded ?? [])], [...bytes], text);
	}

	// Only text is decoded: a body that arrived as bytes never is.
	assert.equal(isAsciiText(new TextEncoder().encode(standard)), true);
	assert.equal(isAsciiText(bytes), false);
});

test('a proxied body whose wire fails reports the failure to its reader and rejects nothing else', async () => {
	// An aborted request makes the stream's read reject. The record's own read
	// is held by nobody, so an unhandled rejection there reached the page as an
	// uncaught "signal is aborted without reason" error.
	const unhandled: unknown[] = [];
	const onUnhandled = (reason: unknown) => unhandled.push(reason);
	process.on('unhandledRejection', onUnhandled);
	try {
		let sent = false;
		const response = new Response(
			new ReadableStream<Uint8Array>({
				pull(controller) {
					if (!sent) {
						sent = true;
						controller.enqueue(new Uint8Array([1]));
						return;
					}
					controller.error(new Error('aborted'));
				}
			})
		);

		const read: number[] = [];
		let failure: unknown;
		try {
			for await (const chunk of proxiedBody(recordProxiedBody(response))) read.push(chunk[0]);
		} catch (error) {
			failure = error;
		}
		await new Promise((resolve) => setTimeout(resolve, 20));

		assert.deepEqual(read, [1]);
		assert.equal((failure as Error).message, 'aborted');
		assert.deepEqual(unhandled, []);
	} finally {
		process.off('unhandledRejection', onUnhandled);
	}
});

test("a HEAD of the page's own object is answered from a GET", async () => {
	// A browser fails a HEAD of a blob address; the player probes its manifest
	// that way, and every probe logged a failed resource.
	const methods: (string | undefined)[] = [];
	const fetchIt = playbackFetch(
		{ proxyBase, android: false, companion: false, pageOrigin: 'https://talky.lan' },
		async (_input, init) => {
			methods.push(init?.method);
			return new Response('manifest', { headers: { 'content-type': 'application/dash+xml' } });
		}
	);
	const response = await fetchIt('blob:https://talky.lan/5e3c', { method: 'HEAD' });
	assert.deepEqual(methods, ['GET']);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('content-type'), 'application/dash+xml');
});

test('a preflight is answered with the headers it asked for that the proxy passes on', () => {
	assert.equal(
		corsAllowHeaders('authorization, x-origin, x-goog-visitor-id, x-youtube-client-name, cookie'),
		'authorization, x-origin, x-goog-visitor-id, x-youtube-client-name'
	);
	assert.equal(corsAllowHeaders('x-forwarded-for, host'), '');
	assert.equal(corsAllowHeaders(null), CORS_ALLOWED_HEADERS.join(', '));
});
