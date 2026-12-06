import {
	readCastTicketResponse,
	ticketedManifestUrl,
	ticketedMediaUrl,
	type CastableSource,
	type CastTicketResponse,
	type CastTickets
} from './cast';

// Signed media URLs for the cast receiver.
//
// On an instance that gates its proxy, a cast receiver cannot fetch
// `?local=true` streams: it has no session. This module asks the server
// (`GET /api/castTicket`) for a short-lived ticket per video and builds the
// URLs the receiver fetches without one.
//
// The ticket's route only reaches the Invidious instance, never the segment
// CDN a DASH manifest may name: a receiver fetches such a manifest itself and
// its segments from the CDN, which needs no session. A media file (a live HLS
// manifest, a progressive MP4) is the instance's own and needs the ticket.
//
// Tickets last minutes, so the answer is a snapshot: `invalidateCastTickets`
// asks for fresh ones the next time a stream is built.

const MINT_URL = '/api/castTicket';

let backendUrl = '';

export interface TicketedStreamInput {
	videoId?: string;
	/** The media file the instance serves itself (live HLS, a progressive MP4). */
	mediaUrl?: string;
	/** The DASH manifest the app would play. */
	manifestUrl?: string;
}

/** Per video, the URLs a receiver fetches instead of the Invidious ones. */
export interface TicketedStreams {
	manifest?: string;
	media?: string;
}

function withLocal(url: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}local=true`;
}

/**
 * The instance the upstream URL belongs to: where the ticket route forwards
 * it to. A URL that does not parse has no instance, so it gets no ticket.
 */
export function upstreamInstance(url: string): string | undefined {
	try {
		return new URL(url).origin;
	} catch {
		return undefined;
	}
}

/**
 * Builds what a receiver can fetch for one video from an answer of
 * `/api/castTicket`. The server tickets a video by its id, so a video without
 * one gets no streams.
 */
export function ticketedStreams(
	input: TicketedStreamInput,
	tickets: CastTickets | undefined,
	origin: string
): TicketedStreams | null {
	if (!input.videoId || !tickets) return null;

	const streams: TicketedStreams = {};
	if (input.mediaUrl) {
		const instance = upstreamInstance(input.mediaUrl);
		if (instance) {
			streams.media = ticketedMediaUrl(origin, withLocal(input.mediaUrl), instance, tickets.media);
		}
	}
	if (input.manifestUrl && tickets.manifest) {
		streams.manifest = ticketedManifestUrl(origin, input.manifestUrl, tickets.manifest);
	}

	return streams.manifest || streams.media ? streams : null;
}

let cached: CastTicketResponse | null | undefined;

/**
 * The address the app reaches this server on: empty for the hosted instance
 * itself, the remote backend's URL when the app is pointed at one.
 */
export function configureCastTickets(url: string) {
	backendUrl = url;
	cached = undefined;
}

async function mintedTickets(): Promise<CastTicketResponse | null> {
	if (cached !== undefined) return cached;

	try {
		const response = await fetch(`${backendUrl}${MINT_URL}`, { cache: 'no-store' });
		if (!response.ok) return null;
		cached = readCastTicketResponse(await response.json());
	} catch {
		return null;
	}

	return cached;
}

/**
 * The cast source for a video on an instance that requires auth: its ticketed
 * media file, or its ticketed DASH manifest. `null` when it has neither — such
 * a video plays only inside the app.
 */
export async function getTicketedCastableSource(
	input: TicketedStreamInput
): Promise<CastableSource | null> {
	if (!input.videoId) return null;

	const answer = await mintedTickets();
	if (!answer) return null;

	const streams = ticketedStreams(input, answer.video[input.videoId], answer.origin);
	if (!streams) return null;
	if (streams.media) {
		return {
			url: streams.media,
			mimeType: /\/api\/manifest\/hls|\/latest_version/i.test(streams.media)
				? 'application/vnd.apple.mpegurl'
				: 'video/mp4'
		};
	}
	return { url: streams.manifest as string, mimeType: 'application/dash+xml' };
}

/** Drops the ticketed streams, so the next cast is built from fresh tickets. */
export function invalidateCastTickets() {
	cached = undefined;
}
