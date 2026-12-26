// How far from the live edge playback is. No imports, so it is unit tested with `node --test`.

export const LIVE_BEHIND_SECONDS = 15;

/** `edge` is the end of what can be sought, as `seekRange()` gives it. */
export function behindLiveEdge(edge: number, currentTime: number): boolean {
	return Number.isFinite(edge) && edge > 0 && edge - currentTime > LIVE_BEHIND_SECONDS;
}
