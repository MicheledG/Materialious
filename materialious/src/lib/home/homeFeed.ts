// Home's data: the recommender wired to the API, and the hide actions wired to the stores.
import { get } from 'svelte/store';
import { getPopular, getTrending, getVideoPage, getWatchHistory } from '#lib/api/index';
import type { VideoBase } from '#lib/api/model';
import { homeHiddenChannelsStore, homeHiddenVideosStore } from '#lib/store';
import {
	addHiddenChannel,
	addHiddenVideo,
	removeHiddenChannel,
	removeHiddenVideo
} from './homeHidden';
import { createHomeRecommender, type RecommendedVideo } from './homeRecommender';
import { noSignals, type RankSignals } from './homeRanker';

type Related = Partial<VideoBase & { published: number; liveNow: boolean; isUpcoming: boolean }>;

/** The full items of the recommendations, by id: the ranker works on ids, the cards need the rest. */
export const recommendedItems = new Map<string, VideoBase>();

function recommended(list: readonly Related[]): RecommendedVideo[] {
	return list
		.filter((v) => !!v.videoId)
		.map((v) => {
			recommendedItems.set(v.videoId as string, v as VideoBase);
			return v;
		})
		.map((v) => ({
			videoId: v.videoId as string,
			authorId: v.authorId ?? '',
			published: typeof v.published === 'number' ? v.published : 0,
			lengthSeconds: v.lengthSeconds,
			isShort:
				v.type === 'shortVideo' && (v.lengthSeconds ?? 0) > 0 && (v.lengthSeconds ?? 0) <= 60,
			isLive: v.liveNow === true || v.isUpcoming === true
		}));
}

export const homeRecommender = createHomeRecommender({
	history: async () =>
		(await getWatchHistory()).map((entry) => ({
			videoId: entry.videoId,
			watched: new Date(entry.watched).getTime(),
			lengthSeconds: entry.lengthSeconds,
			progress: entry.progress
		})),
	related: async (videoId) => recommended((await getVideoPage(videoId)).recommendedVideos ?? []),
	popular: async () => recommended(await getPopular()),
	trending: async () => recommended(await getTrending())
});

export function hiddenSignals(
	base: { watched: Set<string>; seen: Set<string> } | undefined,
	hiddenVideos: readonly string[],
	hiddenChannels: readonly string[]
): RankSignals {
	return {
		...noSignals(),
		watched: base?.watched ?? new Set(),
		seen: base?.seen ?? new Set(),
		hiddenVideos: new Set(hiddenVideos),
		hiddenChannels: new Set(hiddenChannels)
	};
}

export function hideVideo(videoId: string): () => void {
	homeHiddenVideosStore.update((list) => addHiddenVideo(list, videoId));
	return () => homeHiddenVideosStore.update((list) => removeHiddenVideo(list, videoId));
}

export function hideChannel(channelId: string): () => void {
	homeHiddenChannelsStore.update((list) => addHiddenChannel(list, channelId));
	return () => homeHiddenChannelsStore.update((list) => removeHiddenChannel(list, channelId));
}

export function resetHiddenChannels(): void {
	homeHiddenChannelsStore.set([]);
}

export function hiddenChannelCount(): number {
	return get(homeHiddenChannelsStore).length;
}
