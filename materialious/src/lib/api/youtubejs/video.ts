import { androidPoTokenMinter } from '#lib/android/youtube/minter';
import type {
	AdaptiveFormats,
	Captions,
	Image,
	StoryBoard,
	Thumbnail,
	VideoBase,
	VideoPlay
} from '#lib/api/model';
import { Capacitor } from '@capacitor/core';
import type { Types } from 'youtubei.js';
import { Innertube, Utils, YT, YTNodes, Platform } from 'youtubei.js';
import { getInnertube } from '.';
import { isUnrestrictedPlatform } from '#lib/backend';
import { webPoTokenMinter } from '#lib/web/youtube/minter';
import { browserMintSupported, browserPoTokenMinter } from '#lib/web/youtube/browserMinter';
import { mintOrder, mintWithFallback, parseMinterPreference } from '#lib/web/youtube/mintSelection';
import { associateAvatar } from '#lib/thumbnail';
import { removeUnsupportedSabrFormats } from '#lib/player/sabr/formats';
import {
	classifyPlayerResponse,
	fetchPlayerResponseWithRetry,
	rawPlayerData
} from '#lib/player/sabr/playerResponseRetry';
import { recommendationVideosOf } from './related';
import { pageObjectUrl } from '#lib/player/proxiedFetch';
import { askPlain, plainPlaybackFrom, reportPlain, type PlainAnswer } from '#lib/player/plain';
import { originalAudioLanguage } from '#lib/player/plain/dash';
import { isBotWall } from '#lib/youtube/botWall';
import { evalPlayerScript } from './lowerScript';

Platform.shim.eval = async (data: Types.BuildScriptResult) => evalPlayerScript(data.output);

export interface VideoIntermediate {
	innertube: Innertube;
	video: YT.VideoInfo;
	clientPlaybackNonce: string;
	rawPlayerResponse: import('youtubei.js').ApiResponse;
	authorThumbnails: Image[];
	descString: string;
	recommendedVideos: VideoBase[];
	storyboard: StoryBoard[];
	/** What the backend's plain clients said, asked before this page's own /player. */
	plainAnswer?: PlainAnswer;
}

const videoIntermediateCache = new Map<string, VideoIntermediate>();

export async function getVideoPageYTjs(videoId: string): Promise<VideoPlay> {
	if (!isUnrestrictedPlatform()) {
		throw new Error('Platform not supported');
	}

	const innertube = await getInnertube();

	const clientPlaybackNonce = Utils.generateRandomString(16);

	// The plain clients are asked first, before this page's own WEB /player
	// and before any playback token: a walled WEB client (the home address
	// flagged) is exactly when the plain ones are the way through. A live
	// video or a failure answers SABR and the rest goes as it always did.
	const plainAnswer: PlainAnswer = await askPlain(videoId);

	const watchEndpoint = new YTNodes.NavigationEndpoint({ watchEndpoint: { videoId } });
	// YouTube sometimes answers /player without formats or a stream address;
	// asking again, with a fresh request each time, usually gets a real one.
	const rawPlayerResponse = await fetchPlayerResponseWithRetry(
		() =>
			watchEndpoint.call(innertube.actions, {
				contentCheckOk: true,
				racyCheckOk: true,
				playbackContext: {
					contentPlaybackContext: {
						signatureTimestamp: innertube.session.player?.signature_timestamp
					}
				}
			}),
		{ log: (message) => console.warn(`[YouTube.js] ${videoId}: ${message}`) }
	);
	// Told to the backend for its log only: a wall on the WEB client does not
	// pause the plain clients.
	if (isBotWall(rawPlayerData(rawPlayerResponse))) void reportPlain(videoId, 'wall');
	const rawNextResponse = await watchEndpoint.call(innertube.actions, {
		override_endpoint: '/next'
	});
	const video = new YT.VideoInfo(
		[rawPlayerResponse, rawNextResponse],
		innertube.actions,
		clientPlaybackNonce
	);

	if (!video.primary_info || !video.secondary_info) {
		throw new Error('Unable to pull video info from youtube.js');
	}

	const descString = video.secondary_info.description?.toString() || '';

	let authorThumbnails: Image[];
	if (video.basic_info.channel_id) {
		const channel = await innertube.getChannel(video.basic_info.channel_id);
		authorThumbnails = channel.metadata.avatar as Image[];
		await associateAvatar(video.basic_info.channel_id, authorThumbnails);
	} else {
		authorThumbnails = [];
	}

	const recommendedVideos = recommendationVideosOf(video.watch_next_feed);

	const storyboard: StoryBoard[] = [];
	if (video.storyboards && 'boards' in video.storyboards) {
		video.storyboards.boards.forEach((board) => {
			storyboard.push({
				templateUrl: board.template_url,
				url: board.template_url,
				count: board.storyboard_count,
				height: board.thumbnail_height,
				width: board.thumbnail_width,
				interval: board.interval,
				storyboardCount: board.storyboard_count,
				storyboardHeight: board.thumbnail_height,
				storyboardWidth: board.thumbnail_width,
				columns: board.columns,
				rows: board.rows
			});
		});
	}

	const intermediate: VideoIntermediate = {
		innertube,
		video,
		clientPlaybackNonce,
		rawPlayerResponse,
		authorThumbnails,
		descString,
		recommendedVideos,
		storyboard,
		plainAnswer
	};

	videoIntermediateCache.set(videoId, intermediate);

	return {
		type: 'video',
		title: video.primary_info?.title?.toString() || '',
		viewCount: Number(video.basic_info.view_count || 0),
		viewCountText: video.basic_info.view_count?.toString() || '0',
		likeCount: video.basic_info.like_count || 0,
		dislikeCount: 0,
		allowRatings: false,
		rating: 0,
		isListed: 0,
		isFamilyFriendly: video.basic_info.is_family_safe || true,
		genre: video.basic_info.category || '',
		genreUrl: '',
		dashUrl: undefined,
		adaptiveFormats: [],
		formatStreams: [],
		recommendedVideos: recommendedVideos,
		authorThumbnails: authorThumbnails,
		captions: [],
		authorId: video.basic_info.channel_id || '',
		authorUrl: `/channel/${video.basic_info.channel_id}`,
		authorVerified: false,
		description: descString,
		descriptionHtml: video.secondary_info.description?.toHTML() || descString,
		published: 0,
		publishedText: video.primary_info.published?.toString() || '',
		premiereTimestamp: video.basic_info.is_upcoming
			? Math.floor(video.basic_info.start_timestamp?.getTime() || 0 / 1000)
			: undefined,
		hlsUrl: video.streaming_data?.hls_manifest_url || undefined,
		liveNow: video.basic_info.is_live || false,
		premium: (video as any)?.playability_status?.error_screen?.offer_id === 'sponsors_only_video',
		storyboards: storyboard,
		isUpcoming: plainAnswer.source !== 'plain' && video?.playability_status?.status !== 'OK',
		videoId: videoId,
		videoThumbnails: (video.basic_info.thumbnail ?? []) as Thumbnail[],
		author: video.basic_info.author || 'Unknown',
		lengthSeconds:
			video.basic_info.duration ||
			(plainAnswer.source === 'plain' ? (plainAnswer.lengthSeconds ?? 0) : 0),
		subCountText: video.secondary_info.owner?.subscriber_count.text || '',
		keywords: video.basic_info.keywords || [],
		allowedRegions: [],
		ytjs: undefined,
		fallbackPatch: 'youtubejs'
	};
}

function safeLocalStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

const PO_TOKEN_REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

/**
 * Mints a WebPO playback token bound to `contentBinding`, the video ID: a
 * token bound to the session's visitor data was measured to stay pending
 * (stream protection status 2) where this one is accepted at once. Every call
 * runs a fresh BotGuard challenge.
 *
 * Whether YouTube accepts the token is only known from the stream protection
 * status of SABR responses, not from this call succeeding.
 */
export async function mintPoTokenForVideo(
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	let platformMinter: (
		requestKey: string,
		contentBinding: string,
		forceRefresh: boolean
	) => Promise<string>;

	const platform = Capacitor.getPlatform();
	switch (platform) {
		case 'electron':
			platformMinter = window.electronAPI.generatePoToken;
			break;
		case 'android':
			platformMinter = androidPoTokenMinter;
			break;
		default:
			// The backend's JSDOM mint first, the page's own BotGuard when it
			// fails (src/lib/web/youtube/mintSelection.ts).
			platformMinter = async (requestKey, binding, refresh) => {
				const order = mintOrder({
					preference: parseMinterPreference(safeLocalStorage('poTokenMinter')),
					browserSupported: browserMintSupported()
				});
				const { token, kind } = await mintWithFallback(
					order,
					{
						browser: () => browserPoTokenMinter(requestKey, binding),
						server: () => webPoTokenMinter(requestKey, binding, refresh)
					},
					(failed, error) =>
						console.warn('[PoToken] Minter failed', {
							minter: failed,
							error: error instanceof Error ? error.message : String(error)
						})
				);
				console.debug('[PoToken] Minter used', { minter: kind });
				return token;
			};
			break;
	}

	const startedAt = Date.now();
	try {
		const token = await platformMinter(PO_TOKEN_REQUEST_KEY, contentBinding, forceRefresh);
		if (!token) throw new Error('Minted an empty playback token');
		console.debug('[PoToken] Minted playback token', {
			platform,
			forceRefresh,
			durationMs: Date.now() - startedAt
		});
		return token;
	} catch (error) {
		console.warn('[PoToken] Unable to mint playback token', {
			platform,
			forceRefresh,
			durationMs: Date.now() - startedAt,
			error: error instanceof Error ? error.message : String(error)
		});
		throw new Error('Unable to mint a playback token', { cause: error });
	}
}

/**
 * What the player gets for a video that plays over plain streams: the
 * backend's manifest in place of SABR's, with the captions the page's own
 * response lists. The caption addresses still want a playback token, which is
 * the only thing minted here, and a failed mint costs the captions, not the
 * video.
 */
async function plainPlaybackResult(
	videoId: string,
	intermediate: VideoIntermediate,
	plain: { dashUri: string; client: string }
): Promise<Awaited<ReturnType<typeof continueVideoPlayerYTjs>>> {
	const { innertube, clientPlaybackNonce, video, rawPlayerResponse } = intermediate;

	const tracks =
		video.captions?.caption_tracks?.map((track) => ({
			base_url: track.base_url,
			name: track.name?.toString() || '',
			language_code: track.language_code
		})) ?? [];
	if (tracks.length === 0 && intermediate.plainAnswer?.source === 'plain') {
		// A walled WEB response lists none: the plain client's answer does.
		for (const track of intermediate.plainAnswer.captionTracks ?? []) {
			tracks.push({
				base_url: track.baseUrl,
				name: track.name,
				language_code: track.languageCode
			});
		}
	}
	let poToken: string | undefined;
	let poTokenMintedAt: number | undefined;
	if (tracks.length > 0) {
		try {
			poToken = await mintPoTokenForVideo(videoId, false);
			poTokenMintedAt = Date.now();
		} catch {
			console.warn('[Plain] No playback token for the captions', { videoId });
		}
	}

	const captions: Captions[] = tracks.map((caption) => {
		const url = new URL(caption.base_url);
		if (poToken) {
			url.searchParams.set('potc', '1');
			url.searchParams.set('pot', poToken);
		}
		url.searchParams.set('c', innertube.session.context.client.clientName);
		url.searchParams.set('fmt', 'vtt');
		url.searchParams.delete('xosf');
		return {
			label: caption.name,
			language_code: caption.language_code,
			url: url.toString()
		};
	});

	return {
		dashUrl: plain.dashUri,
		adaptiveFormats: [],
		captions,
		hlsUrl: undefined,
		plain: { client: plain.client },
		audioLanguage:
			intermediate.plainAnswer?.source === 'plain'
				? originalAudioLanguage(intermediate.plainAnswer.formats)
				: undefined,
		ytjs: {
			innertube,
			video,
			clientPlaybackNonce,
			rawApiResponse: rawPlayerResponse,
			playbackPoToken: poToken,
			playbackPoTokenMintedAt: poTokenMintedAt
		}
	};
}

export async function continueVideoPlayerYTjs(
	videoId: string,
	refreshPoToken = false
): Promise<{
	dashUrl?: string;
	adaptiveFormats: AdaptiveFormats[];
	captions: Captions[];
	hlsUrl?: string;
	plain?: { client: string };
	audioLanguage?: string;
	ytjs: import('#lib/api/model.js').Ytjs;
}> {
	const intermediate = videoIntermediateCache.get(videoId);
	if (!intermediate) {
		const full = await getVideoYTjs(videoId, refreshPoToken);
		return {
			dashUrl: full.dashUrl,
			adaptiveFormats: full.adaptiveFormats,
			captions: full.captions,
			hlsUrl: full.hlsUrl,
			plain: full.plain,
			audioLanguage: full.audioLanguage,
			ytjs: full.ytjs!
		};
	}

	videoIntermediateCache.delete(videoId);

	const { innertube, clientPlaybackNonce } = intermediate;
	let { video, rawPlayerResponse } = intermediate;

	// The plain answer comes first: it needs nothing from this page's own
	// /player response, which may be walled.
	if (isUnrestrictedPlatform() && intermediate.plainAnswer) {
		const plain = plainPlaybackFrom(
			videoId,
			intermediate.plainAnswer,
			video.basic_info.duration || 0
		);
		if (plain) return plainPlaybackResult(videoId, intermediate, plain);
	}

	// Walled here and no plain answer either: say so now, not after a token
	// mint and a SABR attempt that cannot have a manifest.
	if (isBotWall(rawPlayerData(rawPlayerResponse))) {
		throw new Error(
			video.playability_status?.reason || "Sign in to confirm you're not a bot"
		);
	}

	// WEB can return a playable live response with no DASH/HLS manifests.
	// VISIONOS supplies the live manifests used by the upstream Shaka example.
	if (
		video.basic_info.is_live &&
		!video.streaming_data?.dash_manifest_url &&
		!video.streaming_data?.hls_manifest_url
	) {
		const livePlayerResponse = await innertube.actions.execute('/player', {
			videoId,
			client: 'VISIONOS',
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: innertube.session.player?.signature_timestamp
				}
			}
		});
		const liveVideo = new YT.VideoInfo(
			[livePlayerResponse],
			innertube.actions,
			clientPlaybackNonce
		);
		if (liveVideo.playability_status?.status !== 'OK') {
			throw new Error(liveVideo.playability_status?.reason || 'Live stream is unavailable');
		}
		if (
			!liveVideo.streaming_data?.dash_manifest_url &&
			!liveVideo.streaming_data?.hls_manifest_url
		) {
			throw new Error('No DASH or HLS manifest was provided for this live video');
		}

		video = liveVideo;
		rawPlayerResponse = livePlayerResponse;
	}

	if (
		video.playability_status?.status === 'OK' &&
		!video.streaming_data?.server_abr_streaming_url &&
		!video.streaming_data?.dash_manifest_url &&
		!video.streaming_data?.hls_manifest_url
	) {
		throw new Error('YouTube returned no playable streams for this video');
	}

	const { clientName, clientVersion } = innertube.session.context.client;
	console.debug('[PoToken] Preparing SABR playback', { videoId, clientName, clientVersion });

	// SABR starts only after this token exists, so the first media request
	// already carries an attestation for this video.
	const poToken = await mintPoTokenForVideo(videoId, refreshPoToken);
	const poTokenMintedAt = Date.now();

	let dashUri: string | undefined;

	if (video.streaming_data?.adaptive_formats) {
		video.streaming_data.adaptive_formats = removeUnsupportedSabrFormats(
			video.streaming_data.adaptive_formats
		);
	}

	const adaptiveFormats: AdaptiveFormats[] = [];
	video.streaming_data?.adaptive_formats?.forEach((format) => {
		// A SABR manifest names no stream URL: the SABR adapter fetches the
		// media itself, through the instance's proxy, from the stream address
		// the player response gave.
		adaptiveFormats.push({
			index: format.index_range?.start?.toString() || '',
			bitrate: format.bitrate?.toString() || '',
			init: format.init_range?.start?.toString() || '',
			url: format.url || '',
			itag: format.itag?.toString() || '',
			type: format.mime_type,
			clen: '',
			lmt: '',
			projectionType: 0,
			resolution: format.width && format.height ? `${format.height}p` : undefined,
			size: format.width && format.height ? `${format.width}x${format.height}` : undefined
		});
	});

	// A response with a manifest but no SABR stream (a premiere that has just
	// ended, say) plays through the manifest, as a post-live video does.
	const manifestOnly = classifyPlayerResponse(rawPlayerData(rawPlayerResponse)) === 'manifest';
	const isPostLiveDVR =
		manifestOnly ||
		!!video.basic_info.is_post_live_dvr ||
		(video.basic_info.is_live_content &&
			!!(video.streaming_data?.dash_manifest_url || video.streaming_data?.hls_manifest_url));

	if (video.streaming_data) {
		if (video.basic_info.is_live) {
			dashUri = video.streaming_data.dash_manifest_url
				? `${video.streaming_data.dash_manifest_url}/mpd_version/7`
				: video.streaming_data.hls_manifest_url;
		} else if (isPostLiveDVR) {
			dashUri = video.streaming_data.hls_manifest_url
				? video.streaming_data.hls_manifest_url
				: `${video.streaming_data.dash_manifest_url}/mpd_version/7`;
		} else {
			const manifest = await video.toDash({
				// A SABR manifest names no stream URL: googlevideo fetches the
				// media itself, from the streaming URL the SABR adapter sets.
				url_transformer: (url: URL) => url,
				manifest_options: {
					is_sabr: true,
					include_thumbnails: false
				}
			});
			// An object URL, not `data:`: a page with no origin of its own (the
			// TV app's `file://`) refuses a `data:` manifest.
			dashUri = pageObjectUrl(new Blob([manifest], { type: 'application/dash+xml' }));
		}
	}

	const captions: Captions[] = [];
	video.captions?.caption_tracks?.forEach((caption) => {
		const url = new URL(caption.base_url);

		url.searchParams.set('potc', '1');
		url.searchParams.set('pot', poToken);
		url.searchParams.set('c', innertube.session.context.client.clientName);
		url.searchParams.set('fmt', 'vtt');

		url.searchParams.delete('xosf');

		captions.push({
			label: caption.name?.toString() || '',
			language_code: caption.language_code,
			url: url.toString()
		});
	});

	return {
		dashUrl: dashUri,
		adaptiveFormats,
		captions,
		hlsUrl: video.streaming_data?.hls_manifest_url || undefined,
		ytjs: {
			innertube: innertube,
			video: video,
			clientPlaybackNonce: clientPlaybackNonce,
			rawApiResponse: rawPlayerResponse,
			playbackPoToken: poToken,
			playbackPoTokenMintedAt: poTokenMintedAt
		}
	};
}

/** Names the stage a request failed in: a browser's fetch throws a bare `e`. */
export function reportPlaybackStageError(stage: string, videoId: string, error: unknown): void {
	console.error(`[YouTube.js] ${stage} request failed`, {
		videoId,
		error: error instanceof Error ? error.message : String(error),
		stack: error instanceof Error ? error.stack?.split('\n').slice(0, 4).join(' | ') : undefined
	});
}

export async function getVideoYTjs(videoId: string, refreshPoToken = false): Promise<VideoPlay> {
	const pageVideo = await getVideoPageYTjs(videoId).catch((error: unknown) => {
		reportPlaybackStageError('Page', videoId, error);
		throw error;
	});

	// Playback does not depend on the page's recommendations: a video that is
	// playable must play even if reading its watch page's feed fails.
	let playerData: Awaited<ReturnType<typeof continueVideoPlayerYTjs>>;
	try {
		playerData = await continueVideoPlayerYTjs(videoId, refreshPoToken);
	} catch (error) {
		reportPlaybackStageError('Playback', videoId, error);
		throw error;
	}

	return {
		...pageVideo,
		dashUrl: playerData.dashUrl,
		adaptiveFormats: playerData.adaptiveFormats,
		captions: playerData.captions,
		hlsUrl: playerData.hlsUrl,
		plain: playerData.plain,
		audioLanguage: playerData.audioLanguage,
		ytjs: playerData.ytjs
	};
}
