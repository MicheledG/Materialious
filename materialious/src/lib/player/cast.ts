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

/**
 * The manifest URL for a cast receiver: this server's ticketed route in place
 * of the manifest URL the app plays. The route answers with the manifest, its
 * segment URLs rewritten to ticketed ones, so the receiver asks this server for
 * every byte of the video and nothing else. `u` is the manifest and `o` its
 * instance (the server accepts only configured ones). `ticket` is a bearer credential
 * until it expires; never log it.
 */
export function ticketedManifestUrl(
	origin: string,
	videoId: string,
	manifest: string | URL,
	ticket: string
): string {
	const url = new URL(
		`/api/castMedia/manifest/${encodeURIComponent(videoId)}/${encodeURIComponent(ticket)}`,
		origin
	);
	url.searchParams.set('u', manifest.toString());
	// The route needs the instance the manifest lives on, and refuses without it.
	url.searchParams.set('o', new URL(manifest.toString()).origin);
	return url.href;
}
