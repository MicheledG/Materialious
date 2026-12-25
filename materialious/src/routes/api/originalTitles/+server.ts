import { error, json } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';
import { MAX_IDS, originalTitles } from '#lib/server/youtube/originalTitles';

const zRequest = z.object({
	videoIds: z
		.array(z.string().regex(/^[\w-]{11}$/))
		.min(1)
		.max(MAX_IDS)
});

// The titles the authors of the given videos wrote, by video id; a video YouTube does not name is
// left out. For clients whose lists come from Invidious. Authenticated like `/api/plainPlayer`.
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

	return json(
		{ titles: await originalTitles.of(parsed.data.videoIds) },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}
