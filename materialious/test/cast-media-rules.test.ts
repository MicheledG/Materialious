// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	castInstance,
	castUpstreamAllows,
	checkCastRequest,
	isAllowedCastOrigin,
	isInternalHost,
	looksLikeManifest,
	manifestVideoId,
	mediaVideoId,
	rewriteManifestUrls
} from '../src/lib/server/castMediaRules.ts';

const VIDEO = 'dQw4w9WgXcQ';
const OTHER = 'aaaaaaaaaaa';
const INSTANCE = new URL('https://invidious.example.org');
const SERVER = 'https://materialious.example.org';
const policy = castUpstreamAllows([
	'https://invidious.example.org',
	'http://companion.internal:8282'
]);

// --- 1. SSRF: the instance a ticket may reach is allow-listed ----------------

test('the configured instances are the allow-list, as origins', () => {
	assert.deepEqual(castUpstreamAllows(['https://a.example.org/', 'not a url', '', undefined]), {
		instances: ['https://a.example.org']
	});
});

test('loopback, link-local, RFC1918 and metadata addresses are internal', () => {
	for (const host of [
		'localhost',
		'localhost.',
		'api.localhost',
		'127.0.0.1',
		'127.1.2.3',
		'0.0.0.0',
		'[::1]',
		'::1',
		'::',
		'[::ffff:127.0.0.1]',
		'[fe80::1]',
		'[fd00::1]',
		'169.254.169.254',
		'100.100.100.200',
		'10.1.2.3',
		'172.16.0.1',
		'172.31.255.255',
		'192.168.1.1',
		'224.0.0.1',
		'255.255.255.255',
		'docker',
		'metadata',
		'12345'
	]) {
		assert.equal(isInternalHost(host), true, host);
	}
});

test('public hostnames and addresses are not internal', () => {
	for (const host of ['invidious.example.org', 'inv.example.com', '8.8.8.8', '93.184.216.34']) {
		assert.equal(isInternalHost(host), false, host);
	}
});

test('an origin outside the allow-list is refused, whatever it is', () => {
	for (const origin of [
		'http://localhost',
		'http://localhost:8080',
		'http://127.0.0.1',
		'http://127.0.0.1:8091',
		'http://[::1]',
		'http://[::1]:3000',
		'http://169.254.169.254',
		'http://10.0.0.1',
		'http://172.16.0.1',
		'http://192.168.1.1',
		'http://100.64.0.1',
		'https://youtube.com',
		'https://cdn.example.org',
		'file:///etc/passwd',
		'gopher://invidious.example.org'
	]) {
		assert.equal(isAllowedCastOrigin(policy, origin), false, origin);
		assert.equal(castInstance(policy, origin), null, origin);
	}
});

test('a configured instance is allowed only as its exact origin', () => {
	assert.equal(isAllowedCastOrigin(policy, 'https://invidious.example.org'), true);
	assert.equal(isAllowedCastOrigin(policy, 'https://invidious.example.org:8443'), false);
	assert.equal(isAllowedCastOrigin(policy, 'http://invidious.example.org'), false);
	assert.equal(isAllowedCastOrigin(policy, 'https://user:pw@invidious.example.org'), false);
	assert.equal(isAllowedCastOrigin(policy, 'https://invidious.example.org.evil.org'), false);
	assert.equal(isAllowedCastOrigin(policy, undefined), false);
});

test('a configured instance that is an internal address is still refused', () => {
	// Even a misconfigured operator URL must not point a ticket at the LAN.
	const bad = castUpstreamAllows(['http://192.168.0.10:3000']);
	assert.equal(isAllowedCastOrigin(bad, 'http://192.168.0.10:3000'), false);
});

// --- 3. manifest URLs are pinned to the manifest endpoint --------------------

test('only the manifest endpoint of the ticket video is a manifest', () => {
	for (const path of [
		`/api/manifest/dash/id/${VIDEO}`,
		`/api/manifest/hls_variant/id/${VIDEO}.m3u8`,
		`/api/manifest/hls_playlist/id/${VIDEO}.m3u8`
	]) {
		assert.equal(manifestVideoId(new URL(INSTANCE.origin + path), INSTANCE), VIDEO, path);
	}
});

test('another endpoint, another host and another video are not this manifest', () => {
	for (const url of [
		`https://invidious.example.org/api/v1/comments/${VIDEO}`,
		`https://invidious.example.org/api/v1/captions/${VIDEO}`,
		`https://invidious.example.org/login`,
		`https://invidious.example.org/`,
		`https://cdn.example.org/api/manifest/dash/id/${VIDEO}`,
		`https://invidious.example.org:8443/api/manifest/dash/id/${VIDEO}`,
		`http://invidious.example.org/api/manifest/dash/id/${VIDEO}`,
		`https://user@invidious.example.org/api/manifest/dash/id/${VIDEO}`
	]) {
		assert.equal(manifestVideoId(new URL(url), INSTANCE), null, url);
	}
});

// --- 2 and 5. every request is pinned to the ticket's one video ---------------

const cast = (overrides: Partial<Parameters<typeof checkCastRequest>[0]>) =>
	checkCastRequest({
		scope: 'media',
		ticketVideoId: VIDEO,
		target: new URL(`https://invidious.example.org/videoplayback/${VIDEO}/itag/22`),
		instance: INSTANCE,
		allowManifests: false,
		...overrides
	});

test('a media file of the ticket video is served', () => {
	for (const url of [
		`https://invidious.example.org/videoplayback/${VIDEO}/itag/22`,
		`https://invidious.example.org/latest_version?id=${VIDEO}&itag=22`,
		`https://invidious.example.org/api/manifest/dash/id/${VIDEO}/itag-22.m4s`
	]) {
		assert.equal(cast({ target: new URL(url) }), true, url);
	}
});

test('a media file of another video is never served for this ticket', () => {
	for (const url of [
		`https://invidious.example.org/videoplayback/${OTHER}/itag/22`,
		`https://invidious.example.org/latest_version?id=${OTHER}`,
		`https://invidious.example.org/videoplayback/${OTHER}?id=${VIDEO}`
	]) {
		assert.equal(cast({ target: new URL(url) }), false, url);
	}
});

test('a media ticket cannot stand in for a manifest, even the right one', () => {
	const manifest = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	assert.equal(cast({ target: manifest }), false);
	assert.equal(cast({ target: manifest, allowManifests: true }), true);
});

test('a manifest ticket is not served a media file', () => {
	const media = new URL(`https://invidious.example.org/latest_version?id=${VIDEO}`);
	assert.equal(cast({ target: media, scope: 'manifest' }), false);
});

test('a manifest ticket is served its own manifest, and only its own', () => {
	const own = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	const another = new URL(`https://invidious.example.org/api/manifest/dash/id/${OTHER}`);
	assert.equal(cast({ target: own, scope: 'manifest' }), true);
	assert.equal(cast({ target: another, scope: 'manifest' }), false);
});

test('no bare wildcard replaces a video', () => {
	assert.equal(cast({ target: new URL('https://invidious.example.org/_/seg1') }), false);
	// The ticket's video is checked, never a placeholder: a URL that only
	// carries `_` names no video the ticket could be for.
	assert.equal(mediaVideoId(new URL('https://invidious.example.org/_/seg1'), INSTANCE), null);
	assert.equal(looksLikeManifest(new URL('https://invidious.example.org/m.mpd')), true);
});

// --- manifest rewriting keeps the ticket's video ------------------------------

const MANIFEST = (baseUrl: string) =>
	`<MPD><Period><AdaptationSet><Representation><BaseURL>${baseUrl}</BaseURL></Representation></AdaptationSet></Period></MPD>`;

const baseUrls = (xml: string) =>
	[...xml.matchAll(/<BaseURL>([^<]*)<\/BaseURL>/g)].map((m) => m[1]);

test('a relative BaseURL becomes a ticketed URL for that video', () => {
	const manifestUrl = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	const rewritten = rewriteManifestUrls(
		MANIFEST(`/latest_version?id=${VIDEO}&itag=22`),
		manifestUrl,
		INSTANCE,
		SERVER,
		'ticket.sig',
		VIDEO
	);
	const url = new URL(baseUrls(rewritten)[0]);
	assert.equal(url.origin, SERVER);
	assert.equal(url.pathname, `/api/castMedia/media/${VIDEO}/ticket.sig`);
	assert.equal(
		url.searchParams.get('u'),
		`https://invidious.example.org/latest_version?id=${VIDEO}&itag=22`
	);
	assert.equal(url.searchParams.get('o'), 'https://invidious.example.org');
});

test('a BaseURL for another video, another host or nothing in particular is left alone', () => {
	const manifestUrl = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	for (const base of [
		`https://invidious.example.org/latest_version?id=${OTHER}`,
		`https://rr1---sn-abc.googlevideo.com/videoplayback?id=${VIDEO}`,
		'https://invidious.example.org/somewhere-else'
	]) {
		const rewritten = rewriteManifestUrls(
			MANIFEST(base),
			manifestUrl,
			INSTANCE,
			SERVER,
			't',
			VIDEO
		);
		assert.equal(baseUrls(rewritten)[0], base, base);
	}
});

test('a malformed BaseURL is left alone, never thrown on', () => {
	const rewritten = rewriteManifestUrls(
		'<MPD><BaseURL>http://[bad</BaseURL></MPD>',
		new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`),
		INSTANCE,
		SERVER,
		't',
		VIDEO
	);
	assert.equal(baseUrls(rewritten)[0], 'http://[bad');
});
