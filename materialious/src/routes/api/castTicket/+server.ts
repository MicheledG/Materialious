import type { TicketScope } from '#lib/server/castMediaRules';
import { castPolicy, castTicketKey } from '#lib/server/castTicketKey';
import { mintMediaTicket } from '#lib/server/mediaTicket';

import { error } from '@sveltejs/kit';

// Mints the ticket a client needs to let a device without its session — a cast
// receiver, a TV — fetch one video's manifest for a few minutes. The manifest
// route then mints the media ticket for that video's files itself, so a media
// ticket never exists outside a manifest this server served.
//
// A manifest is only served from an instance the operator configured, so the
// ticket names that instance and no other; the client still says which video
// it asks about, as playback does.

const VIDEO_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function POST({ request, locals }) {
	if (!locals.userId) throw error(401);
	if (!castPolicy().instances.length) throw error(404, 'No castable instance is configured');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'Invalid request');
	}
	if (typeof body !== 'object' || body === null) throw error(400, 'Invalid request');
	const { videoId: sentVideoId, instance: sentInstance } = body as Record<string, unknown>;

	// The video id is what the ticket will name, so it is checked here, where
	// it enters the server.
	const videoId = sentVideoId;
	if (typeof videoId !== 'string' || !VIDEO_ID.test(videoId)) throw error(400, 'Invalid request');

	// The instance is optional: the manifest route needs it to know where the
	// manifest lives, and it can only be one the operator configured.
	let instance: string | undefined;
	if (sentInstance !== undefined) {
		if (typeof sentInstance !== 'string') throw error(400, 'Invalid instance');
		let parsed: URL;
		try {
			parsed = new URL(sentInstance);
		} catch {
			throw error(400, 'Invalid instance');
		}
		// `o` must be the configured instance word for word: an instance that
		// lives on the server's own network is fine to configure, and never
		// anything the client names on its own.
		if (!castPolicy().instances.includes(parsed.origin)) throw error(400, 'Invalid instance');
		instance = parsed.origin;
	}

	const scope: TicketScope = 'manifest';
	const ticket = mintMediaTicket(
		castTicketKey(),
		{ videoId, scope, userId: locals.userId },
		Math.floor(Date.now() / 1000)
	);

	// No cache may keep a bearer credential.
	return Response.json({ ticket, instance }, { headers: { 'Cache-Control': 'no-store' } });
}
