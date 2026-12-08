// The stall watchdog's timing rule, kept free of the player so it can be
// tested with plain `node --test`.
//
// The watchdog runs on a timer, which a page left in the background stops:
// the page resumes with timers that never advanced while the video sat
// still, and the record of when playback last moved is far older on the wall
// clock than on the timer. Comparing the two clocks tells the freeze apart
// from a real stall, which must be watched — and recovered — as it happens.

/** Timer lateness (a throttled tick, a slow frame) that is not a freeze. */
export const MAX_TIMER_GAP_BEFORE_MISSED_STALL_MS = 1_000;

/**
 * More wall-clock time passed than the page's timers counted. Both count the
 * same while the page is awake, so a wall clock further ahead than any
 * ordinary timer jitter means the page was frozen: the stall recorded before
 * it was never watched, and its age must not end it the moment the page
 * returns — the video gets the whole timeout again.
 */
export function hasMissedStall(wallClockGapMs: number, timerGapMs: number): boolean {
	return wallClockGapMs - timerGapMs > MAX_TIMER_GAP_BEFORE_MISSED_STALL_MS;
}

/**
 * The timer-clock gap at which a video's stall is watched: how long it has
 * stood still, when the page has been awake the whole time.
 */
export function stallElapsedMs(stallStartMs: number, timerNowMs: number): number {
	return Math.max(0, timerNowMs - stallStartMs);
}

/**
 * How much longer `timeoutMs` the video may stand still before it has
 * stalled. Never longer than the timeout itself: a page that resumes from a
 * freeze must not wait beyond it for a stall it can no longer date.
 */
export function remainingStallMs(timeoutMs: number, elapsedMs: number): number {
	return Math.max(0, timeoutMs - Math.min(Math.max(0, elapsedMs), timeoutMs));
}

/**
 * How long a SABR video has stood still, for the stall timeout.
 *
 * Only media the session delivered shows the session is alive. A session the
 * server answers with errors keeps asking, and every request it makes would
 * restart the clock if requests counted: the video would stand still for
 * ever and never be rebuilt. `lastMediaAtMs` is on the timer clock; zero
 * means no media has arrived since the load.
 */
export function sabrStallElapsedMs(
	fromTimerMs: number,
	lastMediaAtMs: number,
	timerNowMs: number
): number {
	if (!lastMediaAtMs) return fromTimerMs;
	return Math.min(fromTimerMs, stallElapsedMs(lastMediaAtMs, timerNowMs));
}
