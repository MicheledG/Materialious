// Fetching a player response that can start SABR playback, trying again when
// YouTube answers one that cannot. Kept free of player and YouTube.js imports
// so it can be unit tested in isolation (test/sabr-player-response-retry.test.ts).

import { isBotWall } from '../../youtube/botWall';

/** The parts of a raw `/player` response read to tell whether it can play. */
export interface RawPlayerData {
	playabilityStatus?: { status?: string; reason?: string; subreason?: string };
	streamingData?: {
		adaptiveFormats?: unknown[];
		serverAbrStreamingUrl?: string;
		dashManifestUrl?: string;
		hlsManifestUrl?: string;
	};
	videoDetails?: { isLive?: boolean; isPostLiveDvr?: boolean; isUpcoming?: boolean };
	microformat?: { playerMicroformatRenderer?: { liveBroadcastDetails?: unknown } };
	responseContext?: { visitorData?: string };
}

/**
 * How a response can be played: `sabr` (a stream address and formats),
 * `manifest` (only a DASH or HLS manifest, as a live or just-ended premiere
 * gives) or `unusable`.
 */
export type PlayerResponseKind = 'sabr' | 'manifest' | 'unusable';

export function classifyPlayerResponse(data: RawPlayerData | undefined): PlayerResponseKind {
	if (data?.playabilityStatus?.status !== 'OK') return 'unusable';
	const streaming = data.streamingData;
	if (!streaming) return 'unusable';
	if (streaming.serverAbrStreamingUrl && streaming.adaptiveFormats?.length) return 'sabr';
	if (streaming.dashManifestUrl || streaming.hlsManifestUrl) return 'manifest';
	return 'unusable';
}

/** One plain-text line saying why a response is or is not playable. */
export function describePlayerResponse(data: RawPlayerData | undefined): string {
	if (!data) return 'no response data';
	const status = data.playabilityStatus;
	const streaming = data.streamingData;
	const live = data.microformat?.playerMicroformatRenderer?.liveBroadcastDetails;
	const parts = [
		`kind=${classifyPlayerResponse(data)}`,
		`status=${status?.status ?? 'none'}`,
		`reason=${status?.reason ?? 'none'}`,
		`subreason=${status?.subreason ?? 'none'}`,
		`streamingData=${streaming ? 'yes' : 'no'}`,
		`serverAbrStreamingUrl=${streaming?.serverAbrStreamingUrl ? 'yes' : 'no'}`,
		`adaptiveFormats=${streaming?.adaptiveFormats?.length ?? 0}`,
		`dashManifest=${streaming?.dashManifestUrl ? 'yes' : 'no'}`,
		`hlsManifest=${streaming?.hlsManifestUrl ? 'yes' : 'no'}`,
		`isLive=${data.videoDetails?.isLive ?? 'none'}`,
		`isPostLiveDvr=${data.videoDetails?.isPostLiveDvr ?? 'none'}`,
		`isUpcoming=${data.videoDetails?.isUpcoming ?? 'none'}`,
		`liveBroadcastDetails=${live ? 'yes' : 'no'}`
	];
	return parts.join(' ');
}

/** The raw `/player` answer inside YouTube.js's response wrapper. */
export function rawPlayerData(response: { data?: unknown } | undefined): RawPlayerData | undefined {
	return response?.data as RawPlayerData | undefined;
}

export const PLAYER_RESPONSE_ATTEMPTS = 3;
const BACKOFF_MS = 400;

/**
 * Whether a `/player` response carries what playback needs: an OK playability
 * status and either SABR (a stream address and formats) or a live manifest.
 */
export function isUsablePlayerResponse(data: RawPlayerData | undefined): boolean {
	return classifyPlayerResponse(data) !== 'unusable';
}

export interface PlayerResponseRetryOptions {
	attempts?: number;
	sleep?: (ms: number) => Promise<void>;
	signal?: AbortSignal;
	log?: (message: string) => void;
}

/**
 * Calls `fetchResponse` until it returns a usable response, at most `attempts`
 * times with a growing pause between them. A request that throws counts as an
 * attempt. The last response is returned even when unusable, so a video that
 * is really unavailable (private, upcoming, region locked) reports why
 * instead of failing here; only a throw on the last attempt is rethrown.
 * Every attempt is a new request: nothing of an earlier answer is reused.
 */
export async function fetchPlayerResponseWithRetry<T extends { data?: RawPlayerData }>(
	fetchResponse: () => Promise<T>,
	options: PlayerResponseRetryOptions = {}
): Promise<T> {
	const attempts = Math.max(1, options.attempts ?? PLAYER_RESPONSE_ATTEMPTS);
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

	for (let attempt = 1; ; attempt++) {
		options.signal?.throwIfAborted();
		let response: T | undefined;
		let failure: unknown;
		try {
			response = await fetchResponse();
			if (isUsablePlayerResponse(response.data)) return response;
			// The bot wall does not lift within a retry; asking again only keeps the address flagged.
			if (isBotWall(response.data)) return response;
		} catch (error) {
			failure = error;
		}

		if (attempt >= attempts) {
			if (response) return response;
			throw failure;
		}
		const why =
			failure !== undefined
				? `request failed: ${String(failure)}`
				: describePlayerResponse(response?.data);
		options.log?.(
			`Player response unusable, requesting it again (attempt ${attempt}/${attempts}): ${why}`
		);
		await sleep(BACKOFF_MS * attempt);
	}
}
