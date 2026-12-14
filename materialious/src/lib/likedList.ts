// Which personal playlist is Liked videos. Pure (no stores), so it runs under `node --test`.
import { LIKED } from './tv/lists.js';

export const LIKED_TITLE = 'Liked videos';

export function findLiked<T extends { playlistId: string; title: string }>(
	playlists: readonly T[]
): T | undefined {
	// The native app finds the list by its exact title and nothing else; a list under that title wins,
	// so every device reads and writes the same one. The id and translated titles are a fallback.
	return (
		playlists.find((list) => list.title === LIKED_TITLE) ??
		playlists.find((list) => LIKED(list.playlistId, list.title))
	);
}
