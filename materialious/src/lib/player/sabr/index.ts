import type { VideoPlay } from '#lib/api/model';
import {
	SabrStreamingAdapter,
	type OnReloadPlayerResponseCb
} from 'googlevideo/sabr-streaming-adapter';
import type shaka from 'shaka-player/dist/shaka-player.ui';
import { ShakaPlayerAdapter } from './ShakaPlayerAdapter';
import { Constants, YT } from 'youtubei.js';
import { buildSabrFormat } from 'googlevideo/utils';
import { isUnrestrictedPlatform } from '#lib/backend';
import { ensurePlayer } from '#lib/api/youtubejs';
import { mintPoTokenForVideo } from '#lib/api/youtubejs/video';
import { PlaybackPoTokenSession } from './poTokenSession';
import { fetchViaProxy } from '#lib/fetchProxy';
import { sabrStreamingUrl } from './request';
import { classifyPlayerResponse, rawPlayerData } from './playerResponseRetry';
import { resetSabrPlaybackState } from './reloadState';
import { singleFlight } from './singleFlight';

const PLAYER_RELOAD_RETRIES = 3;
const PO_TOKEN_REFRESH_COOLDOWN_MS = 15_000;

function usesManifestPlayback(video: VideoPlay): boolean {
	const info = video.ytjs?.video;
	return !!(
		classifyPlayerResponse(rawPlayerData(video.ytjs?.rawApiResponse)) === 'manifest' ||
		video.liveNow ||
		info?.basic_info.is_live ||
		info?.basic_info.is_post_live_dvr ||
		(info?.basic_info.is_live_content &&
			(info.streaming_data?.dash_manifest_url || info.streaming_data?.hls_manifest_url))
	);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SabrSession {
	refresh(): Promise<void>;
	dispose(): void;
	isBackingOff(): boolean;
}

export async function injectSabr(
	video: VideoPlay,
	player: shaka.Player,
	signal: AbortSignal,
	onSegmentActivity?: (active: boolean) => void,
	onMediaDelivered?: () => void
): Promise<SabrSession | null> {
	// Live and post-live DVR manifests go straight through Shaka. Do not
	// rewrite their media GETs into SABR/UMP POSTs or start SABR recovery.
	// A video playing over plain streams (src/lib/player/plain) has no SABR
	// session to start.
	if (video.plain) return null;
	if (signal.aborted || !video.ytjs || !isUnrestrictedPlatform() || usesManifestPlayback(video))
		return null;

	const {
		innertube,
		playbackPoToken,
		playbackPoTokenMintedAt,
		video: videoInfo,
		clientPlaybackNonce
	} = video.ytjs;
	let disposed = false;

	function checkActive() {
		signal.throwIfAborted();
		if (disposed) throw new DOMException('Playback ended', 'AbortError');
	}

	const tokenSession = new PlaybackPoTokenSession({
		videoId: video.videoId,
		initialToken: playbackPoToken,
		initialTokenMintedAt: playbackPoTokenMintedAt,
		mint: (forceRefresh) => mintPoTokenForVideo(video.videoId, forceRefresh),
		signal,
		refreshCooldownMs: PO_TOKEN_REFRESH_COOLDOWN_MS,
		log: (message, details) => {
			// Pending/rejected attestation must be visible at the default log level.
			const status = details?.status;
			const level = status === 2 || status === 3 ? 'warn' : status === 1 ? 'info' : 'debug';
			console[level](`[SABR] ${message}`, { videoId: video.videoId, ...details });
		}
	});

	async function refresh(): Promise<void> {
		try {
			await tokenSession.refresh();
		} catch (error) {
			if (tokenSession.isActive) console.warn('[SABR] Playback token refresh failed');
			throw error;
		}
	}

	const client = video.ytjs.innertube.session.context.client;
	// Every segment request this page makes goes through the instance's proxy,
	// which keeps its method, headers and UMP body, and streams the answer.
	const shakaPlayerAdapter = new ShakaPlayerAdapter(
		onSegmentActivity,
		// The same options, passed as they are: the proxy keeps the body and
		// streams the answer.
		(uri, init) => fetchViaProxy(uri, init),
		{
			clientVersion: client.clientVersion,
			clientNameId:
				Constants.CLIENT_NAME_IDS[client.clientName as keyof typeof Constants.CLIENT_NAME_IDS],
			visitorData: client.visitorData
		}
	);

	const sabrAdapter = new SabrStreamingAdapter({
		playerAdapter: shakaPlayerAdapter,
		clientInfo: {
			osName: video.ytjs.innertube.session.context.client.osName,
			osVersion: video.ytjs.innertube.session.context.client.osVersion,
			clientName: parseInt(
				Constants.CLIENT_NAME_IDS[
					video.ytjs.innertube.session.context.client
						.clientName as keyof typeof Constants.CLIENT_NAME_IDS
				]
			),
			clientVersion: video.ytjs.innertube.session.context.client.clientVersion
		}
	});

	shakaPlayerAdapter.setStreamProtectionHandler((status) =>
		tokenSession.onStreamProtectionStatus(status).catch((error) => {
			if (tokenSession.isActive) console.warn('[SABR] Playback token refresh failed');
			throw error;
		})
	);
	shakaPlayerAdapter.setMediaDeliveredHandler((bytes) => {
		tokenSession.onMediaDelivered(bytes);
		onMediaDelivered?.();
	});

	// Every SABR request carries the session's current token. While a
	// replacement is being minted, requests wait for it instead of reusing the
	// token that was just rejected.
	sabrAdapter.onMintPoToken(() => tokenSession.getTokenForRequest());

	const reloadPlayerResponse = async (
		reloadContext: Parameters<OnReloadPlayerResponseCb>[0]
	): Promise<void> => {
		checkActive();

		// A reload starts the session over: the token it continues with is
		// minted again, not the one the server just asked to leave behind. A
		// failed mint keeps the old token, which the stream protection status
		// then judges as before.
		await tokenSession.refresh(true).catch((error) => {
			checkActive();
			console.warn('[SABR] Token refresh before reload failed', {
				error: error instanceof Error ? error.message : String(error)
			});
		});

		const reloadedInfo = await innertube.actions.execute('/player', {
			videoId: video.videoId,
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: innertube.session.player?.signature_timestamp
				},
				reloadPlaybackContext: reloadContext
			}
		});

		const parsedInfo = new YT.VideoInfo([reloadedInfo], innertube.actions, videoInfo.cpn);

		const streamingUrl = parsedInfo.streaming_data?.server_abr_streaming_url;
		if (!streamingUrl) {
			throw new Error('Reloaded player response did not include a SABR streaming URL');
		}

		await ensurePlayer(innertube);
		const decipheredUrl = await innertube.session.player!.decipher(streamingUrl);
		if (!decipheredUrl) {
			throw new Error('Unable to decipher reloaded SABR streaming URL');
		}

		checkActive();
		// The reloaded playback starts without the old one's cookie and contexts.
		resetSabrPlaybackState(sabrAdapter);
		sabrAdapter.setStreamingURL(sabrStreamingUrl(decipheredUrl, clientPlaybackNonce));

		const ustreamerConfig =
			parsedInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config ??
			videoInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config;

		if (ustreamerConfig) sabrAdapter.setUstreamerConfig(ustreamerConfig);
	};

	// The server asks every request in flight to reload at once. Each reload
	// answers the same question, and several of them racing would leave the
	// adapter with the address of one and the config of another.
	const reloadOnce = singleFlight(
		async (reloadContext: Parameters<OnReloadPlayerResponseCb>[0]) => {
			let lastError: unknown;

			for (let attempt = 0; attempt < PLAYER_RELOAD_RETRIES; attempt++) {
				try {
					await reloadPlayerResponse(reloadContext);
					return;
				} catch (error) {
					checkActive();
					lastError = error;
					console.warn(
						`[SABR] Failed to reload player response (attempt ${attempt + 1}/${PLAYER_RELOAD_RETRIES})`
					);

					if (attempt < PLAYER_RELOAD_RETRIES - 1) {
						await sleep(500 * (attempt + 1));
					}
				}
			}

			throw lastError instanceof Error ? lastError : new Error('Unable to reload player response');
		}
	);
	sabrAdapter.onReloadPlayerResponse(reloadOnce);

	if (videoInfo.streaming_data?.server_abr_streaming_url) {
		await ensurePlayer(video.ytjs.innertube);
		const streamingUrl = await video.ytjs.innertube.session.player!.decipher(
			videoInfo.streaming_data.server_abr_streaming_url
		);
		sabrAdapter.setStreamingURL(
			streamingUrl ? sabrStreamingUrl(streamingUrl, clientPlaybackNonce) : streamingUrl
		);
		sabrAdapter.setUstreamerConfig(
			videoInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config
		);
		sabrAdapter.setServerAbrFormats(
			(videoInfo.streaming_data.adaptive_formats ?? []).map(buildSabrFormat)
		);
	}

	if (signal.aborted) {
		sabrAdapter.dispose();
		return null;
	}
	sabrAdapter.attach(player);

	return {
		refresh,
		isBackingOff: () => shakaPlayerAdapter.isBackingOff(),
		dispose() {
			disposed = true;
			console.debug('[SABR] Session ended', tokenSession.diagnostics);
			tokenSession.dispose();
			sabrAdapter.dispose();
		}
	};
}
