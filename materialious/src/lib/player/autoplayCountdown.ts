// The pause between a video ending and the next one starting, as in YouTube:
// a few seconds in which the viewer can cancel.

export const AUTOPLAY_SECONDS = 5;

/** Whether ending should start a countdown rather than do nothing. */
export function shouldCountdown(options: {
	live: boolean;
	autoplayNext: boolean;
	inPlaylist: boolean;
	queued: number;
}): boolean {
	if (options.live) return false;
	return options.autoplayNext || options.inPlaylist || options.queued > 0;
}

/**
 * Runs `onTick` with the seconds left every second, then `onDone`. The returned
 * function cancels it.
 */
export function startCountdown(
	seconds: number,
	onTick: (left: number) => void,
	onDone: () => void,
	timers: {
		setInterval: (fn: () => void, ms: number) => unknown;
		clearInterval: (handle: unknown) => void;
	} = {
		setInterval: (fn, ms) => setInterval(fn, ms),
		clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>)
	}
): () => void {
	let left = seconds;
	onTick(left);
	const handle = timers.setInterval(() => {
		left -= 1;
		if (left <= 0) {
			timers.clearInterval(handle);
			onDone();
		} else onTick(left);
	}, 1000);
	return () => timers.clearInterval(handle);
}
