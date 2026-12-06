// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	deriveMediaTicketKey,
	MEDIA_TICKET_TTL_SECONDS,
	mintMediaTicket,
	verifyMediaTicket
} from '../src/lib/server/mediaTicket.ts';

const SECRET = 'a-test-secret-of-at-least-16-chars';
const key = deriveMediaTicketKey(SECRET);
const NOW = 1_800_000_000;
const VIDEO = 'dQw4w9WgXcQ';

const mint = (overrides: Partial<Parameters<typeof mintMediaTicket>[1]> = {}, at = NOW) =>
	mintMediaTicket(key, { videoId: VIDEO, scope: 'media', userId: 'user-1', ...overrides }, at);

test('a freshly minted ticket verifies for its own video and scope', () => {
	const result = verifyMediaTicket(key, mint(), { videoId: VIDEO, scope: 'media' }, NOW);
	assert.equal(result.ok, true);
	assert.deepEqual(result.ok && result.claims, {
		videoId: VIDEO,
		scope: 'media',
		userId: 'user-1',
		expiresAt: NOW + MEDIA_TICKET_TTL_SECONDS
	});
});

test('tickets last minutes, not days', () => {
	assert.equal(MEDIA_TICKET_TTL_SECONDS, 600);
});

test('tickets expire, and are refused after that instant', () => {
	const ticket = mint();
	const lastSecond = NOW + MEDIA_TICKET_TTL_SECONDS - 1;
	const expirySecond = NOW + MEDIA_TICKET_TTL_SECONDS;

	assert.equal(
		verifyMediaTicket(key, ticket, { videoId: VIDEO, scope: 'media' }, lastSecond).ok,
		true
	);
	assert.deepEqual(
		verifyMediaTicket(key, ticket, { videoId: VIDEO, scope: 'media' }, expirySecond),
		{
			ok: false,
			reason: 'expired'
		}
	);
});

test('a ticket minted from a clock far in the past is already dead', () => {
	const stale = mint({}, NOW - MEDIA_TICKET_TTL_SECONDS - 1);
	assert.deepEqual(verifyMediaTicket(key, stale, { videoId: VIDEO, scope: 'media' }, NOW), {
		ok: false,
		reason: 'expired'
	});
});

test('a tampered payload is refused', () => {
	const ticket = mint();
	const [payload, signature] = ticket.split('.');

	// Rewrite the payload to point at another video, keeping the signature.
	const forgedPayload = Buffer.from(
		JSON.stringify({
			videoId: 'aaaaaaaaaaa',
			scope: 'media',
			userId: 'user-1',
			expiresAt: NOW + MEDIA_TICKET_TTL_SECONDS
		})
	).toString('base64url');

	assert.deepEqual(
		verifyMediaTicket(
			key,
			`${forgedPayload}.${signature}`,
			{ videoId: 'aaaaaaaaaaa', scope: 'media' },
			NOW
		),
		{ ok: false, reason: 'signature' }
	);

	// Extend the expiry on a copied payload.
	const extended = Buffer.from(
		JSON.stringify({
			videoId: VIDEO,
			scope: 'media',
			userId: 'user-1',
			expiresAt: NOW + 365 * 24 * 3600
		})
	).toString('base64url');
	assert.deepEqual(
		verifyMediaTicket(key, `${extended}.${signature}`, { videoId: VIDEO, scope: 'media' }, NOW),
		{
			ok: false,
			reason: 'signature'
		}
	);

	// Flip the signature itself.
	const flipped = Buffer.from(signature, 'base64url');
	flipped[0] ^= 0xff;
	assert.deepEqual(
		verifyMediaTicket(
			key,
			`${payload}.${flipped.toString('base64url')}`,
			{ videoId: VIDEO, scope: 'media' },
			NOW
		),
		{ ok: false, reason: 'signature' }
	);
});

test('a ticket is refused for another video', () => {
	assert.deepEqual(
		verifyMediaTicket(key, mint(), { videoId: 'aaaaaaaaaaa', scope: 'media' }, NOW),
		{ ok: false, reason: 'video' }
	);
});

test('a manifest ticket does not grant media, nor the other way round', () => {
	const manifest = mint({ scope: 'manifest' });
	assert.equal(
		verifyMediaTicket(key, manifest, { videoId: VIDEO, scope: 'manifest' }, NOW).ok,
		true
	);
	assert.deepEqual(verifyMediaTicket(key, manifest, { videoId: VIDEO, scope: 'media' }, NOW), {
		ok: false,
		reason: 'scope'
	});
	assert.deepEqual(verifyMediaTicket(key, mint(), { videoId: VIDEO, scope: 'manifest' }, NOW), {
		ok: false,
		reason: 'scope'
	});
});

test('a ticket from another key is refused', () => {
	const other = deriveMediaTicketKey('another-secret-of-16-chars');
	assert.deepEqual(verifyMediaTicket(other, mint(), { videoId: VIDEO, scope: 'media' }, NOW), {
		ok: false,
		reason: 'signature'
	});
});

test('malformed tickets are refused, never thrown', () => {
	for (const ticket of ['', '.', 'nodot', '.sig', 'payload.', 'a'.repeat(513)]) {
		const result = verifyMediaTicket(key, ticket, { videoId: VIDEO, scope: 'media' }, NOW);
		assert.equal(result.ok, false, ticket);
	}
});

test('a signed payload that is not a ticket is refused', () => {
	const payload = Buffer.from('["not","a","ticket"]').toString('base64url');
	const ticket = mintMediaTicket(key, { videoId: VIDEO, scope: 'media', userId: 'u' }, NOW);
	const signature = ticket.split('.')[1];
	assert.deepEqual(
		verifyMediaTicket(key, `${payload}.${signature}`, { videoId: VIDEO, scope: 'media' }, NOW),
		{
			ok: false,
			reason: 'malformed'
		}
	);
});

test('the ticket key is derived, not the raw secret', () => {
	assert.equal(key.length, 32);
	assert.notEqual(key.toString('utf8'), SECRET);
	assert.notEqual(deriveMediaTicketKey(`${SECRET}x`).toString('hex'), key.toString('hex'));
	assert.equal(deriveMediaTicketKey(SECRET).toString('hex'), key.toString('hex'));
});
