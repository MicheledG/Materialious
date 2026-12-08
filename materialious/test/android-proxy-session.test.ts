// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// The page's session in the on-device proxy (nodejsAndroid/session.js): the
// page persists the proxy token, a runtime started after that handshake asks
// for it again, and the session bearer only ever reaches the signed-in backend.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(new URL('../nodejsAndroid/', import.meta.url));
const {
	BRIDGE_EVENTS,
	PROXY_TOKEN_HEADER,
	ProxySession,
	sessionAuthorizationFor
} = require('./session.js');

const TOKEN = 'a'.repeat(43);

function session(options) {
	return new ProxySession(options);
}

test("a token shorter than the page's is never a session", () => {
	const proxySession = session();
	assert.equal(proxySession.hasToken(), false);
	assert.equal(proxySession.accept('short'), false);
	assert.equal(proxySession.hasToken(), false);

	assert.equal(proxySession.accept(TOKEN), true);
	assert.equal(proxySession.hasToken(), true);
	assert.equal(proxySession.matches(TOKEN), true);
	assert.equal(proxySession.matches(TOKEN + 'x'), false);
	assert.equal(proxySession.matches(undefined), false);
});

test('the session bearer goes to the signed-in backend and nowhere else', () => {
	const proxySession = session();
	proxySession.setMaterialiousSession('https://materialious.example.org', 'session-token');
	assert.equal(
		proxySession.authorizationFor('https://materialious.example.org/api/manifest/dash/id/x'),
		'Bearer session-token'
	);
	for (const url of [
		'https://invidious.example.net/api/v1/videos/x',
		'https://materialious.example.org.evil.test/api/v1/popular',
		'https://materialious.example.org:8443/api/v1/popular',
		'https://rr1---sn-abc.googlevideo.com/videoplayback',
		'not a url'
	]) {
		assert.equal(proxySession.authorizationFor(url), null, url);
	}
});

test('a sign-in to another backend never leaves the previous bearer behind', () => {
	const proxySession = session();
	proxySession.setMaterialiousSession('https://one.example.org', 'first');
	proxySession.setMaterialiousSession('https://two.example.org', 'second');
	assert.equal(proxySession.authorizationFor('https://one.example.org/api/v1/popular'), null);
	assert.equal(
		proxySession.authorizationFor('https://two.example.org/api/v1/popular'),
		'Bearer second'
	);

	proxySession.setMaterialiousSession('', '');
	assert.equal(proxySession.authorizationFor('https://two.example.org/api/v1/popular'), null);
});

test('the runtime asks the page for its session at a bounded rate', () => {
	let clock = 0;
	const proxySession = session({ now: () => clock, askIntervalMs: 3_000 });
	assert.equal(proxySession.canAskForSession(), true);
	for (let i = 0; i < 50; i++) assert.equal(proxySession.canAskForSession(), false);

	clock = 2_999;
	assert.equal(proxySession.canAskForSession(), false);
	clock = 3_000;
	assert.equal(proxySession.canAskForSession(), true);
	assert.equal(proxySession.askCount, 2);
});

test("a lost session is restored by the page's own persisted token", () => {
	const proxySession = session();
	assert.equal(proxySession.matches(TOKEN), false);
	// The page answers proxy-session-required with the token it already holds.
	assert.equal(proxySession.accept(TOKEN), true);
	assert.equal(proxySession.matches(TOKEN), true);
});

test('sessionAuthorizationFor never invents a bearer', () => {
	assert.equal(sessionAuthorizationFor('https://b.example.org/x', null, 't'), null);
	assert.equal(
		sessionAuthorizationFor('https://b.example.org/x', 'https://b.example.org', null),
		null
	);
	assert.equal(
		sessionAuthorizationFor('https://b.example.org/x', 'https://b.example.org', 't'),
		'Bearer t'
	);
});

test('the bridge events are the ones the page sends', () => {
	// nativeProxyAuth.ts sends these names over Capacitor's Nodejs channel; a
	// rename on either side would leave the runtime without a session.
	assert.deepEqual(BRIDGE_EVENTS, {
		proxySession: 'set-proxy-session',
		refresh: 'refresh-proxy-session',
		materialiousSession: 'set-materialious-session',
		ready: 'proxy-session-ready'
	});
	assert.equal(PROXY_TOKEN_HEADER, 'x-materialious-session');
});
