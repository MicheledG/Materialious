import { getFeed } from '#lib/api/index';
import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
import { localDb } from '#lib/dexie';
import { readSubscriptionSnapshot, saveSubscriptionSnapshot } from '#lib/feed/subscriptionSnapshot';
import { authProtected } from '#lib/auth';
import { feedCacheStore, feedLoadingStore } from '#lib/store';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

type supportedVideos = (VideoBase | Video | PlaylistPageVideo)[];

export async function _sortVideosByFavourites(videos: supportedVideos): Promise<supportedVideos> {
	if (!window.indexedDB) return videos;

	const favouritedChannels = (await localDb.favouriteChannels.toArray()).map(
		(channel) => channel.channelId
	);

	if (favouritedChannels.length === 0) {
		return videos;
	}

	const regularVideos: supportedVideos = [];
	const favouriteVideos: supportedVideos = [];

	videos.forEach((video) => {
		if (favouritedChannels.includes(video.authorId)) {
			video.promotedBy = 'favourited';
			favouriteVideos.push(video);
		} else {
			regularVideos.push(video);
		}
	});

	return [...favouriteVideos, ...regularVideos];
}

export async function load() {
	authProtected();

	feedLoadingStore.set(true);

	try {
		const feed = await getFeed(100, 1);
		const videos = await _sortVideosByFavourites([...feed.notifications, ...feed.videos]);
		feedCacheStore.set({ ...get(feedCacheStore), subscription: videos });
		if (window.indexedDB) void saveSubscriptionSnapshot(localDb.feedSnapshots, videos);
	} catch (e) {
		// No network: the last feed this account saw, when there is one.
		const saved = window.indexedDB
			? await readSubscriptionSnapshot<supportedVideos[number]>(localDb.feedSnapshots)
			: null;
		if (!saved) error(500, e instanceof Error ? e.message : String(e));
		feedCacheStore.set({ ...get(feedCacheStore), subscription: saved });
	} finally {
		feedLoadingStore.set(false);
	}
}
