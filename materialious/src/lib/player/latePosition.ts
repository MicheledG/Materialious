// The saved watch position can arrive after playback has started. The player waits for it
// only briefly; a position that shows up later is applied as a seek, if it is still safe to.

/** How long the first load waits for the saved position before it starts from 0. */
export const POSITION_WAIT_MS = 300;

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
