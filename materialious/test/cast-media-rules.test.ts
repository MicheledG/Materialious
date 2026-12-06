// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isStreamOfVideo, rewriteManifestUrls } from '../src/lib/server/castMediaRules.ts';

const VIDEO = 'dQw4w9WgXcQ';
const INSTANCE = new URL('https://invidious.example.org');
const SERVER = 'https://materialious.example.org';

test('a stream on the named instance is allowed', () => {
	for (const url of [
		`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`,
		`https://invidious.example.org/api/manifest/hls_variant/id/${VIDEO}.m3u8`,
		`https://invidious.example.org/videoplayback/${VIDEO}/itag/22`,
		`https://invidious.example.org/latest_version?id=${VIDEO}&itag=22`
	]) {
		assert.equal(isStreamOfVideo(new URL(url), VIDEO, INSTANCE), true, url);
	}
});

test('another host is never allowed, even with a valid ticket', () => {
	assert.equal(
		isStreamOfVideo(new URL(`https://cdn.example.org/${VIDEO}/seg1`), VIDEO, INSTANCE),
		false
	);
	// A lookalike host is another host.
	assert.equal(
		isStreamOfVideo(new URL(`https://invidious.example.org.evil.org/${VIDEO}`), VIDEO, INSTANCE),
		false
	);
	// Another port is another origin, too.
	assert.equal(
		isStreamOfVideo(new URL(`https://invidious.example.org:8443/${VIDEO}`), VIDEO, INSTANCE),
		false
	);
});

test('another file on the same instance is refused', () => {
	for (const url of [
		'https://invidious.example.org/login',
		'https://invidious.example.org/api/v1/comments/aaaaaaaaaaa',
		'https://invidious.example.org/api/v1/captions/aaaaaaaaaaa',
		'https://invidious.example.org/latest_version?id=aaaaaaaaaaa'
	]) {
		assert.equal(isStreamOfVideo(new URL(url), VIDEO, INSTANCE), false, url);
	}
});

test('non-http schemes are refused', () => {
	for (const url of [`file:///etc/passwd/${VIDEO}`, `ftp://invidious.example.org/${VIDEO}`]) {
		assert.equal(isStreamOfVideo(new URL(url), VIDEO, INSTANCE), false, url);
	}
});

const MANIFEST = (baseUrl: string) =>
	`<MPD><Period><AdaptationSet><Representation><BaseURL>${baseUrl}</BaseURL></Representation></AdaptationSet></Period></MPD>`;

const baseUrls = (xml: string) =>
	[...xml.matchAll(/<BaseURL>([^<]*)<\/BaseURL>/g)].map((m) => m[1]);

test('a relative BaseURL becomes a ticketed URL on this server', () => {
	const manifestUrl = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	const rewritten = rewriteManifestUrls(
		MANIFEST(`/latest_version?id=${VIDEO}&itag=22`),
		manifestUrl,
		INSTANCE,
		SERVER,
		'ticket.sig',
		VIDEO
	);
	const [base] = baseUrls(rewritten);
	const url = new URL(base);

	assert.equal(url.origin, SERVER);
	assert.equal(url.pathname, '/api/castMedia/media/_/ticket.sig');
	assert.equal(
		url.searchParams.get('u'),
		`https://invidious.example.org/latest_version?id=${VIDEO}&itag=22`
	);
	assert.equal(url.searchParams.get('o'), 'https://invidious.example.org');
	// The rest of the manifest is untouched.
	assert.equal(rewritten.includes('<MPD>'), true);
});

test('an absolute BaseURL on the instance is rewritten', () => {
	const rewritten = rewriteManifestUrls(
		MANIFEST(`https://invidious.example.org/videoplayback/${VIDEO}/itag/22`),
		new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`),
		INSTANCE,
		SERVER,
		'ticket.sig',
		VIDEO
	);
	assert.equal(baseUrls(rewritten)[0].startsWith(`${SERVER}/api/castMedia/media/_/`), true);
});

test('a BaseURL on a CDN or for another video is left as it is', () => {
	const manifestUrl = new URL(`https://invidious.example.org/api/manifest/dash/id/${VIDEO}`);
	for (const base of [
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
