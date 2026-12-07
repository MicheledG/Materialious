// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	isReachableUnauthorized,
	sameOrigin,
	sessionBearerForUrl,
	sessionBearerValue,
	withSessionBearer,
	type SessionBearerInput
} from '../src/lib/api/sessionBearer.ts';

const BACKEND = 'https://materialious.example.org';
const TOKEN = 'session-token-value';

const android: SessionBearerInput = { backend: BACKEND, token: TOKEN, allowBearer: true };

test('sessionBearerValue builds the bearer for a signed-in Android session', () => {
	assert.equal(sessionBearerValue(android), `Bearer ${TOKEN}`);
});

test('sessionBearerValue sends nothing without a token or a backend', () => {
	assert.equal(sessionBearerValue({ ...android, token: undefined }), undefined);
	assert.equal(sessionBearerValue({ ...android, token: '' }), undefined);
	assert.equal(sessionBearerValue({ ...android, backend: undefined }), undefined);
	assert.equal(sessionBearerValue({ ...android, backend: null }), undefined);
});

test('sessionBearerValue sends nothing on a platform that keeps the cookie', () => {
	assert.equal(sessionBearerValue({ ...android, allowBearer: false }), undefined);
});

test('sessionBearerForUrl sends the bearer to the backend origin', () => {
	assert.equal(
		sessionBearerForUrl(`${BACKEND}/api/v1/videos/dQw4w9WgXcQ?local=true`, android),
		`Bearer ${TOKEN}`
	);
	assert.equal(
		sessionBearerForUrl(`${BACKEND}/api/manifest/dash/id/dQw4w9WgXcQ`, android),
		`Bearer ${TOKEN}`
	);
	assert.equal(
		sessionBearerForUrl(new URL(`${BACKEND}/api/v1/popular`), android),
		`Bearer ${TOKEN}`
	);
});

test('sessionBearerForUrl never sends the bearer to another origin', () => {
	for (const url of [
		'https://invidious.example.net/api/v1/videos/dQw4w9WgXcQ',
		'https://materialious.example.org.evil.test/api/v1/popular',
		'https://materialious.example.org:8443/api/v1/popular',
		'http://materialious.example.org/api/v1/popular',
		'https://sub.materialious.example.org/api/v1/popular',
		'https://rr3---sn-abc.googlevideo.com/videoplayback'
	]) {
		assert.equal(sessionBearerForUrl(url, android), undefined, url);
	}
});

test('sessionBearerForUrl refuses relative and unparsable addresses', () => {
	for (const url of ['/api/v1/popular', 'not a url', '', null, undefined]) {
		assert.equal(sessionBearerForUrl(url, android), undefined, String(url));
	}
});

test('sameOrigin compares origins, not prefixes', () => {
	assert.equal(sameOrigin(`${BACKEND}/api/v1/popular`, BACKEND), true);
	assert.equal(sameOrigin(BACKEND, `${BACKEND}/`), true);
	assert.equal(sameOrigin('https://materialious.example.org.evil.test', BACKEND), false);
	assert.equal(sameOrigin(BACKEND, 'https://other.example.org'), false);
	assert.equal(sameOrigin(BACKEND, undefined), false);
});

test('withSessionBearer returns the headers untouched for another origin', () => {
	const headers = { Accept: 'application/json' };
	assert.equal(withSessionBearer(headers, 'https://invidious.example.net/x', android), headers);
	assert.equal(withSessionBearer(undefined, '/api/v1/popular', android), undefined);
});

test('withSessionBearer adds the bearer to a plain headers record', () => {
	assert.deepEqual(withSessionBearer({ Accept: 'application/json' }, BACKEND, android), {
		Accept: 'application/json',
		Authorization: `Bearer ${TOKEN}`
	});
	assert.deepEqual(withSessionBearer(undefined, BACKEND, android), {
		Authorization: `Bearer ${TOKEN}`
	});
});

test('withSessionBearer keeps an Authorization the caller already set', () => {
	const invidious = { Authorization: 'Bearer SID=abc' };
	assert.deepEqual(withSessionBearer(invidious, BACKEND, android), invidious);
});

test('withSessionBearer keeps a caller-set Authorization whatever its case', () => {
	assert.deepEqual(withSessionBearer({ authorization: 'Bearer SID=abc' }, BACKEND, android), {
		authorization: 'Bearer SID=abc'
	});
});

test('withSessionBearer works on a Headers instance', () => {
	const out = withSessionBearer(new Headers({ Accept: 'text/plain' }), BACKEND, android);
	assert.ok(out instanceof Headers);
	assert.equal(out.get('authorization'), `Bearer ${TOKEN}`);
	assert.equal(out.get('accept'), 'text/plain');

	const kept = withSessionBearer(
		new Headers({ Authorization: 'Bearer SID=abc' }),
		BACKEND,
		android
	);
	assert.ok(kept instanceof Headers);
	assert.equal(kept.get('authorization'), 'Bearer SID=abc');
});

test('withSessionBearer works on a header tuple list', () => {
	const out = withSessionBearer([['Accept', 'text/plain']], BACKEND, android);
	assert.ok(Array.isArray(out) === false);
	assert.deepEqual(out, { Accept: 'text/plain', Authorization: `Bearer ${TOKEN}` });
});

test('isReachableUnauthorized accepts a server that asks for a sign-in', () => {
	assert.equal(isReachableUnauthorized(401), true);
	assert.equal(isReachableUnauthorized(403), true);
});

test('isReachableUnauthorized rejects every other failure', () => {
	for (const status of [200, 204, 301, 400, 404, 429, 500, 502, 503]) {
		assert.equal(isReachableUnauthorized(status), false, String(status));
	}
});
