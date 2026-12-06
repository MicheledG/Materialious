// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ticketedStreams, upstreamInstance } from '../src/lib/player/castTickets.ts';

const ORIGIN = 'https://materialious.example.org';
const TICKETS = { media: 'media.ticket', manifest: 'manifest.ticket' };
const HLS = 'https://invidious.example.org/api/manifest/hls_variant/id/dQw4w9WgXcQ.m3u8';
const DASH = 'https://invidious.example.org/api/manifest/dash/id/dQw4w9WgXcQ';

const params = (url: string) => new URL(url).searchParams;

test('a media stream gets a ticketed URL that carries its instance', () => {
	const streams = ticketedStreams({ videoId: 'dQw4w9WgXcQ', mediaUrl: HLS }, TICKETS, ORIGIN);
	assert.ok(streams?.media);

	const url = new URL(streams.media);
	assert.equal(url.origin, ORIGIN);
	assert.equal(url.pathname, '/api/castMedia/media/_/media.ticket');
	assert.equal(params(url.href).get('u'), `${HLS}?local=true`);
	assert.equal(params(url.href).get('o'), 'https://invidious.example.org');
});

test('a media stream on a URL that does not parse gets no ticket', () => {
	assert.equal(
		ticketedStreams({ videoId: 'dQw4w9WgXcQ', mediaUrl: 'not a url' }, TICKETS, ORIGIN),
		null
	);
});

test('a manifest gets a ticketed URL without ?local=true', () => {
	const streams = ticketedStreams({ videoId: 'dQw4w9WgXcQ', manifestUrl: DASH }, TICKETS, ORIGIN);
	assert.ok(streams?.manifest);

	const url = new URL(streams.manifest);
	assert.equal(url.origin, ORIGIN);
	assert.equal(url.pathname, '/api/castMedia/manifest/_/manifest.ticket');
	// The route rewrites the manifest and mints a media ticket for its segments.
	assert.equal(params(url.href).get('u'), DASH);
});

test('a video without an id or without tickets gets no streams', () => {
	assert.equal(ticketedStreams({ mediaUrl: HLS }, TICKETS, ORIGIN), null);
	assert.equal(ticketedStreams({ videoId: 'dQw4w9WgXcQ', mediaUrl: HLS }, undefined, ORIGIN), null);
	assert.equal(ticketedStreams({ videoId: 'dQw4w9WgXcQ' }, TICKETS, ORIGIN), null);
});

test('upstreamInstance keeps only the origin', () => {
	assert.equal(
		upstreamInstance('https://invidious.example.org:8443/api/manifest/hls_variant/id/x.m3u8'),
		'https://invidious.example.org:8443'
	);
	assert.equal(upstreamInstance('nope'), undefined);
});
