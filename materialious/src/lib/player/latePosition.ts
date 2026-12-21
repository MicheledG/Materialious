// The saved watch position can arrive after playback has started. The player waits for it
// only briefly; a position that shows up later is applied as a seek, if it is still safe to.

/** How long the first load waits for the saved position before it starts from 0. */
export const POSITION_WAIT_MS = 300;

/**
 * The TV waits longer. A video that starts from 0 and then jumps to the saved position shows its
 * first moments and cuts away, which on a set reads as pieces skipped at the start, and the
 * position of an account (a backend round trip, a key derivation on a slow processor) often takes
 * more than 300 ms there. The wait overlaps the load, so it costs only what the answer is late by.
 */
export const TV_POSITION_WAIT_MS = 1500;

export function positionWaitMs(tv: boolean): number {
	return tv ? TV_POSITION_WAIT_MS : POSITION_WAIT_MS;
}

/** Past this much played time the viewer is watching; a jump would be a surprise. */
export const LATE_SEEK_MAX_PLAYED_SECONDS = 4;

/** Resolves to the value, or to `timedOut` after `ms`. The value promise keeps running. */
export function waitAtMost<T>(
	promise: Promise<T>,
	ms: number,
	timedOut: symbol
): Promise<T | symbol> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(timedOut), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(timedOut);
			}
		);
	});
}

/** Whether a position that arrived late may still move the playhead. */
export function canApplyLatePosition(state: {
	position: number;
	currentTime: number;
	userSeeked: boolean;
	aborted: boolean;
}): boolean {
	if (state.aborted || state.userSeeked) return false;
	if (!Number.isFinite(state.position) || state.position <= 0) return false;
	return state.currentTime <= LATE_SEEK_MAX_PLAYED_SECONDS;
}
