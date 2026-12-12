// Which personal playlist is Watch later. Pure (no stores), so it runs under `node --test`.
import { WATCH_LATER } from './tv/lists.js';

export const WATCH_LATER_TITLE = 'Watch later';

export function findWatchLater<T extends { playlistId: string; title: string }>(
	playlists: readonly T[]
): T | undefined {
	return playlists.find((list) => WATCH_LATER(list.playlistId, list.title));
}

/** Where a new Watch later list would live, or nothing when no account can hold one. */
export function watchLaterProvider(
	materialious: boolean,
	invidious: boolean
): 'materialious' | 'invidious' | undefined {
	return materialious ? 'materialious' : invidious ? 'invidious' : undefined;
}
