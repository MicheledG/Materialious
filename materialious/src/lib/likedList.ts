// Which personal playlist is Liked videos. Pure (no stores), so it runs under `node --test`.
import { LIKED } from './tv/lists.js';

export const LIKED_TITLE = 'Liked videos';

export function findLiked<T extends { playlistId: string; title: string }>(
	playlists: readonly T[]
): T | undefined {
	return playlists.find((list) => LIKED(list.playlistId, list.title));
}
