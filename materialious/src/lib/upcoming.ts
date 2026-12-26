// Scheduled streams and premieres. No imports, so it is unit tested with `node --test`.

/**
 * Whether a YouTube video has not started yet. Any other unplayable status (private,
 * age-restricted, a bot wall) is not a schedule.
 */
export function isUpcomingAnswer(isUpcoming: boolean | undefined, status: string | undefined) {
	return isUpcoming === true || status === 'LIVE_STREAM_OFFLINE';
}

/** The scheduled start in milliseconds, 0 when unknown. Invidious counts seconds, YouTube.js milliseconds. */
export function startsAtMs(video: { premiereTimestamp?: number }): number {
	const at = video.premiereTimestamp;
	if (!at || !Number.isFinite(at)) return 0;
	return at < 1e11 ? at * 1000 : at;
}

/** Whether the player has something to play. */
export function readyToPlay(video: { isUpcoming?: boolean; dashUrl?: string; hlsUrl?: string }) {
	return !video.isUpcoming && !!(video.dashUrl || video.hlsUrl);
}
