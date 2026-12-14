import { error, json } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';
import { isChannelId } from '#lib/server/youtube/shorts';
import { channelShorts } from '#lib/server/youtube/shortsService';

// A channel's Shorts, for the day Invidious cannot parse the tab. Shaped like
// Invidious's own answer: `{ videos, continuation? }`. Remembered for 30 minutes.
export async function GET({ params, url, locals }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) throw error(401);
	if (!isChannelId(params.channelId)) throw error(400, 'Invalid channel');
	const continuation = url.searchParams.get('continuation') ?? undefined;
	if (continuation && continuation.length > 4000) throw error(400, 'Invalid request');
	try {
		return json(await channelShorts(params.channelId, continuation), {
			headers: { 'Cache-Control': 'private, max-age=1800' }
		});
	} catch {
		throw error(502, 'YouTube did not answer');
	}
}
