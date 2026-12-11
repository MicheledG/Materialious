import { getWatchPage, getWatchPlayer } from '#lib/watch';
import { startupBegin } from '#lib/startupTiming';

export function load({ params, url }) {
	const videoId = params.slug;
	startupBegin(videoId);
	const page = getWatchPage(videoId, url);

	return {
		streamed: {
			page,
			player: getWatchPlayer(videoId, url, page)
		}
	};
}
