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
import { ensurePlayer, getInnertube, signatureTimestamp } from '.';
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
import { askPlain, liveUrlOf, plainPlaybackFrom, reportPlain, type PlainAnswer } from '#lib/player/plain';
import { originalAudioLanguage } from '#lib/player/plain/dash';
import { isBotWall } from '#lib/youtube/botWall';
import { watchMetaOf } from './watchMeta';
import { evalPlayerScript } from './lowerScript';
import { startupMark } from '#lib/startupTiming';
import { isUpcomingAnswer } from '#lib/upcoming';
import { detailsGate } from '#lib/player/detailsGate';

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
	/** The playback token for a plain video's captions, minted while the page loaded. */
	captionToken?: Promise<{ token?: string; mintedAt?: number }>;
}

const videoIntermediateCache = new Map<string, VideoIntermediate>();

export interface VideoPageOptions {
	/**
	 * Answer as soon as the backend's plain streams are in hand, with what the
	 * lookup already knows, and let the page's own `/player` and `/next` follow
	 * (`takeVideoDetailsYTjs`). Only the watch page asks for this: its player
	 * starts from the plain streams, and its metadata fills in as it arrives.
	 */
	progressive?: boolean;
}

/** The playback half of an answer already in hand, for a progressive page (see `VideoPageOptions`). */
const earlyPlaybackCache = new Map<string, PlaybackResult>();
/** The full page of a progressive video, still on its way. */
const pendingDetails = new Map<string, Promise<VideoPlay>>();

type PlaybackResult = Awaited<ReturnType<typeof continueVideoPlayerYTjs>>;
type CaptionTokenRequest = Promise<{ token?: string; mintedAt?: number }>;
/** The client every YouTube.js session of this app is made as. */
const WEB_CLIENT_NAME = 'WEB';
type PlainOk = Extract<PlainAnswer, { source: 'plain' }>;

export async function getVideoPageYTjs(
	videoId: string,
	options: VideoPageOptions = {}
): Promise<VideoPlay> {
	if (!isUnrestrictedPlatform()) {
		throw new Error('Platform not supported');
	}

	// A stale half of an earlier progressive load must not answer this one.
	earlyPlaybackCache.delete(videoId);
	pendingDetails.delete(videoId);

	const clientPlaybackNonce = Utils.generateRandomString(16);

	// The plain clients, this page's own WEB /player and /next are independent
	// of one another, so they are asked together; waiting for each in turn put
	// the sum of their round trips before the first frame. A walled WEB client
	// (the home address flagged) is exactly when the plain ones are the way
	// through; a live video or a failure answers SABR and the rest goes as it
	// always did.
	const plainRequest = askPlain(videoId).then((answer) => {
		startupMark(videoId, 'plain-answer');
		return answer;
	});
	// The captions of a plain video want a playback token, which takes a
	// BotGuard run: it starts as soon as the answer lists captions, while the
	// page's own responses are still on their way.
	const captionToken: CaptionTokenRequest = plainRequest.then(async (answer) => {
		if (answer.source !== 'plain' || !answer.captionTracks?.length) return {};
		try {
			const token = await mintPoTokenForVideo(videoId, false);
			startupMark(videoId, 'caption-token');
			return { token, mintedAt: Date.now() };
		} catch {
			console.warn('[Plain] No playback token for the captions', { videoId });
			return {};
		}
	});

	// The page's own responses, which need a YouTube.js session. Making one
	// analyses the player script (seconds of main thread on a cold cache), so
	// it is a cost of its own: shared by the page and the captions, never made twice.
	const startFull = () => {
		startupMark(videoId, 'details-start');
		const full = loadFullPage(
			videoId,
			clientPlaybackNonce,
			getInnertube(),
			plainRequest,
			captionToken
		);
		full.catch(() => {});
		return full;
	};

	if (options.progressive) {
		// The session is not started before the plain answer is in: when the
		// streams are usable, the player starts first and the session follows
		// its first frame (`detailsGate`), instead of both competing for the
		// main thread. Any other answer starts it now.
		const answer = await plainRequest;
		const plain = answer.source === 'plain' ? plainPlaybackFrom(videoId, answer, 0) : null;
		if (answer.source === 'plain' && plain) {
			earlyPlaybackCache.set(videoId, earlyPlaybackResult(videoId, answer, plain, captionToken));
			const details = detailsGate(videoId)
				.then(startFull)
				.then(({ page, intermediate }) => ({
					...page,
					ytjs: {
						innertube: intermediate.innertube,
						video: intermediate.video,
						clientPlaybackNonce,
						rawApiResponse: intermediate.rawPlayerResponse
					}
				}));
			details.catch(() => {});
			pendingDetails.set(videoId, details);
			startupMark(videoId, 'plain-early');
			return progressiveStub(videoId, answer);
		}
	}

	const full = startFull();
	const { page, intermediate } = await full;
	videoIntermediateCache.set(videoId, intermediate);
	return page;
}

/**
 * The page's own responses of a progressive video (`VideoPageOptions`): the
 * whole page, ready to take the place of the stub. Taken once; undefined for a
 * video that was not answered progressively.
 */
export function takeVideoDetailsYTjs(videoId: string): Promise<VideoPlay> | undefined {
	const details = pendingDetails.get(videoId);
	pendingDetails.delete(videoId);
	return details;
}

/** What a plain answer says of the video, as a page that the page's own responses will complete. */
function progressiveStub(videoId: string, answer: PlainOk): VideoPlay {
	const details = answer.details ?? {};
	return {
		type: 'video',
		videoId,
		title: details.title ?? '',
		videoThumbnails: (details.thumbnails ?? []) as Thumbnail[],
		author: details.author ?? '',
		authorId: details.channelId ?? '',
		authorUrl: details.channelId ? `/channel/${details.channelId}` : '',
		authorVerified: false,
		lengthSeconds: answer.lengthSeconds ?? 0,
		viewCountText: '',
		viewCount: details.viewCount ?? 0,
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
		isFamilyFriendly: true,
		allowedRegions: [],
		genre: '',
		genreUrl: '',
		adaptiveFormats: [],
		formatStreams: [],
		recommendedVideos: [],
		authorThumbnails: [],
		captions: [],
		storyboards: [],
		fallbackPatch: 'youtubejs',
		detailsPending: true
	};
}

/** The page's own `/player` and `/next`, and everything built from them. */
async function loadFullPage(
	videoId: string,
	clientPlaybackNonce: string,
	innertubeRequest: Promise<Innertube>,
	plainRequest: Promise<PlainAnswer>,
	captionToken: CaptionTokenRequest
): Promise<{ page: VideoPlay; intermediate: VideoIntermediate }> {
	const [innertube, plain] = await Promise.all([innertubeRequest, plainRequest]);
	// Plain streams play without this page's own formats: its `/player` is then asked for the
	// metadata alone, once, and the player script is never downloaded.
	// So does a live the backend has the playlist of; a scheduled video has no streams at all.
	const needsStreams =
		plain.source !== 'plain' && !liveUrlOf(plain) && plain.reason !== 'upcoming';

	const watchEndpoint = new YTNodes.NavigationEndpoint({ watchEndpoint: { videoId } });
	// YouTube sometimes answers /player without formats or a stream address;
	// asking again, with a fresh request each time, usually gets a real one.
	const askPlayer = () =>
		watchEndpoint.call(innertube.actions, {
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: signatureTimestamp(innertube)
				}
			}
		});
	const playerRequest = (
		needsStreams
			? ensurePlayer(innertube).then(() =>
					fetchPlayerResponseWithRetry(askPlayer, {
						log: (message) => console.warn(`[YouTube.js] ${videoId}: ${message}`)
					})
				)
			: askPlayer()
	).then((response) => {
		startupMark(videoId, 'player-response');
		// Told to the backend for its log only: a wall on the WEB client does
		// not pause the plain clients.
		if (isBotWall(rawPlayerData(response))) void reportPlain(videoId, 'wall');
		return response;
	});
	const nextRequest = watchEndpoint
		.call(innertube.actions, { override_endpoint: '/next' })
		.then((response) => {
			startupMark(videoId, 'next-response');
			return response;
		});
	const [plainAnswer, rawPlayerResponse, rawNextResponse]: [
		PlainAnswer,
		Awaited<typeof playerRequest>,
		Awaited<typeof nextRequest>
	] = await Promise.all([plainRequest, playerRequest, nextRequest]);
	const video = new YT.VideoInfo(
		[rawPlayerResponse, rawNextResponse],
		innertube.actions,
		clientPlaybackNonce
	);

	if (!video.primary_info || !video.secondary_info) {
		throw new Error('Unable to pull video info from youtube.js');
	}

	const descString = video.secondary_info.description?.toString() || '';
	// A walled /player leaves basic_info empty: the owner row and the primary info of /next fill in.
	const microformat = (
		rawPlayerResponse.data as
			| {
					microformat?: {
						playerMicroformatRenderer?: { publishDate?: string; uploadDate?: string };
					};
			  }
			| undefined
	)?.microformat?.playerMicroformatRenderer;
	const meta = watchMetaOf(video, microformat?.publishDate ?? microformat?.uploadDate);

	// The channel's avatar is in the page's own response: a request for the
	// whole channel page is made only when it is not.
	let authorThumbnails: Image[] = [];
	if (meta.channelId) {
		authorThumbnails = (video.secondary_info.owner?.author?.thumbnails ?? []) as Image[];
		if (authorThumbnails.length === 0) {
			const channel = await innertube.getChannel(meta.channelId);
			authorThumbnails = channel.metadata.avatar as Image[];
		}
		void associateAvatar(meta.channelId, authorThumbnails);
	}

	startupMark(videoId, 'channel');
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
		plainAnswer,
		captionToken
	};

	startupMark(videoId, 'page-ready');

	// This page's own response may be walled where the backend's answer is not.
	const liveUrl = liveUrlOf(plainAnswer);
	const scheduled = plainAnswer.source === 'sabr' && plainAnswer.reason === 'upcoming';
	const isUpcoming =
		!liveUrl &&
		(scheduled ||
			isUpcomingAnswer(video.basic_info.is_upcoming, video.playability_status?.status));
	const startsAt =
		video.basic_info.start_timestamp?.getTime() ||
		(plainAnswer.source === 'sabr' ? (plainAnswer.startsAt ?? 0) * 1000 : 0);
	const page: VideoPlay = {
		type: 'video',
		// The player's title is the author's own; the page's may be a translation (originalTitles.ts).
		title:
			plainAnswer.details?.title ||
			video.basic_info.title ||
			video.primary_info?.title?.toString() ||
			'',
		viewCount: meta.viewCount,
		viewCountText: meta.viewCountText,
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
		authorId: meta.channelId,
		authorUrl: `/channel/${meta.channelId}`,
		authorVerified: false,
		description: descString,
		descriptionHtml: video.secondary_info.description?.toHTML() || descString,
		published: meta.published,
		publishedText: meta.publishedText,
		premiereTimestamp: isUpcoming ? startsAt : undefined,
		hlsUrl: liveUrl || video.streaming_data?.hls_manifest_url || undefined,
		liveNow: !!liveUrl || video.basic_info.is_live || false,
		premium: (video as any)?.playability_status?.error_screen?.offer_id === 'sponsors_only_video',
		storyboards: storyboard,
		isUpcoming,
		videoId: videoId,
		videoThumbnails: (video.basic_info.thumbnail ?? []) as Thumbnail[],
		author: meta.author || 'Unknown',
		lengthSeconds:
			video.basic_info.duration ||
			(plainAnswer.source === 'plain' ? (plainAnswer.lengthSeconds ?? 0) : 0),
		subCountText: video.secondary_info.owner?.subscriber_count.text || '',
		keywords: video.basic_info.keywords || [],
		allowedRegions: [],
		ytjs: undefined,
		fallbackPatch: 'youtubejs'
	};
	return { page, intermediate };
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
 * A plain video's caption tracks as the player takes them. They want a
 * playback token, which takes a BotGuard run (about ten seconds on a cold
 * backend): the video does not wait for it. The tracks are handed over when
 * the token is in, and a failed mint costs the captions, not the video.
 */
function captionsReadyFor(
	videoId: string,
	tracks: { base_url: string; name: string; language_code: string }[],
	earlyToken: CaptionTokenRequest | undefined,
	clientName: Promise<string>
): Promise<Captions[]> | undefined {
	if (tracks.length === 0) return undefined;
	const tokenRequest = (earlyToken ?? Promise.resolve({} as { token?: string })).then(
		async (early): Promise<{ token?: string; mintedAt?: number }> => {
			if (early.token) return early;
			try {
				return { token: await mintPoTokenForVideo(videoId, false), mintedAt: Date.now() };
			} catch {
				console.warn('[Plain] No playback token for the captions', { videoId });
				return {};
			}
		}
	);
	return Promise.all([tokenRequest, clientName]).then(([{ token }, name]) =>
		tracks.map((caption) => {
			const url = new URL(caption.base_url);
			if (token) {
				url.searchParams.set('potc', '1');
				url.searchParams.set('pot', token);
			}
			url.searchParams.set('c', name);
			url.searchParams.set('fmt', 'vtt');
			url.searchParams.delete('xosf');
			return {
				label: caption.name,
				language_code: caption.language_code,
				url: url.toString()
			};
		})
	);
}

/**
 * What the player gets for a progressive video (`VideoPageOptions`): the
 * plain manifest and the captions the plain answer lists, with no page
 * response of its own to wait for. The session comes later, with the details.
 */
function earlyPlaybackResult(
	videoId: string,
	answer: PlainOk,
	plain: { dashUri: string; client: string },
	captionToken: CaptionTokenRequest
): PlaybackResult {
	const tracks = (answer.captionTracks ?? []).map((track) => ({
		base_url: track.baseUrl,
		name: track.name,
		language_code: track.languageCode
	}));
	return {
		dashUrl: plain.dashUri,
		adaptiveFormats: [],
		captions: [],
		captionsReady: captionsReadyFor(
			videoId,
			tracks,
			captionToken,
			// The session's client is the WEB one (`getInnertube`), and the captions must not wait for the session.
			Promise.resolve(WEB_CLIENT_NAME)
		),
		hlsUrl: undefined,
		plain: { client: plain.client },
		audioLanguage: originalAudioLanguage(answer.formats)
	};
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
	const captionsReady = captionsReadyFor(
		videoId,
		tracks,
		intermediate.captionToken,
		Promise.resolve(innertube.session.context.client.clientName)
	);

	return {
		dashUrl: plain.dashUri,
		adaptiveFormats: [],
		captions: [],
		captionsReady,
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
			playbackPoToken: undefined,
			playbackPoTokenMintedAt: undefined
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
	/** Captions that were not ready with the stream (a plain video's wait for a playback token). */
	captionsReady?: Promise<Captions[]>;
	hlsUrl?: string;
	plain?: { client: string };
	audioLanguage?: string;
	/** Missing for a progressive video (`VideoPageOptions`) until its details are in. */
	ytjs?: import('#lib/api/model.js').Ytjs;
}> {
	const early = earlyPlaybackCache.get(videoId);
	if (early) {
		earlyPlaybackCache.delete(videoId);
		startupMark(videoId, 'plain-ready');
		return early;
	}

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
		if (plain) {
			const result = await plainPlaybackResult(videoId, intermediate, plain);
			startupMark(videoId, 'plain-ready');
			return result;
		}
	}

	const liveUrl = liveUrlOf(intermediate.plainAnswer);
	if (liveUrl) {
		startupMark(videoId, 'live-ready');
		return {
			dashUrl: liveUrl,
			adaptiveFormats: [],
			captions: [],
			hlsUrl: liveUrl,
			ytjs: { innertube, video, clientPlaybackNonce, rawApiResponse: rawPlayerResponse }
		};
	}

	// Walled here and no plain answer either: say so now, not after a token
	// mint and a SABR attempt that cannot have a manifest.
	if (isBotWall(rawPlayerData(rawPlayerResponse))) {
		throw new Error(video.playability_status?.reason || "Sign in to confirm you're not a bot");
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
					signatureTimestamp: signatureTimestamp(innertube)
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

	// A plain answer no manifest could be made from: the page's own response was asked without the
	// player script, so its stream address has to be asked for again.
	if (!innertube.session.player) {
		await ensurePlayer(innertube);
		rawPlayerResponse = await innertube.actions.execute('/player', {
			videoId,
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: signatureTimestamp(innertube)
				}
			}
		});
		video = new YT.VideoInfo([rawPlayerResponse], innertube.actions, clientPlaybackNonce);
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
		captions: playerData.captionsReady ? await playerData.captionsReady : playerData.captions,
		hlsUrl: playerData.hlsUrl,
		plain: playerData.plain,
		audioLanguage: playerData.audioLanguage,
		ytjs: playerData.ytjs
	};
}
