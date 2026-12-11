// The default playback speed arrives from several writers (the settings UI as a
// number, the native app as the text "1.5", an older build as JSON). Everything
// that reads it goes through here so what settings show and what the player
// applies cannot disagree.

export const MIN_PLAYBACK_SPEED = 0.25;
export const MAX_PLAYBACK_SPEED = 4;

/** A usable speed from a number or numeric text, or `undefined` when it is neither. */
export function parsePlaybackSpeed(raw: unknown): number | undefined {
	let value: number;
	if (typeof raw === 'number') value = raw;
	else if (typeof raw === 'string' && raw.trim() !== '') value = Number(raw.trim());
	else return undefined;
	if (!Number.isFinite(value) || value <= 0) return undefined;
	return Math.min(MAX_PLAYBACK_SPEED, Math.max(MIN_PLAYBACK_SPEED, value));
}

/** The speed to apply: the stored one, or 1x when it is unusable. */
export function effectivePlaybackSpeed(raw: unknown): number {
	return parsePlaybackSpeed(raw) ?? 1;
}
