import { error, json } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';
import { lookupPlainPlayer } from '#lib/server/youtube/plainPlayerService';

const zRequest = z.object({ videoId: z.string().regex(/^[\w-]{11}$/) });

// Asks YouTube for a video through the plain-URL clients and answers with its
// stream formats, or `{ source: 'sabr', reason }` when the page should play it
// over SABR as before. Authenticated like `/api/poToken`.
// docs/PLAYBACK-CLIENTS.md
export async function POST({ request, locals }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'Invalid request');
	}
	const parsed = zRequest.safeParse(body);
	if (!parsed.success) throw error(400, 'Invalid request');

	const result = await lookupPlainPlayer(parsed.data.videoId);
	return json(result, { headers: { 'Cache-Control': 'no-store' } });
}
