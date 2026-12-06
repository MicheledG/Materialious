// Cast support detection.
//
// A cast receiver fetches the media itself: it does not share the sending
// page's cookies, and it cannot reproduce a SABR session (UMP requests bound
// to this client's PoToken). Only a plain DASH/HLS manifest that any device on
// the network can fetch is castable. This module holds that rule as pure
// functions so it can be tested with plain `node --test`.

export interface CastableSource {
	url: string;
	mimeType: string;
}

export interface CastSourceInput {
	/** The manifest Shaka is loading, or would load, for this video. */
	source?: string | null;
	/** Invidious' HLS manifest for the video (live broadcasts only). */
	hlsUrl?: string | null;
	/** True when the app plays this video through the YouTube.js/SABR path. */
	sabr?: boolean;
}

/** A ticket for one video's media files (`media` scope). */
export interface MediaTicket {
	media: string;
}

/** Tickets for one video: its media files, and optionally its manifest. */
export interface CastTickets extends MediaTicket {
	manifest?: string;
}

// A ticketed manifest names the video in its path. Streams whose video is
// unknown to the ticket are published under this id, which no YouTube video
// has, so it can never be confused with one.
export const PUBLISHED_VIDEO_ID = '_';

const DASH_MIME_TYPE = 'application/dash+xml';
const HLS_MIME_TYPE = 'application/vnd.apple.mpegurl';
const SABR_SCHEME = 'sabr:';

/**
 * True when a receiver that fetches `manifestUrl` on its own gets the same
 * bytes the sending device gets.
 *
 * Refused: anything that is not http(s) (`sabr://`, `data:` inlined
 * manifests), YouTube's `googlevideo` media hosts (signed, session-bound), and
 * Invidious' `?local=true` proxy, which needs the user's cookie (or the
 * Android app's local proxy token) and truncates long segments after 10 s.
 * `local=true` is accepted only when `directlyFetchable`.
 */
export function isReceiverFetchableUrl(
	manifestUrl: string | null | undefined,
	directlyFetchable: boolean
): boolean {
	if (!manifestUrl) return false;
	if (manifestUrl.startsWith(SABR_SCHEME)) return false;

	let url: URL;
	try {
		url = new URL(manifestUrl);
	} catch {
		return false;
	}

	if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
	if (/(^|\.)googlevideo\.com$/.test(url.hostname)) return false;
	if (url.searchParams.getAll('local').includes('true') && !directlyFetchable) return false;

	return true;
}

function castableManifest(
	manifestUrl: string | null | undefined,
	directlyFetchable: boolean
): CastableSource | null {
	if (!isReceiverFetchableUrl(manifestUrl, directlyFetchable)) return null;
	const url = new URL(manifestUrl as string);
	const mimeType = /\.m3u8$/i.test(url.pathname) ? HLS_MIME_TYPE : DASH_MIME_TYPE;
	return { url: url.href, mimeType };
}

/**
 * The URL a cast receiver can play for this video, or `null` when the video
 * can only play inside the app.
 *
 * `source` is the manifest Shaka is given (the companion DASH manifest, a
 * rewritten manifest, or an HLS URL). A live video in Invidious mode falls
 * back to `hlsUrl`, which Invidious serves as a plain manifest.
 *
 * `directlyFetchable` is true only when a device without the user's cookie
 * can fetch the instance's streams as-is: a public Invidious instance, or a
 * companion-hosted instance whose proxy does not require auth.
 */
export function getCastableSource(
	input: CastSourceInput,
	directlyFetchable = false
): CastableSource | null {
	if (input.sabr) return null;
	return castableManifest(input.source, directlyFetchable);
}

/** True when the engine exposes Remote Playback on media elements (`video.remote`). */
export function supportsRemotePlayback(mediaElement: { remote?: unknown } | null | undefined) {
	return typeof (mediaElement?.remote as any)?.prompt === 'function';
}

/**
 * Points a detached media element at `source` so Remote Playback has
 * something to send: the protocol plays the element's `src`, not the
 * MediaSource Shaka fed to it. A ticketed manifest redirects to a file the
 * local element can play, its <source> too.
 */
export function prepareRemotePlayback(
	mediaElement: { src: string } | null | undefined,
	source: CastableSource | null
): boolean {
	if (!mediaElement || !source) return false;
	mediaElement.src = source.url;
	return true;
}

const TICKETED_MEDIA_PATH = '/api/castMedia/media/';

/**
 * True when `source` is this server's ticketed media route, which points the
 * cast at the stream the app is playing instead of the manifest it came from.
 */
export function isTicketedMediaUrl(source: CastableSource | null): boolean {
	if (!source) return false;
	try {
		return new URL(source.url).pathname.startsWith(TICKETED_MEDIA_PATH);
	} catch {
		return false;
	}
}

/**
 * The URL of one of a video's media files for a device without the user's
 * session: this server's ticketed route, carrying the ticket in the path, the
 * upstream URL and the Invidious instance it belongs to. `ticket` is a bearer
 * credential until it expires; never log it.
 */
export function ticketedMediaUrl(
	origin: string,
	upstream: string | URL,
	instance: string | URL,
	ticket: string
): string {
	const url = new URL(
		`${TICKETED_MEDIA_PATH}${PUBLISHED_VIDEO_ID}/${encodeURIComponent(ticket)}`,
		origin
	);
	url.searchParams.set('u', upstream.toString());
	url.searchParams.set('o', instance.toString());
	return url.href;
}

/**
 * The manifest URL for the cast receiver: this server's ticket route in place
 * of the manifest URL. The manifest names segments itself, so the receiver
 * fetches those where the manifest says, without a credential.
 */
export function ticketedManifestUrl(
	origin: string,
	manifest: string | URL,
	ticket: string
): string {
	const url = new URL(
		`/api/castMedia/manifest/${PUBLISHED_VIDEO_ID}/${encodeURIComponent(ticket)}`,
		origin
	);
	url.searchParams.set('u', manifest.toString());
	return url.href;
}

/**
 * What the server answers when it mints tickets (`GET /api/castTicket`): the
 * origin to build ticketed URLs on, and a ticket per video id.
 */
export type CastTicketResponse = {
	origin: string;
	video: Record<string, CastTickets>;
};

function readTickets(value: unknown): CastTickets[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry) => {
		if (typeof entry !== 'object' || entry === null) return [];
		const { media, manifest } = entry as Record<string, unknown>;
		if (typeof media !== 'string' || media.length === 0) return [];
		return [
			{
				media,
				...(typeof manifest === 'string' && manifest.length > 0 ? { manifest } : {})
			} as CastTickets
		];
	});
}

/**
 * Reads a server's ticket answer, or returns `null` when it came from a server
 * that does not mint tickets at all.
 */
export function readCastTicketResponse(body: unknown): CastTicketResponse | null {
	if (typeof body !== 'object' || body === null) return null;
	const { origin, video } = body as Record<string, unknown>;
	if (typeof origin !== 'string' || typeof video !== 'object' || video === null) return null;

	const videos: Record<string, CastTickets> = {};
	for (const [videoId, value] of Object.entries(video as Record<string, unknown>)) {
		const [tickets] = readTickets([value]);
		if (tickets) videos[videoId] = tickets;
	}

	return { origin: new URL(origin).origin, video: videos };
}
