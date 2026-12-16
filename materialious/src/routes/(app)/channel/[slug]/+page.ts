import { getChannel, getChannelContent } from '#lib/api/index';
import type { ChannelContentVideos, ChannelPage, Video } from '#lib/api/model';
import { excludeDuplicateFeeds } from '#lib/feed';
import { localDb } from '#lib/dexie';
import { readChannelSnapshot, saveChannelSnapshot } from '#lib/feed/channelSnapshot';
import { channelCacheStore } from '#lib/store';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

export function load({ params }) {
	const currentChannelCache = get(channelCacheStore);

	if (params.slug in currentChannelCache) {
		getChannelContent(params.slug, {
			type: 'videos'
		})
			.then((channelContent) => {
				if (!('videos' in currentChannelCache[params.slug].displayContent)) return;

				(currentChannelCache[params.slug].displayContent.videos as ChannelContentVideos).videos =
					excludeDuplicateFeeds(
						(currentChannelCache[params.slug].displayContent.videos as ChannelContentVideos).videos,
						(channelContent as ChannelContentVideos).videos
					) as Video[];
			})
			// No network: the page keeps what it already shows.
			.catch(() => undefined);
		return;
	}

	return {
		streamed: {
			details: (async () => {
				let channel;
				let displayContent;

				try {
					channel = await getChannel(params.slug);
					displayContent = await getChannelContent(params.slug, {
						type: 'videos'
					});
				} catch (errorMessage: any) {
					// No network: the last Videos page this account saw for the channel, when there is one.
					const saved = window.indexedDB
						? await readChannelSnapshot<Video, ChannelPage>(localDb.feedSnapshots, params.slug)
						: null;
					if (!saved) error(500, errorMessage);
					channelCacheStore.set({
						...currentChannelCache,
						[params.slug]: {
							channel: saved.channel,
							displayContent: { videos: { videos: saved.videos } }
						}
					});
					return;
				}

				if (window.indexedDB && 'videos' in displayContent)
					void saveChannelSnapshot(
						localDb.feedSnapshots,
						params.slug,
						channel,
						displayContent.videos
					);

				channelCacheStore.set({
					...currentChannelCache,
					[params.slug]: {
						channel: channel,
						displayContent: { videos: displayContent }
					}
				});
			})()
		}
	};
}
