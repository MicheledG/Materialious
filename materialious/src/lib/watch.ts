import {
	getComments,
	getPersonalPlaylists,
	getVideoPage,
	getVideoDetails,
	prefetchVideoWatchHistory,
	continueVideoPlayer,
	saveWatchHistory
} from '#lib/api/index';
import { loadEntirePlaylist } from '#lib/playlist';
import {
	deArrowEnabledStore,
	invidiousAuthStore,
	playerProxyVideosStore,
	playerState,
	playerYouTubeEmbedFallback,
	returnYTDislikesInstanceStore,
	returnYtDislikesStore
} from '#lib/store';
import { parseDescription } from '#lib/description';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';
import { getDislikesRYD } from './api/ytd';
import { getDeArrow } from './api/dearrow';
import type { VideoPlay } from './api/model';
import { startupMark } from '#lib/startupTiming';
import { detailsGate, detailsGateClosed } from '#lib/player/detailsGate';

type SearchParamsSource = { searchParams: Pick<URLSearchParams, 'get'> };

export function unavailablePlaybackVideo(videoId: string): VideoPlay | undefined {
	if (!get(playerYouTubeEmbedFallback) || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;
	return {
		type: 'video',
		videoId,
		title: videoId,
		videoThumbnails: [],
		author: '',
		authorId: '',
		authorUrl: '',
		authorVerified: false,
		lengthSeconds: 0,
		viewCountText: '',
		viewCount: 0,
		description: '',
		descriptionHtml: '',
		published: 0,
		publishedText: '',
		liveNow: false,
		premium: false,
		isUpcoming: false,
		keywords: [],
		likeCount: 0,
		dislikeCount: 0,
		rating: 0,
		subCountText: '',
		allowRatings: false,
		isListed: 0,
		isFamilyFriendly: false,
		allowedRegions: [],
		genre: '',
		genreUrl: '',
		adaptiveFormats: [],
		formatStreams: [],
		recommendedVideos: [],
		authorThumbnails: [],
		captions: [],
		playbackUnavailable: true
	};
}

/** The title DeArrow's community gave the video, when it has one worth showing. */
async function withDeArrowTitle(video: VideoPlay): Promise<VideoPlay> {
	if (!get(deArrowEnabledStore)) return video;
	try {
		// The title is an extra: the page (and the player behind it) waits a
		// moment for it, never for a slow DeArrow server.
		const deArrow = await Promise.race([
			getDeArrow(video.videoId, { priority: 'low' }),
			new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 800))
		]);
		for (const title of deArrow.titles) {
			if (title.locked || title.votes > 0 || !title.original) {
				return { ...video, title: title.title.replace('>', '') };
			}
		}
	} catch {
		// Continue regardless of error.
	}
	return video;
}

/**
 * The rest of a page that started from the plain streams alone
 * (`VideoPlay.detailsPending`): the page's own responses, with the watch
 * history entry and DeArrow title that wait for them. A failure leaves the
 * video playing with what the stub knew.
 */
const detailsRequests = new Map<string, ReturnType<typeof completeWatchDetails>>();

/** One request per video: a page opened again before the first one finished shares it. */
function watchDetailsFor(videoId: string, stub: VideoPlay) {
	let request = detailsRequests.get(videoId);
	if (!request) {
		request = completeWatchDetails(videoId, stub);
		detailsRequests.set(videoId, request);
		const forget = () => detailsRequests.delete(videoId);
		request.then(forget, forget);
	}
	return request;
}

async function completeWatchDetails(
	videoId: string,
	stub: VideoPlay
): Promise<{ video: VideoPlay; content: ReturnType<typeof parseDescription> }> {
	let full: VideoPlay | undefined;
	try {
		full = await getVideoDetails(videoId);
	} catch (failure) {
		console.warn('[Watch] The page details did not arrive', {
			videoId,
			error: failure instanceof Error ? failure.message : String(failure)
		});
	}
	if (!full) {
		const video: VideoPlay = { ...stub, title: stub.title || videoId, detailsPending: undefined };
		void saveWatchHistory(video);
		return {
			video,
			content: parseDescription(videoId, '', video.fallbackPatch, video.lengthSeconds)
		};
	}
	const video = await withDeArrowTitle({
		...full,
		lengthSeconds: full.lengthSeconds || stub.lengthSeconds
	});
	void saveWatchHistory(video);
	startupMark(videoId, 'details-ready');
	return {
		video,
		content: parseDescription(
			videoId,
			video.descriptionHtml,
			video.fallbackPatch,
			video.lengthSeconds
		)
	};
}

export async function getWatchPage(
	videoId: string,
	url: SearchParamsSource,
	options: {
		comments?: boolean;
		/** Start from the plain streams and let the page's own responses follow (`streamed.details`). */
		progressive?: boolean;
	} = {}
) {
	const playerStateRetrieved = get(playerState);

	let video: VideoPlay;

	if (playerStateRetrieved && playerStateRetrieved.data.video.videoId === videoId) {
		video = playerStateRetrieved.data.video;
	} else {
		try {
			video = await getVideoPage(
				videoId,
				get(playerProxyVideosStore),
				{ priority: 'high' },
				{ progressive: options.progressive }
			);
		} catch (errorMessage: any) {
			const unavailable = unavailablePlaybackVideo(videoId);
			if (!unavailable) error(500, errorMessage);
			return {
				video: unavailable,
				content: parseDescription(videoId, ''),
				playlistId: url.searchParams.get('playlist'),
				streamed: { comments: null, details: null }
			};
		}
	}

	startupMark(videoId, 'video-page');
	// The player waits for the saved position before it loads: asked now, it is in by then.
	if (options.progressive) prefetchVideoWatchHistory(videoId);

	// A page that is still waiting for its details has no title worth saving
	// or replacing yet: both follow the details.
	const details = video.detailsPending ? watchDetailsFor(videoId, video) : null;
	details?.catch(() => {});
	if (!details) {
		saveWatchHistory(video);
		video = await withDeArrowTitle(video);
	}

	startupMark(videoId, 'watch-page-ready');
	let comments;
	try {
		// The comments need the YouTube.js session too: they wait behind the player's start with the details.
		const fetchComments = () => getComments(videoId, { sort_by: 'top' }, { priority: 'low' });
		comments =
			video.liveNow || options.comments === false
				? null
				: details && detailsGateClosed(videoId)
					? detailsGate(videoId).then(fetchComments)
					: fetchComments();
	} catch {
		comments = null;
	}

	return {
		video: video,
		content: parseDescription(
			video.videoId,
			video.descriptionHtml,
			video.fallbackPatch,
			video.lengthSeconds
		),
		playlistId: url.searchParams.get('playlist'),
		streamed: {
			comments: comments,
			details
		}
	};
}

export async function getWatchPlayer(
	videoId: string,
	url: SearchParamsSource,
	watchPage: ReturnType<typeof getWatchPage>
) {
	const playlistId = url.searchParams.get('playlist');

	// The playlist loads while the video is looked up; the player waits for both.
	const playlistLoaded = playlistId ? loadEntirePlaylist(playlistId) : undefined;
	playlistLoaded?.catch(() => {});

	let personalPlaylists;
	if (get(invidiousAuthStore)) {
		personalPlaylists = getPersonalPlaylists({ priority: 'low' });
		// Consumers handle the failure; unread, it must not surface as an uncaught error.
		personalPlaylists.catch(() => {});
	} else {
		personalPlaylists = null;
	}

	let returnYTDislikes;
	const returnYTDislikesInstance = get(returnYTDislikesInstanceStore);
	if (returnYTDislikesInstance && returnYTDislikesInstance !== '') {
		try {
			returnYTDislikes = get(returnYtDislikesStore)
				? getDislikesRYD(videoId, { priority: 'low' })
				: null;
		} catch {
			// Continue regardless of error
		}
	}

	const { video } = await watchPage;
	const playerData =
		video.ytjs || video.playbackUnavailable ? null : await continueVideoPlayer(videoId);

	await playlistLoaded;

	return {
		playerData,
		personalPlaylists,
		returnYTDislikes,
		playlistId
	};
}

export async function getWatchDetails(
	videoId: string,
	url: SearchParamsSource,
	options: {
		comments?: boolean;
		/**
		 * Start from the plain streams alone: the answer carries `streamed.details` (the rest of the
		 * page, to be merged with `mergeWatchDetails`) and `streamed.captions` (a plain video's
		 * captions, which wait for a playback token), and the video is marked `detailsPending`.
		 */
		progressive?: boolean;
	} = {}
) {
	const watchPage = getWatchPage(videoId, url, options);
	const page = await watchPage;
	const player = await getWatchPlayer(videoId, url, watchPage).catch((error: unknown) => {
		if (!get(playerYouTubeEmbedFallback)) throw error;
		return { playerData: null, personalPlaylists: null, returnYTDislikes: null };
	});

	if (player.playerData) {
		page.video.dashUrl = player.playerData.dashUrl ?? page.video.dashUrl;
		page.video.adaptiveFormats = player.playerData.adaptiveFormats;
		page.video.captions = player.playerData.captions;
		page.video.hlsUrl = player.playerData.hlsUrl ?? page.video.hlsUrl;
		page.video.ytjs = player.playerData.ytjs ?? page.video.ytjs;
		page.video.plain = player.playerData.plain;
		page.video.audioLanguage = player.playerData.audioLanguage;
		// Not written into `page.video`: a caller that holds the video in reactive state would
		// never see a field set on the object it was handed; `streamed.captions` carries it.
		if (!options.progressive) {
			void player.playerData.captionsReady?.then((captions) => {
				page.video.captions = captions;
			});
		}
	}

	return {
		video: page.video,
		content: page.content,
		playlistId: page.playlistId,
		streamed: {
			personalPlaylists: player.personalPlaylists,
			returnYTDislikes: player.returnYTDislikes,
			comments: page.streamed.comments,
			details: page.streamed.details,
			captions: player.playerData?.captionsReady ?? null
		}
	};
}
