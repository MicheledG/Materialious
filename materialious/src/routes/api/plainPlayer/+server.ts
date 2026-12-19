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

	const began = performance.now();
	const result = await lookupPlainPlayer(parsed.data.videoId);
	const took = Math.round(performance.now() - began);
	// What the page or app was told when it is not a plain answer, or when the answer was slow:
	// a "YouTube is checking this connection" seen on a device is otherwise unexplained here.
	// No video id: the watch history is kept encrypted on purpose.
	if (result.source !== 'plain') {
		console.warn(
			`[PlainPlayer] answered sabr: ${result.reason}${result.detail ? ` (${String(result.detail).slice(0, 160)})` : ''}, ${took} ms`
		);
	} else if (took > 5000) {
		console.warn(`[PlainPlayer] slow plain answer from ${result.client}, ${took} ms`);
	}
	return json(result, { headers: { 'Cache-Control': 'no-store' } });
}
