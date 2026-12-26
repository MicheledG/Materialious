// Playing a video over the plain streams the backend found, in place of SABR
// (docs/PLAYBACK-CLIENTS.md). `plainPlayback` is asked once per video load:
// an answer means "play this manifest", `null` means "SABR, as before".

import { proxiedTargetUrl } from '#lib/fetchProxy';
import { pageObjectUrl } from '#lib/player/proxiedFetch';
import { buildPlainManifest } from './dash';
import { fetchPlainPlayer, type PlainAnswer } from './plainApi';

export { liveUrlOf, reportPlain } from './plainApi';
export { plainRefusalAction } from './recovery';

export interface PlainPlayback {
	/** A manifest object URL for Shaka. */
	dashUri: string;
	/** The InnerTube client whose answer it is, for the logs. */
	client: string;
}

/** The backend's plain answer for a video; asked before anything else of YouTube. */
export const askPlain = fetchPlainPlayer;
export type { PlainAnswer };

export async function plainPlayback(
	videoId: string,
	lengthSeconds: number
): Promise<PlainPlayback | null> {
	return plainPlaybackFrom(videoId, await fetchPlainPlayer(videoId), lengthSeconds);
}

/** The manifest for an answer already in hand; null when it says SABR or no manifest can be made. */
export function plainPlaybackFrom(
	videoId: string,
	answer: PlainAnswer,
	lengthSeconds: number
): PlainPlayback | null {
	if (answer.source !== 'plain') {
		console.debug('[Plain] Using SABR', { videoId, reason: answer.reason, detail: answer.detail });
		return null;
	}

	const manifest = buildPlainManifest({
		formats: answer.formats,
		durationSeconds: answer.lengthSeconds ?? lengthSeconds,
		// Signed addresses only work from the backend's own egress: every one
		// is fetched through its proxy, as SABR's are.
		toUrl: (url) => proxiedTargetUrl(url)
	});
	if (!manifest) {
		console.debug('[Plain] No manifest could be made from the formats; using SABR', { videoId });
		return null;
	}

	console.debug('[Plain] Playing plain streams', { videoId, client: answer.client });
	// An object URL, not `data:`: a page with no origin of its own (the TV
	// app's `file://`) refuses a `data:` manifest.
	return {
		dashUri: pageObjectUrl(new Blob([manifest], { type: 'application/dash+xml' })),
		client: answer.client
	};
}
