import { get } from 'svelte/store';
import { getPlaylist } from './api';
import type { PlaylistPage, PlaylistPageVideo } from './api/model';
import { playlistCacheStore } from './store';

/** `fresh` skips the cached copy, for a list of the viewer's that another device may have changed. */
export async function loadEntirePlaylist(
	playlistId: string,
	fresh = false
): Promise<{ videos: PlaylistPageVideo[]; info: PlaylistPage }> {
	const cachedPlaylists = get(playlistCacheStore);
	if (!fresh && playlistId in cachedPlaylists) {
		return cachedPlaylists[playlistId];
	}

	const playlistVideos: PlaylistPageVideo[] = [];
	const ignoreVideos = new Set<string>();
	// Every id a page returned, including the ones filtered out of the list.
	const seenIds = new Set<string>();

	let newPlaylist = await getPlaylist(playlistId, 1);
	if (newPlaylist.getContinuation) {
		const firstPage = newPlaylist;

		newPlaylist.videos.forEach((video) => seenIds.add(video.videoId));
		processVideos(newPlaylist.videos, ignoreVideos, playlistVideos);

		// Each page offers the next only while there is one; follow the chain
		// from the page last fetched, not from the first page again.
		let current = newPlaylist;
		while (current.getContinuation) {
			const continuationResult = await current.getContinuation();
			// A page that adds nothing new would repeat forever.
			const fresh = continuationResult.videos.filter((video) => !seenIds.has(video.videoId));
			if (fresh.length === 0) break;
			fresh.forEach((video) => seenIds.add(video.videoId));

			processVideos(continuationResult.videos, ignoreVideos, playlistVideos);

			current = continuationResult;
		}
		newPlaylist = firstPage;
	} else {
		let page = 1;
		while (true) {
			newPlaylist = await getPlaylist(playlistId, page);

			if (newPlaylist.videos.length === 0) {
				break;
			}

			// A source that ignores the page number (YouTube.js) answers every page
			// with the same videos: stop at the first page that adds none.
			const fresh = newPlaylist.videos.filter((video) => !seenIds.has(video.videoId));
			if (fresh.length === 0) break;
			fresh.forEach((video) => seenIds.add(video.videoId));

			processVideos(newPlaylist.videos, ignoreVideos, playlistVideos);

			page++;
		}
	}

	const combined = { videos: playlistVideos, info: newPlaylist };
	// A fresh read may be of another list than the one being played, whose queue stays.
	if (!fresh) playlistCacheStore.set({ [playlistId]: combined });
	else if (playlistId in get(playlistCacheStore))
		playlistCacheStore.update((cache) => ({ ...cache, [playlistId]: combined }));

	return combined;
}

function processVideos(
	videos: PlaylistPageVideo[],
	ignoreVideos: Set<string>,
	playlistVideos: PlaylistPageVideo[]
) {
	const newVideos = videos.filter((playlistVideo) => {
		playlistVideo.type = 'video';
		return playlistVideo.lengthSeconds > 0 && !ignoreVideos.has(playlistVideo.videoId);
	});

	newVideos.forEach((playlistVideo) => {
		ignoreVideos.add(playlistVideo.videoId);
	});

	playlistVideos.push(...newVideos);
	playlistVideos.sort((a: PlaylistPageVideo, b: PlaylistPageVideo) => a.index - b.index);
}
