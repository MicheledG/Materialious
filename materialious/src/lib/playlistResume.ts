import { getWatchHistory } from '#lib/api/index';
import type { VideoWatchHistory } from '#lib/api/model';

// The ids travel in the address of the request, so a long list goes in parts.
const HISTORY_IDS = 100;

/** The video of a playlist watched last, or none: also when the history cannot be read. */
export async function lastWatchedOf(videoIds: string[]): Promise<string | undefined> {
	let last: VideoWatchHistory | undefined;
	try {
		for (let at = 0; at < videoIds.length; at += HISTORY_IDS) {
			// Each answer is newest first.
			const [newest] = await getWatchHistory({ videoIds: videoIds.slice(at, at + HISTORY_IDS) });
			if (newest && (!last || newest.watched > last.watched)) last = newest;
		}
	} catch {
		// Playing starts from the first video then.
	}
	return last?.videoId;
}
