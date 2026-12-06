import { ticketedManifestUrl, type CastableSource } from './cast';

// Signed media URLs for the cast receiver.
//
// On an instance that gates its proxy, a cast receiver cannot fetch
// `?local=true` streams: it has no session. This module asks the server
// (`POST /api/castTicket`) for a short-lived manifest ticket and builds the
// URL the receiver fetches without one. The manifest route mints the tickets
// for the video's files itself, so a media ticket never reaches this module.
//
// Tickets last minutes, so the answer is a snapshot: `invalidateCastTickets`
// asks for a fresh one the next time a stream is built.

const MINT_URL = '/api/castTicket';

let backendUrl = '';

export interface TicketedStreamInput {
	videoId?: string;
	/** The instance whose manifest is cast: one the server is configured for. */
	instance?: string;
	/** The DASH manifest the app would play. */
	manifestUrl?: string;
	/** The live HLS manifest. */
	hlsUrl?: string;
}

/** The instance a stream URL belongs to: where a manifest ticket may point. */
export function upstreamInstance(url: string): string | undefined {
	try {
		return new URL(url).origin;
	} catch {
		return undefined;
	}
}

/**
 * The manifest URL a receiver is handed, or `null` when there is none: the
 * DASH manifest the app plays (or the live HLS one), through this server's
 * ticketed route.
 */
export function ticketedStreams(
	input: TicketedStreamInput,
	ticket: string | undefined,
	origin: string
): string | null {
	if (!input.videoId) return null;
	const manifest = input.manifestUrl ?? input.hlsUrl;
	if (!manifest || !ticket) return null;
	return ticketedManifestUrl(origin, input.videoId, manifest, ticket);
}

let cached: { videoId: string; ticket: string } | null | undefined;

/**
 * The address the app reaches this server on: empty for the hosted instance
 * itself, the remote backend's URL when the app is pointed at one.
 */
export function configureCastTickets(url: string) {
	backendUrl = url;
	cached = undefined;
}

async function mintedTicket(input: TicketedStreamInput): Promise<string | null> {
	const heldInMemory = cached;
	if (heldInMemory && heldInMemory.videoId === input.videoId) return heldInMemory.ticket;

	try {
		const response = await fetch(`${backendUrl}${MINT_URL}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ videoId: input.videoId, instance: input.instance }),
			cache: 'no-store'
		});
		if (!response.ok) return null;
		const body = (await response.json()) as { ticket?: unknown };
		if (typeof body.ticket !== 'string' || body.ticket.length === 0) return null;
		cached = { videoId: input.videoId as string, ticket: body.ticket };
		return body.ticket;
	} catch {
		return null;
	}
}

/**
 * The cast source for a video on an instance that requires auth: its ticketed
 * manifest. `null` when the app has no manifest for it — such a video plays
 * only inside the app.
 */
export async function getTicketedCastableSource(
	input: TicketedStreamInput
): Promise<CastableSource | null> {
	if (!input.videoId) return null;

	const ticket = await mintedTicket(input);
	if (!ticket) return null;

	const url = ticketedStreams(input, ticket, globalThis.location?.origin ?? '');
	if (!url) return null;
	return {
		url,
		mimeType: input.hlsUrl ? 'application/vnd.apple.mpegurl' : 'application/dash+xml'
	};
}

/** Drops the ticket, so the next cast is built from a fresh one. */
export function invalidateCastTickets() {
	cached = undefined;
}
