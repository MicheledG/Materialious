import { PUBLISHED_VIDEO_ID } from '#lib/player/cast.ts';
import { isStreamOfVideo, rewriteManifestUrls } from '#lib/server/castMediaRules';
import { castTicketKey } from '#lib/server/castTicketKey';
import { mintMediaTicket, verifyMediaTicket } from '#lib/server/mediaTicket';
import { forwardedHeaders } from '#lib/server/proxyTarget';

import { PUBLIC_PROXY_DISABLED, PUBLIC_REQUIRE_AUTH } from '$app/env/public';

import { error } from '@sveltejs/kit';

// Serves one file of a cast video to a device without a session: the manifest
// the app plays, or a media file that manifest names. The ticket in the path
// was minted for a logged-in user and names the video and what it grants;
// `src/lib/server/mediaTicket.ts` holds the format and the checks. A DASH
// manifest is rewritten as it leaves, so the segment URLs it names are
// ticketed too.
//
// This is not the general proxy: that one's allow-list covers the YouTube API
// hosts, and a ticket must not open them. A ticketed URL reaches the Invidious
// instance the client named — the origin of the manifest it came from — only.

// A manifest is a small document; anything this large is not one.
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;

/**
 * The video id in the path, when one is published there. Files are published
 * under `_` — a ticket carries the video they belong to — or, for a manifest
 * the client asks for by id, under that id.
 */
function ticketVideoId(pathVideoId: string): string | undefined {
	return pathVideoId === PUBLISHED_VIDEO_ID ? undefined : pathVideoId;
}

export async function GET({ request, params }) {
	if (PUBLIC_PROXY_DISABLED === 'true') throw error(404, 'Media route disabled');
	// Only an instance that gates its proxy needs ticketed files.
	if (PUBLIC_REQUIRE_AUTH === 'false') throw error(404, 'Auth not required');

	const scope = params.scope === 'manifest' ? 'manifest' : 'media';
	if (params.scope !== scope) throw error(400, 'Not a file of a video');

	const origin = new URL(request.url).origin;
	const now = Math.floor(Date.now() / 1000);
	const videoId = ticketVideoId(params.videoId);
	const verified = verifyMediaTicket(castTicketKey(), params.ticket, { scope, videoId }, now);
	// One answer for every refusal: a receiver learns nothing about why, and a
	// tampered ticket is indistinguishable from an expired one.
	if (!verified.ok) throw error(403, 'Invalid media ticket');
	const { userId } = verified.claims;

	const params_ = new URL(request.url).searchParams;
	const upstream = params_.get('u');
	const instanceUrl = params_.get('o');
	if (!upstream || !instanceUrl) throw error(400, 'Invalid URL');

	let target: URL;
	let instance: URL;
	try {
		target = new URL(upstream);
		instance = new URL(instanceUrl);
	} catch {
		throw error(400, 'Invalid URL');
	}

	// A manifest's URL does not name its video, so for one only the ticket
	// decides, and its video is the URL's video. A media file is whatever the
	// rewritten manifest says, and carries the video id in its path or `id`.
	if (scope === 'media' && !isStreamOfVideo(target, verified.claims.videoId, instance)) {
		throw error(400, 'Not this video');
	}

	// A media request carries no credentials of ours; the ticket is all the
	// authority there is, and the file is served whole.
	const headers = forwardedHeaders(request.headers);
	headers.delete('authorization');
	headers.delete('cookie');
	if (scope === 'media') headers.set('accept-encoding', 'identity');

	let response: Response;
	try {
		response = await fetch(target, {
			headers,
			// The ticket's expiry, not a timer, bounds a slow media file.
			signal: AbortSignal.timeout(scope === 'manifest' ? 30_000 : 10 * 60_000)
		});
	} catch (err) {
		// Details stay in the server log: echoing connection errors back would
		// let callers probe which hosts are reachable.
		console.warn(`Cast media request to ${target.host} failed: ${(err as Error).toString()}`);
		throw error(502, 'Upstream request failed');
	}

	const responseHeaders = new Headers(response.headers);
	responseHeaders.delete('content-encoding');
	responseHeaders.delete('content-length');
	responseHeaders.delete('set-cookie');
	responseHeaders.set('Content-Security-Policy', "default-src 'none'; sandbox");
	responseHeaders.set('X-Content-Type-Options', 'nosniff');
	// The ticket is in the URL. A private cache may keep the bytes until it
	// expires; a shared one (a reverse proxy) must not, or one viewer's media
	// would be served to whoever guesses a later URL.
	responseHeaders.set('Cache-Control', 'private, max-age=60');

	if (scope === 'manifest' && response.ok) {
		const text = (await response.text()).slice(0, MAX_MANIFEST_BYTES);
		// The segments get their own, media-scoped ticket: a manifest ticket
		// never fetches a stream.
		const media = mintMediaTicket(
			castTicketKey(),
			{ videoId: PUBLISHED_VIDEO_ID, scope: 'media', userId },
			now
		);
		const body = rewriteManifestUrls(
			text,
			target,
			instance,
			origin,
			media,
			verified.claims.videoId
		);
		return new Response(body, { status: response.status, headers: responseHeaders });
	}

	// Range and the validators are answered by the upstream, and its headers
	// say how: they have no connection to the ticket's life.
	responseHeaders.set('Accept-Ranges', response.headers.get('accept-ranges') ?? 'none');
	return new Response(response.body, { status: response.status, headers: responseHeaders });
}
