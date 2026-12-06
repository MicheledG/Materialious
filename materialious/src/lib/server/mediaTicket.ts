import crypto from 'node:crypto';

// Signed media URLs, for devices that fetch a video's bytes without the
// user's session: a cast receiver, a TV the phone pushed a stream to. Such a
// device cannot send the `userid` cookie nor the bearer token, so the server
// cannot authenticate it the usual way. Instead the logged-in client asks for
// a ticket — a short-lived HMAC over the video it may fetch — and hands the
// receiver an absolute URL carrying that ticket. The URL works without a
// session, grants access to that one video's streams, and dies after minutes.
//
// The payload is never encrypted, only authenticated: it holds a video id, an
// expiry and a scope, none of which need hiding. It is base64url-encoded only
// so the JSON's characters do not have to be escaped in a query string.
//
// This module is pure (no SvelteKit, no database) so it can be tested with
// plain `node --test`; the route that mints and the route that verifies it
// live in `src/routes/api/castTicket/`.

export const MEDIA_TICKET_TTL_SECONDS = 10 * 60;

const TICKET_CONTEXT = 'materialious-media-ticket|v1|';
const TICKET_MAC_BYTES = 32;
const MAX_TOKEN_LENGTH = 512;

export type TicketScope = 'media' | 'manifest';

export interface MediaTicketClaims {
	/** The video whose streams this ticket unlocks. */
	videoId: string;
	/** `media`: the video's media files. `manifest`: its DASH/HLS manifest. */
	scope: TicketScope;
	/** The user the ticket was minted for. Kept to audit a leaked URL. */
	userId: string;
	/** Unix time, in seconds, after which the ticket is refused. */
	expiresAt: number;
}

/**
 * Derives the ticket key from an existing server secret, so an operator has
 * nothing new to configure. The secret itself never signs a ticket: the
 * context string makes the derived key useless for anything else, such as
 * forging a session cookie signed with the same `COOKIE_SECRET`.
 */
export function deriveMediaTicketKey(secret: string): Buffer {
	return Buffer.from(crypto.hkdfSync('sha256', secret, '', TICKET_CONTEXT, 32));
}

function base64url(input: Buffer): string {
	return input.toString('base64url');
}

function mac(key: Buffer, payload: string): Buffer {
	return crypto
		.createHmac('sha256', key)
		.update(payload, 'utf8')
		.digest()
		.subarray(0, TICKET_MAC_BYTES);
}

function parseClaims(encoded: string): MediaTicketClaims | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
	} catch {
		return null;
	}

	if (typeof parsed !== 'object' || parsed === null) return null;
	const claims = parsed as Record<string, unknown>;

	if (typeof claims.videoId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(claims.videoId)) {
		return null;
	}
	if (claims.scope !== 'media' && claims.scope !== 'manifest') return null;
	if (
		typeof claims.userId !== 'string' ||
		claims.userId.length === 0 ||
		claims.userId.length > 64
	) {
		return null;
	}
	if (typeof claims.expiresAt !== 'number' || !Number.isSafeInteger(claims.expiresAt)) {
		return null;
	}

	return {
		videoId: claims.videoId,
		scope: claims.scope,
		userId: claims.userId,
		expiresAt: claims.expiresAt
	};
}

/**
 * Mints a ticket: the signed payload only, safe for a query string and a
 * URL path segment. Treat it as a secret until it expires: it is a bearer
 * credential for one video, so never log or persist it.
 */
export function mintMediaTicket(
	key: Buffer,
	claims: Omit<MediaTicketClaims, 'expiresAt'>,
	nowSeconds: number
): string {
	const full: MediaTicketClaims = {
		...claims,
		expiresAt: nowSeconds + MEDIA_TICKET_TTL_SECONDS
	};
	const payload = base64url(Buffer.from(JSON.stringify(full), 'utf8'));
	return `${payload}.${base64url(mac(key, payload))}`;
}

export type TicketFailure = 'malformed' | 'signature' | 'expired' | 'video' | 'scope';

/**
 * Verifies a ticket without trusting anything in it: the signature must
 * match, the expiry must still be ahead, and the ticket must grant the scope
 * asked for. `videoId` restricts it to one video; without it any video the
 * ticket names is accepted, which a media file needs: a segment is one of
 * many URLs a manifest names, not the video's own. The claims come back so the
 * caller can pin the file to the video they name.
 */
export function verifyMediaTicket(
	key: Buffer,
	ticket: string,
	expected: { scope: TicketScope; videoId?: string },
	nowSeconds: number
): { ok: true; claims: MediaTicketClaims } | { ok: false; reason: TicketFailure } {
	if (ticket.length === 0 || ticket.length > MAX_TOKEN_LENGTH)
		return { ok: false, reason: 'malformed' };

	const separator = ticket.indexOf('.');
	if (separator <= 0 || separator === ticket.length - 1) return { ok: false, reason: 'malformed' };

	const payload = ticket.slice(0, separator);
	// Compared in constant time, so a caller cannot guess a signature byte by
	// byte from response timing. Lengths differ for a wrong-length signature,
	// which leaks nothing: the expected length is fixed.
	const expectedMac = mac(key, payload);
	const signature = Buffer.from(ticket.slice(separator + 1), 'base64url');
	const signatureMatches =
		signature.length === expectedMac.length && crypto.timingSafeEqual(signature, expectedMac);

	const claims = parseClaims(payload);
	if (!claims) return { ok: false, reason: 'malformed' };
	if (!signatureMatches) return { ok: false, reason: 'signature' };

	if (claims.expiresAt <= nowSeconds) return { ok: false, reason: 'expired' };
	// Refusals name the video only after the signature, so a caller cannot
	// tell which videos exist by probing unsigned tickets.
	if (expected.videoId !== undefined && claims.videoId !== expected.videoId) {
		return { ok: false, reason: 'video' };
	}
	if (claims.scope !== expected.scope) return { ok: false, reason: 'scope' };

	return { ok: true, claims };
}
