// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	getCastableSource,
	isReceiverFetchableUrl,
	ticketedManifestUrl,
	prepareRemotePlayback,
	supportsRemotePlayback
} from '../src/lib/player/cast.ts';

const COMPANION_MANIFEST = 'https://companion.example.org/api/manifest/dash/id/dQw4w9WgXcQ';
const INVIOUS_DIRECT_DASH = 'https://invidious.example.org/api/manifest/dash/id/dQw4w9WgXcQ';
const LOCAL_PROXY_DASH = `${INVIOUS_DIRECT_DASH}?local=true`;
const LIVESTREAM_HLS = 'https://invidious.example.org/api/manifest/hls_variant/id/dQw4w9WgXcQ.m3u8';

test('isReceiverFetchableUrl accepts a companion DASH manifest', () => {
	assert.equal(isReceiverFetchableUrl(COMPANION_MANIFEST, false), true);
});

test('isReceiverFetchableUrl accepts plain http(s) manifests', () => {
	assert.equal(isReceiverFetchableUrl('https://cdn.example.org/manifest.mpd', false), true);
	assert.equal(isReceiverFetchableUrl('http://192.0.2.10:8080/live.m3u8', false), true);
});

test('isReceiverFetchableUrl refuses SABR and non-http sources', () => {
	assert.equal(isReceiverFetchableUrl('sabr://dQw4w9WgXcQ?ump=1', true), false);
	assert.equal(isReceiverFetchableUrl('data:application/dash+xml;base64,AAAA', true), false);
	assert.equal(isReceiverFetchableUrl('blob:https://materialious.example.org/abc', true), false);
	assert.equal(isReceiverFetchableUrl('/api/manifest/dash/id/dQw4w9WgXcQ', true), false);
});

test('isReceiverFetchableUrl refuses empty and malformed values', () => {
	assert.equal(isReceiverFetchableUrl(undefined, true), false);
	assert.equal(isReceiverFetchableUrl(null, true), false);
	assert.equal(isReceiverFetchableUrl('', true), false);
	assert.equal(isReceiverFetchableUrl('not a url', true), false);
});

test('isReceiverFetchableUrl refuses googlevideo media hosts', () => {
	assert.equal(
		isReceiverFetchableUrl(
			'https://rr3---sn-abc.googlevideo.com/videoplayback?expire=1&sig=x',
			true
		),
		false
	);
	// A lookalike domain is not Google's.
	assert.equal(
		isReceiverFetchableUrl('https://googlevideo.com.example.org/videoplayback?expire=1', true),
		true
	);
});

test('isReceiverFetchableUrl refuses ?local=true unless the host is public', () => {
	assert.equal(isReceiverFetchableUrl(LOCAL_PROXY_DASH, false), false);
	assert.equal(isReceiverFetchableUrl(LOCAL_PROXY_DASH, true), true);
	// `local` must be exactly `true`.
	assert.equal(isReceiverFetchableUrl(`${INVIOUS_DIRECT_DASH}?local=1`, false), true);
});

test('getCastableSource returns the companion manifest as DASH', () => {
	assert.deepEqual(getCastableSource({ source: COMPANION_MANIFEST }), {
		url: COMPANION_MANIFEST,
		mimeType: 'application/dash+xml'
	});
});

test('getCastableSource labels an .m3u8 manifest as HLS', () => {
	assert.deepEqual(getCastableSource({ source: LIVESTREAM_HLS }), {
		url: LIVESTREAM_HLS,
		mimeType: 'application/vnd.apple.mpegurl'
	});
});

test('getCastableSource returns null for the SABR path', () => {
	assert.equal(getCastableSource({ source: COMPANION_MANIFEST, sabr: true }), null);
	assert.equal(getCastableSource({ source: 'sabr://dQw4w9WgXcQ', hlsUrl: LIVESTREAM_HLS }), null);
});

test('getCastableSource returns null for the local proxy unless the host is public', () => {
	assert.equal(getCastableSource({ source: LOCAL_PROXY_DASH }), null);
	assert.deepEqual(getCastableSource({ source: LOCAL_PROXY_DASH }, true), {
		url: LOCAL_PROXY_DASH,
		mimeType: 'application/dash+xml'
	});
});

test('getCastableSource returns null without a source', () => {
	assert.equal(getCastableSource({}), null);
	assert.equal(getCastableSource({ source: null, hlsUrl: null }), null);
});

test('supportsRemotePlayback follows the element remote property', () => {
	assert.equal(supportsRemotePlayback({ remote: { prompt() {} } }), true);
	assert.equal(supportsRemotePlayback({ remote: {} }), false);
	assert.equal(supportsRemotePlayback({}), false);
	assert.equal(supportsRemotePlayback(null), false);
	assert.equal(supportsRemotePlayback(undefined), false);
});

test('prepareRemotePlayback sets src only with a castable source', () => {
	const element = { src: '' };
	assert.equal(prepareRemotePlayback(element, { url: COMPANION_MANIFEST, mimeType: 'x' }), true);
	assert.equal(element.src, COMPANION_MANIFEST);

	const untouched = { src: 'kept' };
	assert.equal(prepareRemotePlayback(untouched, null), false);
	assert.equal(untouched.src, 'kept');
	assert.equal(prepareRemotePlayback(null, { url: COMPANION_MANIFEST, mimeType: 'x' }), false);
});

test('ticketedManifestUrl names the video and keeps the manifest in u', () => {
	const url = new URL(
		ticketedManifestUrl(
			'https://materialious.example.org',
			'dQw4w9WgXcQ',
			'https://invidious.example.org/api/manifest/dash/id/dQw4w9WgXcQ',
			'payload.signature'
		)
	);
	assert.equal(url.origin, 'https://materialious.example.org');
	assert.equal(
		url.pathname,
		`/api/castMedia/manifest/dQw4w9WgXcQ/${encodeURIComponent('payload.signature')}`
	);
	assert.equal(
		url.searchParams.get('u'),
		'https://invidious.example.org/api/manifest/dash/id/dQw4w9WgXcQ'
	);
	assert.equal(url.searchParams.get('o'), 'https://invidious.example.org');
});

test('prepareRemotePlayback sets src only with a castable source', () => {
	const element = { src: '' };
	assert.equal(prepareRemotePlayback(element, { url: COMPANION_MANIFEST, mimeType: 'x' }), true);
	assert.equal(element.src, COMPANION_MANIFEST);

	const untouched = { src: 'kept' };
	assert.equal(prepareRemotePlayback(untouched, null), false);
	assert.equal(untouched.src, 'kept');
	assert.equal(prepareRemotePlayback(null, { url: COMPANION_MANIFEST, mimeType: 'x' }), false);
});
