import { PUBLISHED_VIDEO_ID } from '#lib/player/cast.ts';
import type { CastTickets } from '#lib/player/cast';
import { castTicketKey } from '#lib/server/castTicketKey';
import { mintMediaTicket } from '#lib/server/mediaTicket';
import { isOwnBackend } from '#lib/shared/index';

import { error } from '@sveltejs/kit';

// Mints the tickets that let a device without this user's session — a cast
// receiver, a TV — fetch one video's manifest and media files for a few
// minutes. The answer is per-user and short-lived, so no cache may keep it.

export async function GET({ url, locals }) {
	// Only an instance that gates its proxy needs a ticket: anywhere else a
	// receiver fetches the same files without one.
	if (!isOwnBackend()?.requireAuth) throw error(404, 'Auth not required');
	if (!locals.userId) throw error(401);

	const videoId = url.searchParams.get('videoId') || PUBLISHED_VIDEO_ID;
	const now = Math.floor(Date.now() / 1000);
	const key = castTicketKey();
	const userId = locals.userId;

	const tickets: CastTickets = {
		manifest: mintMediaTicket(key, { videoId, scope: 'manifest', userId }, now),
		// A media file is one of many URLs a manifest names, so it is
		// published under the id that unlocks any video's files.
		media: mintMediaTicket(key, { videoId: PUBLISHED_VIDEO_ID, scope: 'media', userId }, now)
	};

	return Response.json(
		{ origin: url.origin, video: { [videoId]: tickets } },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}
