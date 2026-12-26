// The page's side of the backend's plain-player route
// (src/routes/api/plainPlayer, docs/PLAYBACK-CLIENTS.md).

import { backendFetch } from '#lib/api/backend/request';
import type { PlainStreamFormat } from './dash';

export const PLAIN_PLAYER_ROUTE = '/api/plainPlayer';
export const PLAIN_PLAYER_REPORT_ROUTE = '/api/plainPlayer/report';

/** The video's own facts, shown before the page's own responses arrive. */
export interface PlainDetails {
	title?: string;
	author?: string;
	channelId?: string;
	viewCount?: number;
	thumbnails?: { url: string; width: number; height: number }[];
}

export type PlainAnswer =
	| {
			source: 'plain';
			client: string;
			videoId: string;
			formats: PlainStreamFormat[];
			lengthSeconds?: number;
			captionTracks?: { baseUrl: string; name: string; languageCode: string }[];
			details?: PlainDetails;
			expiresInSeconds: number;
	  }
	| {
			source: 'sabr';
			/** `live` and `upcoming` say what the video is; any other is why there is no plain answer. */
			reason: string;
			detail?: string;
			live?: { client: string; hlsUrl: string };
			/** Seconds since the epoch. */
			startsAt?: number;
			details?: PlainDetails;
	  };

/** The playlist of a live, which plays without a response of this page's own. */
export function liveUrlOf(answer: PlainAnswer | undefined): string | undefined {
	return answer?.source === 'sabr' ? answer.live?.hlsUrl : undefined;
}

/**
 * The backend's answer for a video. Any failure to ask is the same as "use
 * SABR": the plain path may only ever save playback work, never cost it.
 */
export async function fetchPlainPlayer(videoId: string): Promise<PlainAnswer> {
	try {
		const response = await backendFetch(PLAIN_PLAYER_ROUTE, {
			method: 'POST',
			signal: AbortSignal.timeout(45_000),
			body: JSON.stringify({ videoId })
		});
		if (!response.ok) return { source: 'sabr', reason: `backend answered ${response.status}` };
		return (await response.json()) as PlainAnswer;
	} catch (error) {
		return {
			source: 'sabr',
			reason: 'backend unreachable',
			detail: error instanceof Error ? error.message : String(error)
		};
	}
}

/** Tells the backend what only the page saw. Best effort. */
export async function reportPlain(videoId: string, kind: 'cutoff' | 'wall'): Promise<void> {
	try {
		await backendFetch(PLAIN_PLAYER_REPORT_ROUTE, {
			method: 'POST',
			signal: AbortSignal.timeout(10_000),
			body: JSON.stringify({ videoId, kind })
		});
	} catch {
		// The report only tunes the next lookup.
	}
}
