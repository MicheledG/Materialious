import {
	checkCastRequest,
	looksLikeManifest,
	rewriteManifestUrls
} from '#lib/server/castMediaRules';
import { castPolicy, castTicketKey } from '#lib/server/castTicketKey';
import { mintMediaTicket, verifyMediaTicket } from '#lib/server/mediaTicket';
import { forwardedHeaders } from '#lib/server/proxyTarget';

import { PUBLIC_PROXY_DISABLED, PUBLIC_REQUIRE_AUTH } from '$app/env/public';

import { error } from '@sveltejs/kit';

// Serves one file of a cast video to a device without a session: the manifest
// the app plays, or a media file that manifest names. The ticket in the path
// was minted for a logged-in user and names the video and what it grants;
// `src/lib/server/mediaTicket.ts` holds the format and
// `src/lib/server/castMediaRules.ts` the rules.
//
// The ticket replaces the session check and nothing else. The upstream is the
// origin the ticket's request names in `o`, which must be an instance this
// server is configured for; the URL must be that video's file on it, and a
// manifest can only be its manifest endpoint. Redirects are followed for a
// manifest and for media files that end up being one, and never leave the
// instance.

// A manifest is a small document; anything this large is not one.
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** One refusal for every reason: a receiver learns nothing about why. */
function refuse(): never {
	throw error(403, 'Invalid media ticket');
}

export async function GET({ request, params }) {
	if (PUBLIC_PROXY_DISABLED === 'true') throw error(404, 'Media route disabled');
	// Only an instance that gates its proxy needs ticketed files.
	if (PUBLIC_REQUIRE_AUTH === 'false') throw error(404, 'Auth not required');

	const scope = params.scope === 'manifest' ? 'manifest' : 'media';
	if (params.scope !== scope) refuse();

	const now = Math.floor(Date.now() / 1000);
	const verified = verifyMediaTicket(castTicketKey(), params.ticket, { scope }, now);
	if (!verified.ok) refuse();

	// The video in the path is the one the ticket must grant: a media file is
	// one of many URLs a manifest names, so it is published under the ticket's
	// own video, and a manifest under the video it belongs to.
	const pathVideoId = params.videoId;
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(pathVideoId) || pathVideoId !== verified.claims.videoId) {
		refuse();
	}
	const { userId } = verified.claims;

	const search = new URL(request.url).searchParams;
	const upstream = search.get('u');
	const instanceOrigin = search.get('o');
	if (!upstream || !instanceOrigin) refuse();

	let target: URL;
	let instance: URL;
	try {
		target = new URL(upstream);
		instance = new URL(instanceOrigin);
	} catch {
		refuse();
	}

	// `o` is the instance a ticket holder says the file is on. It is trusted
	// only as far as it is one this server was configured for, and never
	// inside its own network.
	const policy = castPolicy();
	if (!policy.instances.includes(instance.origin)) refuse();

	const ticketVideoId = verified.claims.videoId;
	const allowed = (url: URL, isRedirect: boolean) =>
		checkCastRequest({
			scope,
			ticketVideoId,
			target: url,
			instance,
			// The manifest scope asks for the manifest; a redirect may turn a
			// media request into one, which is how a segment can 302 to a
			// fresh `.mpd`/`.m3u8` on the same instance.
			allowManifests: scope === 'manifest' || isRedirect
		});

	if (!allowed(target, false)) refuse();

	// A media request carries no credentials of ours; the ticket is all the
	// authority there is, and the file is served whole.
	const headers = forwardedHeaders(request.headers);
	headers.delete('authorization');
	headers.delete('cookie');
	if (scope === 'media') headers.set('accept-encoding', 'identity');

	let response: Response;
	try {
		for (let redirects = 0; ; redirects++) {
			response = await fetch(target, {
				headers,
				redirect: 'manual',
				// The ticket's expiry, not a timer, bounds a slow media file.
				signal: AbortSignal.timeout(scope === 'manifest' ? 30_000 : 10 * 60_000)
			});

			const location = response.headers.get('location');
			if (response.status < 300 || response.status >= 400 || !location) break;
			await response.body?.cancel();
			if (redirects >= MAX_REDIRECTS) throw new Error('Too many redirects');

			const next = new URL(location, target);
			if (next.origin !== instance.origin) throw new Error('Redirect leaves the instance');
			if (!allowed(next, true)) throw new Error('Redirect is not this video');
			target = next;
		}
	} catch (err) {
		// The URL is not logged: it names the media, and a ticket is in it for
		// the manifest. Only the instance, which is configured, is.
		console.warn(`Cast media request to ${instance.host} failed: ${(err as Error).toString()}`);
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

	if (response.ok && (scope === 'manifest' || looksLikeManifest(target))) {
		const text = (await response.text()).slice(0, MAX_MANIFEST_BYTES);
		const media = mintMediaTicket(
			castTicketKey(),
			{ videoId: ticketVideoId, scope: 'media', userId },
			now
		);
		const body = rewriteManifestUrls(
			text,
			target,
			instance,
			new URL(request.url).origin,
			media,
			ticketVideoId
		);
		return new Response(body, { status: response.status, headers: responseHeaders });
	}

	// Range and the validators are answered by the upstream, and its headers
	// say how: they have no connection to the ticket's life.
	responseHeaders.set('Accept-Ranges', response.headers.get('accept-ranges') ?? 'none');
	return new Response(response.body, { status: response.status, headers: responseHeaders });
}
