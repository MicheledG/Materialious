// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ticketedStreams, upstreamInstance } from '../src/lib/player/castTickets.ts';

const ORIGIN = 'https://materialious.example.org';
const VIDEO = 'dQw4w9WgXcQ';
const HLS = 'https://invidious.example.org/api/manifest/hls_variant/id/dQw4w9WgXcQ.m3u8';
const DASH = 'https://invidious.example.org/api/manifest/dash/id/dQw4w9WgXcQ';

test('a video is cast through one ticketed manifest URL', () => {
	const url = new URL(
		ticketedStreams({ videoId: VIDEO, manifestUrl: DASH }, 'ticket.sig', ORIGIN) as string
	);

	assert.equal(url.origin, ORIGIN);
	assert.equal(url.pathname, '/api/castMedia/manifest/dQw4w9WgXcQ/ticket.sig');
	// The manifest route mints the media tickets: none is built here.
	assert.equal(url.searchParams.get('u'), DASH);
});

test('a live HLS stream is cast through the same manifest route', () => {
	const url = new URL(
		ticketedStreams({ videoId: VIDEO, hlsUrl: HLS }, 'ticket.sig', ORIGIN) as string
	);
	assert.equal(url.pathname, '/api/castMedia/manifest/dQw4w9WgXcQ/ticket.sig');
	assert.equal(url.searchParams.get('u'), HLS);
});

test('a video without an id, without a manifest or without a ticket gets nothing', () => {
	assert.equal(ticketedStreams({ manifestUrl: DASH }, 'ticket.sig', ORIGIN), null);
	assert.equal(ticketedStreams({ videoId: VIDEO, manifestUrl: DASH }, undefined, ORIGIN), null);
	assert.equal(ticketedStreams({ videoId: VIDEO }, 'ticket.sig', ORIGIN), null);
});

test('upstreamInstance keeps only the origin', () => {
	assert.equal(
		upstreamInstance('https://invidious.example.org:8443/api/manifest/hls_variant/id/x.m3u8'),
		'https://invidious.example.org:8443'
	);
	assert.equal(upstreamInstance('nope'), undefined);
});
