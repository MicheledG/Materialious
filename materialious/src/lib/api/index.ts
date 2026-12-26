import {
	addPlaylistVideoBackend,
	deletePersonalPlaylistBackend,
	getPersonalPlaylistsBackend,
	getPlaylistBackend,
	isMaterialiousPlaylist,
	postPersonalPlaylistBackend,
	removePlaylistVideoBackend
} from './backend/playlist';
import { get } from 'svelte/store';
import {
	invidiousAuthStore,
	personalPlaylistsCacheStore,
	playlistCacheStore,
	playerYouTubeEmbedFallback,
	playerYouTubeJsAlways,
	watchHistoryEnabledStore
} from '../store';
import type {
	ChannelPage,
	Comments,
	Feed,
	PlaylistPage,
	PlaylistPageVideo,
	ResolvedUrl,
	SearchSuggestion,
	Subscription,
	Video,
	VideoBase,
	VideoPlay,
	SearchOptions,
	SearchResults,
	CommentsOptions,
	ChannelOptions,
	ChannelContent,
	VideoWatchHistory
} from './model';
import { commentsSetDefaults, searchSetDefaults, useEngineFallback } from './misc';
import {
	isMaterialiousAccountActive,
	isUnrestrictedPlatform,
	isYTBackend,
	subscriptionsFromInvidious
} from '#lib/backend';
import {
	buildDownloadURL,
	getDownloadFormatsElectron,
	isElectron,
	startElectronDownload,
	startWebDownload
} from './youtubejs/download';
import type { AvailableFormats, DownloadResult, DownloadSelection } from './youtubejs/download';
import { getDownloadFormatsAndroid, startAndroidDownload } from '#lib/android/download';
import { Capacitor } from '@capacitor/core';
import {
	getCompanionFormats,
	isCompanionAvailable,
	startCompanionDownload
} from './invidious/download';
import { isOwnBackend } from '#lib/shared/index';
import {
	amSubscribedBackend,
	deleteUnsubscribeBackend,
	getSubscriptionsBackend,
	postSubscribeBackend
} from './backend/subscriptions';
import {
	getFeedInvidious,
	getPopularInvidious,
	getSubscriptionsInvidious,
	getTrendingInvidious
} from './invidious/feed';
import { getResolveUrlInvidious } from './invidious/misc';
import { getVideoInvidious } from './invidious/video';
import { getCommentsInvidious } from './invidious/comments';
import {
	getChannelContentInvidious,
	getChannelInvidious,
	searchChannelContentInvidious
} from './invidious/channel';
import { getSearchSuggestionsInvidious } from './invidious/searchSuggestions';
import { getHashtagInvidious } from './invidious/hashtag';
import { getSearchInvidious } from './invidious/search';
import { notificationsMarkAsReadInvidious } from './invidious/notifcations';
import {
	amSubscribedInvidious,
	deleteUnsubscribeInvidious,
	postSubscribeInvidious
} from './invidious/subscribe';
import { postHistoryInvidious } from './invidious/history';
import {
	addPlaylistVideoInvidious,
	deletePersonalPlaylistInvidious,
	findPlaylistVideoEntriesInvidious,
	getPersonalPlaylistsInvidious,
	getPlaylistInvidious,
	postPersonalPlaylistInvidious,
	removePlaylistVideoInvidious
} from './invidious/playlist';
import {
	deleteWatchHistoryBackend,
	deleteWatchHistoryItemBackend,
	getVideoWatchHistoryBackend,
	getWatchHistoryBackend,
	saveWatchHistoryBackend,
	updateWatchHistoryBackend
} from './backend/history';
import { localDb } from '#lib/dexie';
import { getBestThumbnail } from '#lib/images';
import type { ThumbnailVideo } from '#lib/thumbnail';
import { backendFetch } from './backend/request';
import { getChannelShortsFallback } from './backend/shorts';

export async function getPopular(fetchOptions?: RequestInit): Promise<Video[]> {
	// Doesn't exist in YTjs.
	if (isYTBackend()) {
		return [];
	}

	return getPopularInvidious(fetchOptions);
}

export async function getTrending(fetchOptions?: RequestInit): Promise<Video[]> {
	// Doesn't exist in YTjs.
	if (isYTBackend()) {
		return [];
	}

	return getTrendingInvidious(fetchOptions);
}

export async function getResolveUrl(url: string): Promise<ResolvedUrl> {
	if (isYTBackend() || useEngineFallback('ResolveUrl')) {
		return (await import('./youtubejs/misc')).getResolveUrlYTjs(url);
	}

	return getResolveUrlInvidious(url);
}

export async function getVideo(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit,
	tryLocalPlayback = false
): Promise<VideoPlay> {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return (await import('#lib/api/youtubejs/video')).getVideoYTjs(videoId);
	}

	return getVideoInvidious(videoId, local, fetchOptions, tryLocalPlayback);
}

export async function getVideoPage(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit,
	options: { progressive?: boolean } = {}
): Promise<VideoPlay> {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return (await import('#lib/api/youtubejs/video')).getVideoPageYTjs(videoId, options);
	}

	return getVideoInvidious(videoId, local, fetchOptions, get(playerYouTubeEmbedFallback));
}

/** The videos related to one, without looking up how to play it where the backend allows that. */
export async function getRelatedVideos(videoId: string): Promise<VideoBase[]> {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return (await import('#lib/api/youtubejs/related')).getRelatedYTjs(videoId);
	}

	return (await getVideoPage(videoId)).recommendedVideos ?? [];
}

/** The rest of a page that `getVideoPage` answered with `detailsPending`; taken once. */
export async function getVideoDetails(videoId: string): Promise<VideoPlay | undefined> {
	return (await import('#lib/api/youtubejs/video')).takeVideoDetailsYTjs(videoId);
}

export async function continueVideoPlayer(videoId: string) {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return (await import('#lib/api/youtubejs/video')).continueVideoPlayerYTjs(videoId);
	}

	return null;
}

export async function getComments(
	videoId: string,
	options: CommentsOptions,
	fetchOptions?: RequestInit
): Promise<Comments> {
	commentsSetDefaults(options);

	if (isYTBackend() || useEngineFallback('Comments')) {
		return (await import('./youtubejs/comments')).getCommentsYTjs(videoId, options);
	}

	return getCommentsInvidious(videoId, options, fetchOptions);
}

export async function getChannel(
	channelId: string,
	fetchOptions?: RequestInit
): Promise<ChannelPage> {
	if (isYTBackend() || useEngineFallback('Channel')) {
		return (await import('./youtubejs/channel')).getChannelYTjs(channelId);
	}

	return getChannelInvidious(channelId, fetchOptions);
}

export async function getChannelContent(
	channelId: string,
	options: ChannelOptions,
	fetchOptions?: RequestInit
): Promise<ChannelContent> {
	if (typeof options.type === 'undefined') options.type = 'videos';

	if (isYTBackend() || useEngineFallback('ChannelContent')) {
		if (options.type !== 'shorts')
			return (await import('./youtubejs/channel')).getChannelContentYTjs(channelId, options);
		// YouTube.js does not parse every Shorts item YouTube sends; this server's own route does.
		let content: ChannelContent | undefined;
		let failure: unknown;
		try {
			content = await (
				await import('./youtubejs/channel')
			).getChannelContentYTjs(channelId, options);
		} catch (error) {
			failure = error;
		}
		if (!content || !('videos' in content) || !content.videos?.length) {
			const fallback = await getChannelShortsFallback(channelId, options.continuation);
			if (fallback) return fallback as unknown as ChannelContent;
		}
		if (content) return content;
		throw failure;
	}

	const content = await getChannelContentInvidious(channelId, options, fetchOptions);
	// Invidious answers the Shorts tab with items it could not parse (all dropped above).
	if (options.type === 'shorts' && !content.videos?.length) {
		const fallback = await getChannelShortsFallback(channelId, options.continuation);
		if (fallback) return fallback as unknown as ChannelContent;
	}
	return content;
}

export async function searchChannelContent(
	channelId: string,
	search: string,
	fetchOptions?: RequestInit
): Promise<Video[]> {
	// Not Implemented in YTjs
	if (isYTBackend()) {
		return [];
	}

	return searchChannelContentInvidious(channelId, search, fetchOptions);
}

export async function getSearchSuggestions(
	search: string,
	fetchOptions?: RequestInit
): Promise<SearchSuggestion> {
	if (isYTBackend() || useEngineFallback('SearchSuggestions')) {
		return (await import('./youtubejs/searchSuggestions')).getSearchSuggestionsYTjs(search);
	}

	return getSearchSuggestionsInvidious(search, fetchOptions);
}

export async function getHashtag(tag: string, page: number = 0): Promise<{ results: Video[] }> {
	// TODO: Implement in YTjs
	if (isYTBackend()) return { results: [] };

	return getHashtagInvidious(tag, page);
}

export async function getSearch(
	search: string,
	options: SearchOptions,
	fetchOptions?: RequestInit
): Promise<SearchResults> {
	searchSetDefaults(options);

	if (isYTBackend() || useEngineFallback('Search')) {
		return (await import('./youtubejs/search')).getSearchYTjs(search, options);
	}

	return getSearchInvidious(search, options, fetchOptions);
}

export async function getFeed(
	maxResults: number,
	page: number,
	fetchOptions: RequestInit = {}
): Promise<Feed> {
	if (isYTBackend() && !subscriptionsFromInvidious()) {
		return (await import('./youtubejs/subscriptions')).getFeedYTjs(maxResults, page);
	}

	return getFeedInvidious(maxResults, page, fetchOptions);
}

export async function notificationsMarkAsRead(fetchOptions: RequestInit = {}) {
	// Not support functionality of YTjs
	if (isYTBackend()) return;

	return notificationsMarkAsReadInvidious(fetchOptions);
}

export async function getSubscriptions(fetchOptions: RequestInit = {}): Promise<Subscription[]> {
	if (isYTBackend() && !subscriptionsFromInvidious()) {
		if (isMaterialiousAccountActive()) {
			return (await getSubscriptionsBackend()).map((sub) => {
				return {
					author: sub.channelName,
					authorId: sub.channelId
				};
			});
		}

		return (await import('./youtubejs/subscriptions')).getSubscriptionsYTjs();
	}

	return getSubscriptionsInvidious(fetchOptions);
}

export async function amSubscribed(
	authorId: string,
	fetchOptions: RequestInit = {}
): Promise<boolean> {
	if (isYTBackend() && !subscriptionsFromInvidious()) {
		if (isMaterialiousAccountActive()) {
			return amSubscribedBackend(authorId);
		}

		return (await import('./youtubejs/subscriptions')).amSubscribedYTjs(authorId);
	}

	return amSubscribedInvidious(authorId, fetchOptions);
}

export async function postSubscribe(
	authorId: string,
	authorName: string | undefined = undefined,
	fetchOptions: RequestInit = {}
) {
	if (isYTBackend() && !subscriptionsFromInvidious()) {
		if (isMaterialiousAccountActive()) {
			return postSubscribeBackend(authorId, authorName);
		}

		return (await import('./youtubejs/subscriptions')).postSubscribeYTjs(authorId, authorName);
	}

	return postSubscribeInvidious(authorId, fetchOptions);
}

export async function deleteUnsubscribe(authorId: string, fetchOptions: RequestInit = {}) {
	if (isYTBackend() && !subscriptionsFromInvidious()) {
		// deleteUnsubscribeYTjs still should run
		// as cleans feeds of that channel.
		if (isMaterialiousAccountActive()) {
			await deleteUnsubscribeBackend(authorId);
		}

		return (await import('./youtubejs/subscriptions')).deleteUnsubscribeYTjs(authorId);
	}

	return deleteUnsubscribeInvidious(authorId, fetchOptions);
}

export async function getWatchHistory(
	options: { page?: number; videoIds?: string[]; fetchOptions?: RequestInit } = {
		page: undefined,
		videoIds: undefined,
		fetchOptions: undefined
	}
): Promise<VideoWatchHistory[]> {
	if (!get(watchHistoryEnabledStore)) return [];

	if (isMaterialiousAccountActive()) {
		return getWatchHistoryBackend(options);
	}

	let watchHistory = await localDb.watchHistory.toArray();
	watchHistory.sort((a, b) => b.watched.getTime() - a.watched.getTime());

	if (options.videoIds) {
		watchHistory = watchHistory.filter((item) => options.videoIds?.includes(item.videoId));
	}

	const cullAfter = 1000;
	if (watchHistory.length > cullAfter) {
		const videosToDelete = watchHistory.slice(cullAfter);
		const videoIdsToDelete = videosToDelete.map((video) => video.videoId);
		await localDb.watchHistory.where('videoId').anyOf(videoIdsToDelete).delete();

		// Don't display culled videos.
		watchHistory = watchHistory.slice(0, cullAfter);
	}

	const maxResults = 100;

	// Pages count from 0, as the backend's do; no page is the first one.
	const page = options.page ?? 0;
	const start = page * maxResults;
	const end = start + maxResults;

	watchHistory = watchHistory.slice(start, end);

	return watchHistory;
}

export async function getVideoWatchHistory(
	videoId: string
): Promise<VideoWatchHistory | undefined> {
	if (!get(watchHistoryEnabledStore)) return;

	if (isMaterialiousAccountActive()) {
		return getVideoWatchHistoryBackend(videoId);
	}

	return await localDb.watchHistory.get(videoId);
}

const watchHistoryPrefetched = new Map<
	string,
	{ at: number; request: Promise<VideoWatchHistory | undefined> }
>();
const PREFETCHED_HISTORY_MAX_AGE_MS = 30_000;

/**
 * Asks for the saved position of a video ahead of the player, which waits for
 * it before it loads (a signed-in account's history is a backend round trip).
 */
export function prefetchVideoWatchHistory(videoId: string): void {
	const request = getVideoWatchHistory(videoId);
	request.catch(() => {});
	watchHistoryPrefetched.set(videoId, { at: Date.now(), request });
}

/** The saved position, from the prefetch when one is fresh (it is used once). */
export async function getVideoWatchHistoryPrefetched(
	videoId: string
): Promise<VideoWatchHistory | undefined> {
	const prefetched = watchHistoryPrefetched.get(videoId);
	watchHistoryPrefetched.delete(videoId);
	if (prefetched && Date.now() - prefetched.at < PREFETCHED_HISTORY_MAX_AGE_MS) {
		try {
			return await prefetched.request;
		} catch {
			// Asked again below.
		}
	}
	return getVideoWatchHistory(videoId);
}

export async function deleteWatchHistory() {
	if (isMaterialiousAccountActive()) {
		return deleteWatchHistoryBackend();
	}

	await localDb.watchHistory.clear();
}

export async function deleteWatchHistoryItem(videoId: string) {
	if (isMaterialiousAccountActive()) {
		return deleteWatchHistoryItemBackend(videoId);
	}

	await localDb.watchHistory.delete(videoId);
}

export async function updateWatchHistory(
	videoId: string,
	progress: number,
	fetchOptions: RequestInit = {}
) {
	if (!get(watchHistoryEnabledStore)) return;

	if (isMaterialiousAccountActive()) {
		return updateWatchHistoryBackend(videoId, progress);
	}

	if (get(invidiousAuthStore)) postHistoryInvidious(videoId, fetchOptions);

	await localDb.watchHistory.update(videoId, { progress, watched: new Date() });
}

export async function saveWatchHistory(video: ThumbnailVideo, progress: number = 0) {
	if (!get(watchHistoryEnabledStore)) return;

	if (isMaterialiousAccountActive()) {
		return saveWatchHistoryBackend(video, progress);
	}

	if (await localDb.watchHistory.get(video.videoId)) return;

	await localDb.watchHistory.add({
		author: video.author,
		authorId: video.authorId,
		watched: new Date(),
		lengthSeconds: video.lengthSeconds,
		progress,
		id: video.videoId,
		title: video.title,
		thumbnail:
			'videoThumbnails' in video ? getBestThumbnail(video.videoThumbnails) : video.thumbnail,
		videoId: video.videoId,
		type: 'historyVideo'
	});
}

export async function getPlaylist(
	playlistId: string,
	page: number = 1,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPage> {
	if (isMaterialiousPlaylist(playlistId)) return getPlaylistBackend(playlistId, page, fetchOptions);
	if (isYTBackend() || useEngineFallback('Playlist')) {
		return await (await import('./youtubejs/playlist')).getPlaylistYTjs(playlistId);
	}

	return getPlaylistInvidious(playlistId, page, fetchOptions);
}

let personalPlaylistVersion = 0;

export function invalidatePersonalPlaylists() {
	personalPlaylistVersion++;
	personalPlaylistsCacheStore.set(null);
	playlistCacheStore.set({});
}

/** Whether the account's playlists could be read; when not, a later interaction can ask again. */
export async function ensurePersonalPlaylists(): Promise<boolean> {
	if (get(personalPlaylistsCacheStore)) return true;
	if (!isMaterialiousAccountActive() && (!get(invidiousAuthStore) || isYTBackend())) return true;
	return getPersonalPlaylists({ priority: 'low' }).then(
		() => true,
		() => false
	);
}

export async function getPersonalPlaylists(
	fetchOptions: RequestInit = {},
	retries = 2
): Promise<PlaylistPage[]> {
	const cached = get(personalPlaylistsCacheStore);
	if (cached) return cached;

	const version = personalPlaylistVersion;
	const requests: Promise<PlaylistPage[]>[] = [];
	if (isMaterialiousAccountActive()) requests.push(getPersonalPlaylistsBackend(fetchOptions));
	if (get(invidiousAuthStore) && !isYTBackend()) {
		requests.push(getPersonalPlaylistsInvidious(fetchOptions));
	}
	const results = await Promise.allSettled(requests);
	if (version !== personalPlaylistVersion) {
		// The account changed while the request was out, so its answer belongs to
		// the previous one: ask again for the current account instead of failing
		// every caller that was waiting.
		if (retries > 0) return getPersonalPlaylists(fetchOptions, retries - 1);
		throw new Error('Playlist account changed');
	}
	const successful = results.filter((result) => result.status === 'fulfilled');
	if (requests.length && !successful.length) {
		const failure = results.find((result) => result.status === 'rejected');
		throw failure?.reason;
	}
	const playlists = successful.flatMap((result) => result.value);
	personalPlaylistsCacheStore.set(playlists);
	return playlists;
}

export async function deletePersonalPlaylist(playlistId: string) {
	if (isMaterialiousPlaylist(playlistId)) await deletePersonalPlaylistBackend(playlistId);
	else await deletePersonalPlaylistInvidious(playlistId);
	invalidatePersonalPlaylists();
}

export async function postPersonalPlaylist(
	title: string,
	privacy: 'public' | 'private' | 'unlisted',
	fetchOptions: RequestInit = {},
	provider: 'invidious' | 'materialious' = 'invidious'
) {
	let playlistId: string;
	if (provider === 'materialious') {
		if (privacy !== 'private') throw new Error('Materialious playlists are private');
		playlistId = await postPersonalPlaylistBackend(title, fetchOptions);
	} else playlistId = await postPersonalPlaylistInvidious(title, privacy, fetchOptions);
	invalidatePersonalPlaylists();
	return playlistId;
}

export async function addPlaylistVideo(
	playlistId: string,
	videoId: string,
	fetchOptions: RequestInit = {}
) {
	// A Materialious playlist takes a video as often as it is sent.
	const list = get(personalPlaylistsCacheStore)?.find((entry) => entry.playlistId === playlistId);
	if (list?.videos.some((video) => video.videoId === videoId)) return;
	if (isMaterialiousPlaylist(playlistId)) {
		const video = await getVideo(videoId, false, fetchOptions);
		await addPlaylistVideoBackend(
			playlistId,
			{
				type: 'video',
				videoId,
				title: video.title,
				author: video.author,
				authorId: video.authorId,
				lengthSeconds: video.lengthSeconds,
				videoThumbnails: video.videoThumbnails,
				viewCount: video.viewCount
			},
			fetchOptions
		);
	} else await addPlaylistVideoInvidious(playlistId, videoId, fetchOptions);
	invalidatePersonalPlaylists();
}

// Personal playlists from Invidious only embed their first 100 videos, so a
// video further in is looked up directly before deciding add vs remove.
export async function findPersonalPlaylistVideoEntries(
	playlist: PlaylistPage,
	videoId: string,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPageVideo[]> {
	const entries = playlist.videos.filter((video) => video.videoId === videoId);
	if (
		entries.length > 0 ||
		isMaterialiousPlaylist(playlist.playlistId) ||
		playlist.videoCount <= playlist.videos.length
	)
		return entries;
	return findPlaylistVideoEntriesInvidious(playlist.playlistId, videoId, fetchOptions);
}

export async function removePlaylistVideo(
	playlistId: string,
	indexId: string,
	fetchOptions: RequestInit = {}
) {
	if (isMaterialiousPlaylist(playlistId))
		await removePlaylistVideoBackend(playlistId, indexId, fetchOptions);
	else await removePlaylistVideoInvidious(playlistId, indexId, fetchOptions);
	invalidatePersonalPlaylists();
}

function isAndroid(): boolean {
	return Capacitor.getPlatform() === 'android';
}

export async function getDownloadFormats(video: VideoPlay): Promise<AvailableFormats> {
	if (isAndroid()) {
		return await getDownloadFormatsAndroid(video.videoId);
	}

	if (isElectron()) {
		return await getDownloadFormatsElectron(video.videoId);
	}

	if (isOwnBackend()) {
		const resp = await backendFetch('/api/download/formats', {
			method: 'POST',
			body: JSON.stringify({ videoId: video.videoId }),
			credentials: 'same-origin'
		});

		if (!resp.ok) {
			throw new Error('Failed to fetch download formats');
		}

		return await resp.json();
	}

	if (isCompanionAvailable()) {
		return getCompanionFormats(video);
	}

	throw new Error('Downloads are not supported in this environment');
}

export function isDownloadSupported(): boolean {
	return (
		isAndroid() ||
		isElectron() ||
		// The backend's downloader fetches YouTube itself, through the same
		// proxy as playback: there is no Invidious in a fork build's path.
		isOwnBackend() !== null ||
		isCompanionAvailable()
	);
}

export async function startDownload(
	video: VideoPlay,
	selection: DownloadSelection,
	onProgress?: (progress: number) => void
): Promise<DownloadResult> {
	if (isAndroid()) {
		return await startAndroidDownload(video.videoId, selection, onProgress);
	}

	if (isElectron()) {
		return await startElectronDownload(video.videoId, selection, onProgress);
	}

	if (isOwnBackend()) {
		return await startWebDownload(video.videoId, selection, onProgress);
	}

	if (isCompanionAvailable()) {
		return startCompanionDownload(video, selection);
	}

	throw new Error('Downloads are not supported in this environment');
}

export { buildDownloadURL };
export type { AvailableFormats, DownloadResult, DownloadSelection } from './youtubejs/download';
