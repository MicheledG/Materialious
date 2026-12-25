// Streaming settings that are the TV's own.

/**
 * How far past the start of the next buffered range Shaka lands when it jumps a gap. Shaka's own
 * Tizen profile sets 2 seconds (`device/tizen.js`: "the video element often rounds the time we
 * want to set"), and the first buffered range of nearly every video starts a few hundredths of a
 * second after 0 (or after the saved position): the "gap" at the very start is jumped, and two
 * seconds of the video go with it, at every start and at every later gap. A tenth of a second
 * clears the rounding and costs a few frames.
 */
export const TV_GAP_PADDING = 0.1;

/**
 * Seconds of played video kept in memory. The set has 20 to 50 MB free with the app open; its
 * engine keeps about 110 seconds of 1080p60 before it evicts on its own. A short jump back still
 * costs no download.
 */
export const TV_BUFFER_BEHIND = 20;

/** A decoder that says it plays but does not move, with this much video ready, is stuck. */
const STUCK_AFTER_MS = 2500;
const STUCK_AHEAD_SECONDS = 1.5;
const MAX_NUDGES = 2;
/** How far a nudge moves the playhead: enough for the set to restart its decoder. */
export const NUDGE_SECONDS = 0.2;

/** The video has what it needs to move; `held` is Shaka keeping it still until enough has arrived. */
export function canPlayOn(state: {
	aheadSeconds: number;
	readyState: number;
	held: boolean;
}): boolean {
	return !state.held && state.readyState >= 3 && state.aheadSeconds >= STUCK_AHEAD_SECONDS;
}

/**
 * Whether to nudge a stuck decoder. After the buffer runs dry once, a Tizen set can stay on one
 * frame with `readyState` 4 and half a minute buffered; only a seek restarts it. `nudges` is how
 * many this stall already had: past two, the watchdog's own recovery takes over. `stillMs` counts
 * from when it could play on: a slow start is no stuck decoder, and a seek would only delay it.
 */
export function nudgeDue(state: {
	stillMs: number;
	aheadSeconds: number;
	readyState: number;
	nudges: number;
}): boolean {
	return (
		state.nudges < MAX_NUDGES &&
		state.readyState >= 3 &&
		state.aheadSeconds >= STUCK_AHEAD_SECONDS &&
		state.stillMs >= STUCK_AFTER_MS * (state.nudges + 1)
	);
}
