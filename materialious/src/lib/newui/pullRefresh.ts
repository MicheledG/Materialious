// The arithmetic of pulling a list down from its top to refresh it, as on YouTube's phone
// apps. Pure, so it is unit tested with `node --test`.

/** Finger travel, in px, past which letting go refreshes. */
export const PULL_THRESHOLD = 72;
/** The most the content follows the finger. */
export const PULL_MAX = 120;
/** A pull that starts more sideways than this ratio is a swipe, not a pull. */
const SIDEWAYS = 1;

/** How far the content follows a finger travel of `dy`: it gets heavier the further it goes. */
export function pullDistance(dy: number): number {
	if (dy <= 0) return 0;
	return PULL_MAX * (1 - Math.exp(-dy / (PULL_MAX * 1.2)));
}

export interface PullState {
	/** Where the touch began; null when it began below the top or is not a pull. */
	startY: number | null;
	startX: number;
	/** Set once the gesture is known to be sideways or upwards: ignore the rest of it. */
	cancelled: boolean;
	/** Current content offset, px. */
	distance: number;
}

export function pullStart(x: number, y: number, scrollTop: number): PullState {
	return { startY: scrollTop <= 0 ? y : null, startX: x, cancelled: false, distance: 0 };
}

/** The state after a touch move; `scrollTop` is the list's, read now. */
export function pullMove(state: PullState, x: number, y: number, scrollTop: number): PullState {
	if (state.startY === null || state.cancelled) return state;
	// The list scrolled (it was not at the top after all): not a pull.
	if (scrollTop > 0) return { ...state, cancelled: true, distance: 0 };
	const dy = y - state.startY;
	const dx = x - state.startX;
	if (dy < 0) return { ...state, cancelled: true, distance: 0 };
	if (Math.abs(dx) > Math.abs(dy) * SIDEWAYS && dy < 12)
		return { ...state, cancelled: true, distance: 0 };
	return { ...state, distance: pullDistance(dy) };
}

/** Whether letting go now refreshes. */
export function pullReleases(state: PullState): boolean {
	return (
		!state.cancelled && state.startY !== null && state.distance >= pullDistance(PULL_THRESHOLD)
	);
}

/** 0 to 1: how close the pull is to the point where letting go refreshes. */
export function pullProgress(distance: number): number {
	return Math.min(1, Math.max(0, distance / pullDistance(PULL_THRESHOLD)));
}
