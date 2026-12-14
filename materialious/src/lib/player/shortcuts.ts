// Pure helpers behind the YouTube-style keyboard shortcuts of the player.

/** The playback speeds YouTube offers, which `<` and `>` step through. */
export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * The next speed up (`1`) or down (`-1`) from `current`. A speed that is not on
 * the list (a custom one) moves to the nearest listed speed in that direction.
 * The ends of the list stay put.
 */
export function stepPlaybackSpeed(current: number, direction: 1 | -1): number {
	const first = PLAYBACK_SPEEDS[0];
	const last = PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 1];
	if (direction === 1) {
		return PLAYBACK_SPEEDS.find((speed) => speed > current + 1e-9) ?? Math.max(last, current);
	}
	const lower = PLAYBACK_SPEEDS.filter((speed) => speed < current - 1e-9);
	return lower.length > 0 ? lower[lower.length - 1] : Math.min(first, current);
}

/**
 * Which way a key press steps the speed: the `>` character up, the `<` character down, as on
 * YouTube (Shift+. and Shift+, on a US keyboard; the key beside left Shift on an Italian one,
 * with and without Shift). It reads the character, never the physical key, so every layout
 * that can type the character works. Combinations with Ctrl, Alt or Meta are not ours.
 */
export function speedKeyDirection(event: {
	key: string;
	code?: string;
	shiftKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	metaKey?: boolean;
}): 1 | -1 | null {
	if (event.ctrlKey || event.altKey || event.metaKey) return null;
	if (event.key === '>') return 1;
	if (event.key === '<') return -1;
	// Automation and some remappers send the shifted physical key with its unshifted character.
	if (event.shiftKey && event.key === '.' && event.code === 'Period') return 1;
	if (event.shiftKey && event.key === ',' && event.code === 'Comma') return -1;
	return null;
}

/** The time a number key jumps to: `0` is the start, `5` the middle, `9` ninety percent. */
export function digitSeekTime(digit: number, duration: number): number {
	if (!Number.isFinite(duration) || duration <= 0) return 0;
	const clamped = Math.min(9, Math.max(0, Math.trunc(digit)));
	return (duration * clamped) / 10;
}

/** The step a frame key takes, from the frame rate of the playing variant. */
export function frameDuration(frameRate: number | null | undefined): number {
	return 1 / (frameRate && frameRate > 0 ? frameRate : 30);
}

/**
 * The volume a mute key leaves: silent, or back to what it was before muting
 * (a quarter when nothing louder is known, so the key never "unmutes" to 0).
 */
export function toggleMuteVolume(current: number, before: number): number {
	if (current > 0) return 0;
	return before > 0 ? before : 0.25;
}

/**
 * The lock-screen scrubber state, or `null` when the browser would throw on it
 * (a live stream, an unknown duration, a position past the end). The position is
 * clamped and the rate is never zero, which `setPositionState` rejects.
 */
export function mediaPositionState(
	duration: number,
	position: number,
	playbackRate: number
): { duration: number; position: number; playbackRate: number } | null {
	if (!Number.isFinite(duration) || duration <= 0) return null;
	const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
	const at = Number.isFinite(position) ? Math.min(Math.max(position, 0), duration) : 0;
	return { duration, position: at, playbackRate: rate };
}
