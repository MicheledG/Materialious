// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
//
// The address a native element is given to fetch itself: the Android proxy
// session goes in the path, because that request is made outside the page and
// never passes through the player's request filter to get the header.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { proxiedMediaUrl } from '../src/lib/nativeProxyAuth.pure.ts';

const PROXY = 'http://localhost:3000/';
const TOKEN = 'a'.repeat(43);

test('a proxied address carries the session just before the target', () => {
	assert.equal(
		proxiedMediaUrl(`${PROXY}https://b.example.org/api/manifest/dash/id/x`, PROXY, true, TOKEN),
		`${PROXY}${TOKEN}/https://b.example.org/api/manifest/dash/id/x`
	);
});

test('a target is passed on exactly as the proxy wrote it', () => {
	assert.equal(
		proxiedMediaUrl(`${PROXY}example.org/path`, PROXY, true, TOKEN),
		`${PROXY}${TOKEN}/example.org/path`
	);
});

test('the token never leaves the proxy', () => {
	assert.equal(
		proxiedMediaUrl('https://rr1.googlevideo.com/videoplayback', PROXY, true, TOKEN),
		undefined
	);
	assert.equal(proxiedMediaUrl('https://b.example.org/stream.m3u8', PROXY, true, TOKEN), undefined);
});

test('where no proxy session is needed the address is left alone', () => {
	assert.equal(
		proxiedMediaUrl(`${PROXY}https://b.example.org/x`, PROXY, false, TOKEN),
		`${PROXY}https://b.example.org/x`
	);
	assert.equal(
		proxiedMediaUrl('https://b.example.org/stream.m3u8', PROXY, false, TOKEN),
		'https://b.example.org/stream.m3u8'
	);
});

test('without a token a proxied address cannot be used at all', () => {
	assert.equal(proxiedMediaUrl(`${PROXY}https://b.example.org/x`, PROXY, true, ''), undefined);
});

test('an address that is not fetchable is not given to the element', () => {
	assert.equal(proxiedMediaUrl('', PROXY, true, TOKEN), undefined);
	assert.equal(
		proxiedMediaUrl('data:application/x-mpegurl;base64,AAAA', PROXY, true, TOKEN),
		undefined
	);
	assert.equal(proxiedMediaUrl('blob:https://www.youtube.com/abc', PROXY, true, TOKEN), undefined);
});
