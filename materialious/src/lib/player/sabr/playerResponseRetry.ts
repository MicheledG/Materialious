// Fetching a player response that can start SABR playback, trying again when
// YouTube answers one that cannot. Kept free of player and YouTube.js imports
// so it can be unit tested in isolation (test/sabr-player-response-retry.test.ts).

/** The parts of a raw `/player` response read to tell whether it can play. */
export interface RawPlayerData {
	playabilityStatus?: { status?: string };
	streamingData?: {
		adaptiveFormats?: unknown[];
		serverAbrStreamingUrl?: string;
		dashManifestUrl?: string;
		hlsManifestUrl?: string;
	};
	responseContext?: { visitorData?: string };
}

export const PLAYER_RESPONSE_ATTEMPTS = 3;
const BACKOFF_MS = 400;

/**
 * Whether a `/player` response carries what playback needs: an OK playability
 * status and either SABR (a stream address and formats) or a live manifest.
 */
export function isUsablePlayerResponse(data: RawPlayerData | undefined): boolean {
	if (data?.playabilityStatus?.status !== 'OK') return false;
	const streaming = data.streamingData;
	if (!streaming) return false;
	if (streaming.dashManifestUrl || streaming.hlsManifestUrl) return true;
	return !!streaming.serverAbrStreamingUrl && !!streaming.adaptiveFormats?.length;
}

export interface PlayerResponseRetryOptions {
	attempts?: number;
	sleep?: (ms: number) => Promise<void>;
	signal?: AbortSignal;
	log?: (message: string, details?: Record<string, unknown>) => void;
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
		} catch (error) {
			failure = error;
		}

		if (attempt >= attempts) {
			if (response) return response;
			throw failure;
		}
		options.log?.('Player response unusable, requesting it again', {
			attempt,
			attempts,
			status: response?.data?.playabilityStatus?.status,
			failed: failure !== undefined
		});
		await sleep(BACKOFF_MS * attempt);
	}
}
