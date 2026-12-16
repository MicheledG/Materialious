import { getWatchPage, getWatchPlayer } from '#lib/watch';
import { startupBegin } from '#lib/startupTiming';

export function load({ params, url }) {
	const videoId = params.slug;
	startupBegin(videoId);
	if (!import.meta.env.TIZEN_BUILD) {
		// The player chunk starts with the navigation, after the page chrome (the root layout starts
		// that one, src/lib/newui/preload.ts). The network is idle while the page's own chunks run,
		// so the player (Shaka, 300 KB over the wire) is fetched in those gaps.
		void import('#lib/components/player/Player.svelte');
	}
	const page = getWatchPage(videoId, url, { progressive: true });

	return {
		streamed: {
			page,
			player: getWatchPlayer(videoId, url, page)
		}
	};
}
