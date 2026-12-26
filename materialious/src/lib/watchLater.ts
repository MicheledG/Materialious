// Watch later, as the native app has it: neither Invidious nor Materialious has such a list, so it
// is an ordinary private playlist titled "Watch later", made the first time something is saved.
import {
	addPlaylistVideo,
	getPersonalPlaylists,
	postPersonalPlaylist,
	refreshPersonalPlaylists
} from '#lib/api/index';
import type { PlaylistPage } from '#lib/api/model';
import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
import { get } from 'svelte/store';
import { WATCH_LATER_TITLE, findWatchLater, watchLaterProvider } from '#lib/watchLaterList';

export function canSaveToWatchLater(): boolean {
	return (
		(!!get(rawMasterKeyStore) && isMaterialiousAccountActive()) ||
		(!!get(invidiousAuthStore) && !isYTBackend())
	);
}

/** Saves the video to Watch later, making the list first when there is none. Returns the list. */
export async function saveToWatchLater(videoId: string): Promise<PlaylistPage | undefined> {
	let list = findWatchLater(await refreshPersonalPlaylists());
	if (!list) {
		const provider = watchLaterProvider(
			!!get(rawMasterKeyStore) && isMaterialiousAccountActive(),
			!!get(invidiousAuthStore) && !isYTBackend()
		);
		if (!provider) return undefined;
		await postPersonalPlaylist(WATCH_LATER_TITLE, 'private', {}, provider);
		list = findWatchLater(await getPersonalPlaylists());
		if (!list) return undefined;
	}
	await addPlaylistVideo(list.playlistId, videoId);
	return list;
}
