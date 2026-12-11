import { error, json } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';
import { noteCutOff, noteWall } from '#lib/server/youtube/plainPlayerService';

const zReport = z.object({
	videoId: z.string().regex(/^[\w-]{11}$/),
	// `cutoff`: a plain stream was refused part way, so SABR for this video.
	// `wall`: the page met YouTube's bot wall on its own request.
	kind: z.enum(['cutoff', 'wall'])
});

// What the page saw that the server cannot: a stream cut off mid-playback, or
// the bot wall on a request the page made itself. docs/PLAYBACK-CLIENTS.md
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
	const parsed = zReport.safeParse(body);
	if (!parsed.success) throw error(400, 'Invalid request');

	if (parsed.data.kind === 'cutoff') noteCutOff(parsed.data.videoId);
	else noteWall(parsed.data.videoId);
	return json({ ok: true });
}
